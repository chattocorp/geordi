import { CI_REFRESH_MS, type Changes, type PullRequest, type Upstream } from '@geordi/protocol';
import { isPauseError, type NumberedPull } from '@geordi/upstream';

/** What a daemon says of a worktree's files and branch. */
export type Local = {
	/** `null` if the daemon couldn't say; `unavailable` then says why. */
	changes: Changes | null;
	unavailable: string | null;
	/** The daemon says the worktree's directory is not there: not made yet, or removed. */
	missing: boolean;
};

/** How a worktree's work stands: what changed in it, and its pull request, if it has one. */
export type Standing = {
	changes: Changes | null;
	upstream: Upstream | null;
	/**
	 * The pull requests of the branches it was on before, as last known, while the forge is
	 * asked about the one it is on now: they stay what they were (`Upstream.others`).
	 */
	earlier?: NonNullable<Upstream['others']>;
};

/** A worktree's standing, with what someone looking at it needs to know about it besides. */
export type WorktreeStanding = Local & {
	/** The branch on the forge the repository is hosted on; `null` if there is none we know. */
	upstream: Upstream | null;
	/**
	 * Why the forge could not be asked, once that happened twice in a row: `upstream` is
	 * then what was last known. `null` while asking works.
	 */
	upstreamProblem: string | null;
	/** Zero until local Git answers, then incremented with each look at it. */
	version: number;
	/**
	 * Waiting for the first standing, or looking again because it may be out of date in a way
	 * that matters: an agent has just finished a turn, and may have pushed or opened a
	 * pull request. (Not for every look: files change all the time while an agent works.)
	 */
	checking: boolean;
};

/** A pull request known by its number alone, as last read. */
export type ReportedPull = NonNullable<NumberedPull['pull']>;

/** The pull requests a team's agents reported creating (FDR-029). */
export type Reports = {
	/** The workspace its standing is told under. */
	team: string;
	/** The repositories the team works in: a pull request anywhere else is not looked up. */
	repoIds: string[];
	pulls: { origin: string; number: string }[];
};

/** How long what is known upstream is good for, when the daemon names no time. */
const FRESH_MS = 2 * 60_000;
/**
 * A daemon says when a worktree changes: its Git state everywhere, its files too where
 * someone has it open. What it missed shows this much later.
 */
const LOCAL_FALLBACK_MS = 60_000;
/** An agent at work changes files all the time: its worktree is looked at this often. */
const BUSY_LOCAL_MS = 15_000;
/** How much less often a worktree with an agent at work, which nobody has open, is looked at upstream. */
const BUSY_FACTOR = 3;
/** How soon to ask again about what nobody could say anything of. */
const RETRY_MS = 20_000;
/** How many worktrees' local Git is asked about at a time: a full status is expensive. */
const AT_ONCE = 3;
/** How many first looks upstream run at a time. A daemon answers those that arrive together with few requests. */
const FIRST_AT_ONCE = 8;
/** How many known worktrees are asked about upstream per `CI_REFRESH_MS`. */
const PULL_BATCH = 20;

/** How many reported pull requests are read at a time. A forge that can answers for many at once. */
const REPORTS_AT_ONCE = 60;
/** How often a repository's address is asked for again: its `origin` hardly ever moves. */
const ADDRESS_MS = 5 * 60_000;
/** The longest wait before asking again about what keeps failing. */
const MAX_RETRY_MS = 10 * 60_000;

/** A pull request's address, as forges write them: its repository's, and its number. */
const PULL_URL =
	/(https?:\/\/[^\s"'<>()]+?)\/(?:pull|pulls|-\/merge_requests|pull-requests)\/(\d+)/g;

/** How long an answer from the forge is good for when archiving. */
const CHECKED_MS = 30_000;
/** How long archiving waits for the forge before it says so. */
const ARCHIVE_WAIT_MS = 5_000;

type Check = {
	/** The branches and commit it was about. */
	key: string;
	done: Promise<Upstream | null>;
	answer?: { at: number; upstream: Upstream | null };
};

/** Limit both starts per polling interval and reads still waiting for a provider. */
function readBudget(limit: number, now: () => number) {
	let starts: number[] = [];
	let pending = 0;
	return (ids: string[], read: (id: string) => Promise<void>) => {
		const time = now();
		starts = starts.filter((at) => time - at < CI_REFRESH_MS);
		const batch = ids.slice(0, Math.max(0, limit - Math.max(pending, starts.length)));
		return batch.map(async (id) => {
			starts.push(time);
			pending++;
			try {
				await read(id);
			} finally {
				pending--;
			}
		});
	};
}

/** How long to wait after so many failures in a row. */
export const retryAfter = (failures: number) =>
	Math.min(RETRY_MS * 2 ** (failures - 1), MAX_RETRY_MS);

const reportKey = (origin: string, number: string) => `${origin.toLowerCase()}#${number}`;

const reason = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Whether two answers say the same, whenever they were given. */
const sameUpstream = (a: Upstream | null, b: Upstream | null) =>
	JSON.stringify(a && { ...a, checkedAt: 0 }) === JSON.stringify(b && { ...b, checkedAt: 0 });

function otherBranches(changes?: Changes | null) {
	const visited = changes?.branches ?? [];
	return changes?.extraBranches ? [...new Set([...visited, ...changes.extraBranches])] : visited;
}

/**
 * Whether everything the worktree was on is known to be merged, up to the commit it is on.
 * That is final, so the forge need not be asked again.
 */
function allMerged(changes: Changes, upstream: Upstream | null) {
	const others = upstream?.others ?? [];
	return (
		upstream?.pull?.state === 'merged' &&
		!!changes.head &&
		upstream.pull.mergedHead === changes.head &&
		others.every((pull) => pull.state === 'merged') &&
		otherBranches(changes).every((branch) => others.some((pull) => pull.branch === branch))
	);
}

/** Rejects with `message` if `work` takes longer than `ms`. The work itself goes on. */
async function within<T>(work: Promise<T>, ms: number, message: string): Promise<T> {
	const late = Promise.withResolvers<never>();
	const timer = setTimeout(() => late.reject(new Error(message)), ms);
	try {
		return await Promise.race([work, late.promise]);
	} finally {
		clearTimeout(timer);
	}
}

/**
 * How every worktree in use stands: the one place the forge knows it from, for the sidebar
 * and for whoever has a workspace open (`watchers.ts`). Live data, like everything about
 * worktrees (ADR-003): asked of a daemon, kept in memory, never stored.
 *
 * Local Git and the upstream forge are asked separately, so that neither waits for the
 * other: a slow or unreachable forge never keeps changed files from showing. A daemon
 * watches the worktrees and says when one changed (`changed`); upstream is asked now and
 * then (`tick`), the stalest first, and at once when something happened that may show
 * there (`look`): a push, another branch, the end of a turn.
 */
export function createStandings(options: {
	/** The worktrees in use, and those someone has open. */
	worktrees: () => string[];
	/** Asks a daemon about a worktree's files and branch. Never rejects: it says why it could not. */
	loadLocal: (worktreeId: string) => Promise<Local>;
	/**
	 * Asks how a worktree's branch stands upstream, with the pull requests of the other
	 * `branches` it has been on (FDR-024). Rejects if there is no telling. `fresh`: as of
	 * now, not from what was learnt a moment ago.
	 */
	loadUpstream: (
		worktreeId: string,
		fresh: boolean,
		branches: string[],
		archive?: { known: Upstream | null }
	) => Promise<Upstream | null>;
	/** The pull requests agents reported creating, the latest last. */
	reports?: () => Reports[];
	/**
	 * Asks where a repository is on its forge: `null` if on none we know, `undefined` while
	 * there is nobody to ask. Rejects if there is no telling.
	 */
	loadAddress?: (repoId: string) => Promise<string | null | undefined>;
	/** Reads a pull request by its number. Rejects if the forge could not be asked. */
	loadPull?: (origin: string, number: string) => Promise<NumberedPull>;
	/** Whether an agent is at work in a worktree. */
	busy?: (worktreeId: string) => boolean;
	/** Whether someone has a worktree open: a daemon then reports every change of its files. */
	open?: (worktreeId: string) => boolean;
	/** Has a daemon watch these worktrees, and report when they change. */
	watch?: (worktreeIds: string[]) => void;
	/** Told when the forge cannot be asked about a worktree: once per reason. */
	warn?: (worktreeId: string, problem: string) => void;
	now?: () => number;
}) {
	const {
		worktrees,
		reports = () => [],
		loadAddress = async () => undefined,
		loadPull,
		busy = () => false,
		open = () => false,
		warn = () => {},
		now = Date.now
	} = options;

	const locals = new Map<string, Local & { at: number; version: number }>();
	const remotes = new Map<
		string,
		{
			/** When to count the next look from. */
			at: number;
			/** The daemon's time of the answer: the same again means it had nothing newer. */
			stamp?: number;
			upstream: Upstream | null;
			/** Whether the forge has answered at all. */
			answered: boolean;
			failures: number;
			problem: string | null;
			warned?: string;
		}
	>();
	/** What was known of the branches a worktree was on, until the forge answers about the new one. */
	const earlier = new Map<string, NonNullable<Upstream['others']>>();
	const listeners = new Set<(worktreeId: string) => void>();
	/** Looks at local Git in flight, and those to follow them. */
	const reading = new Map<string, Promise<void>>();
	const queued = new Map<string, Promise<void>>();
	/** Looks upstream in flight: only the latest one's answer counts. */
	const looks = new Map<string, { token: symbol; promise: Promise<void> }>();
	/** Worktrees being looked at because something may have happened there (`checking`). */
	const announced = new Map<string, symbol>();
	/** Worktrees nobody has open that a daemon says changed since they were last looked at. */
	const dirty = new Set<string>();
	/** Worktrees whose local Git a tick found due, waiting for a free look. */
	const waiting = new Set<string>();
	/** The pull requests an agent's tools named in a worktree without one, each looked for once. */
	const named = new Map<string, Set<string>>();
	/** Worktrees whose pull request changed since they were last looked at. */
	const stale = new Set<string>();
	/** Where each repository is on its forge. `url` is `undefined` until someone could say. */
	const addresses = new Map<
		string,
		{ at: number; url?: string | null; failures: number; asking: boolean }
	>();
	/** Reported pull requests, by address: read once for every team and viewer. */
	const reported = new Map<
		string,
		{
			origin: string;
			number: string;
			teams: Set<string>;
			at: number;
			/** `undefined` until the forge answered; `null` if there is none to read. */
			pull?: ReportedPull | null;
			/** What a worktree's standing said, where one knows it: it is then not read here. */
			source?: object;
			/** Another one whenever a standing was taken over: a read begun before that is out of date. */
			revision: number;
			refreshAfterMs: number;
			failures: number;
			reading: boolean;
			stale: boolean;
		}
	>();
	/** The last check of each worktree before archiving it. */
	const checks = new Map<string, Check>();
	let watched = '';
	const poll = readBudget(PULL_BATCH, now);

	const tell = (worktreeId: string) => {
		for (const listener of listeners) listener(worktreeId);
	};

	/** How long after a look upstream the next one is due. */
	function intervalOf(
		worktreeId: string,
		remote: { answered: boolean; upstream: Upstream | null }
	) {
		if (!remote.answered) return RETRY_MS;
		const { upstream } = remote;
		const said =
			upstream?.refreshAfterMs ??
			(upstream?.pull?.checks?.state === 'pending' ? CI_REFRESH_MS : FRESH_MS);
		return said * (busy(worktreeId) && !open(worktreeId) ? BUSY_FACTOR : 1);
	}

	/** What is known upstream, unless it is of another branch than the worktree is on. */
	function upstreamOf(worktreeId: string): Upstream | null {
		const upstream = remotes.get(worktreeId)?.upstream ?? null;
		const changes = locals.get(worktreeId)?.changes;
		return changes && upstream?.localBranch !== undefined && upstream.localBranch !== changes.branch
			? null
			: upstream;
	}

	function tookLocal(worktreeId: string, answer: Local) {
		const previous = locals.get(worktreeId);
		// nobody could say (no daemon, say): what was known stands
		if (!answer.changes && !answer.missing && previous?.changes) {
			previous.at = now();
			return;
		}
		locals.set(worktreeId, { ...answer, at: now(), version: (previous?.version ?? 0) + 1 });
		const before = previous?.changes;
		const { changes } = answer;
		// a worktree that is there now (made, or its daemon back): the forge can be asked
		if (previous && !before && changes) void lookUpstream(worktreeId, { again: true });
		if (before && changes) {
			const known = remotes.get(worktreeId)?.upstream;
			if (before.branch !== changes.branch && (known?.localBranch ?? null) !== changes.branch) {
				// on another branch: what is known upstream is not about this one, but still about
				// the branches it was on, the one it left among them
				const left = known?.pull ? [{ ...known.pull, branch: known.branch }] : [];
				const others = [...left, ...((known ? known.others : earlier.get(worktreeId)) ?? [])];
				const kept = others.filter((other) => other.branch !== changes.branch);
				if (kept.length) earlier.set(worktreeId, kept);
				else earlier.delete(worktreeId);
				remotes.delete(worktreeId);
				void lookUpstream(worktreeId, { fresh: true });
			} else if (before.unpushed !== changes.unpushed)
				// pushed: that may mean something for the pull request
				void lookUpstream(worktreeId, { again: true });
			else if (JSON.stringify(otherBranches(before)) !== JSON.stringify(otherBranches(changes)))
				// another branch it has been on: archiving warns about its pull request (FDR-024)
				void lookUpstream(worktreeId, { again: true });
		} else if (
			!previous &&
			otherBranches(changes).length &&
			(looks.has(worktreeId) || remotes.has(worktreeId))
		)
			// the first look upstream went without them
			void lookUpstream(worktreeId, { again: true });
		tell(worktreeId);
	}

	function startLocal(worktreeId: string) {
		dirty.delete(worktreeId);
		waiting.delete(worktreeId);
		const read: Promise<void> = options
			.loadLocal(worktreeId)
			.catch((error): Local => ({ changes: null, unavailable: reason(error), missing: false }))
			.then((answer) => {
				if (reading.get(worktreeId) !== read) return;
				reading.delete(worktreeId);
				tookLocal(worktreeId, answer);
				// a look is free: the next one due need not wait for a tick
				pump();
			});
		reading.set(worktreeId, read);
		return read;
	}

	/** Asks the forge now, and rejects unless it answered for certain. */
	async function verifyUpstream(worktreeId: string): Promise<Upstream | null> {
		const stamp = remotes.get(worktreeId)?.stamp;
		await lookUpstream(worktreeId, { fresh: true, archive: true });
		const remote = remotes.get(worktreeId);
		const upstream = upstreamOf(worktreeId);
		// while we are rate limited, the answer may be what was known before
		const old = !remote?.failures && stamp !== undefined && remote?.stamp === stamp;
		if (old || (remote?.failures && isPauseError(remote.warned ?? '')))
			throw new Error(
				'The forge is limiting Geordi’s requests, so open pull requests cannot be checked. Try archiving again in a minute.'
			);
		if (
			!remote?.answered ||
			remote.failures ||
			looks.has(worktreeId) ||
			upstream !== remote.upstream ||
			upstream?.pull?.state === 'unknown' ||
			upstream?.others?.some((pull) => pull.state === 'unknown')
		)
			throw new Error('Could not verify the team’s pull requests. Try archiving again.');
		return upstream;
	}

	/** Looks at a worktree's local Git. A look in flight may have missed what prompted this one: another follows it. */
	function lookLocal(worktreeId: string): Promise<void> {
		const running = reading.get(worktreeId);
		if (!running) return startLocal(worktreeId);
		let next = queued.get(worktreeId);
		if (!next) {
			next = running.then(() => {
				queued.delete(worktreeId);
				return startLocal(worktreeId);
			});
			queued.set(worktreeId, next);
		}
		return next;
	}

	/**
	 * Asks how a worktree stands upstream. One look at a time: `again` and `fresh` start
	 * another where one is in flight, whose answer then no longer counts.
	 */
	function lookUpstream(
		worktreeId: string,
		{
			fresh = false,
			again = fresh,
			archive = false
		}: { fresh?: boolean; again?: boolean; archive?: boolean } = {}
	): Promise<void> {
		const running = looks.get(worktreeId);
		if (running && !again) return running.promise;
		stale.delete(worktreeId);
		const token = Symbol();
		const settle = (apply: () => boolean) => {
			if (looks.get(worktreeId)?.token !== token) return;
			looks.delete(worktreeId);
			if (apply()) tell(worktreeId);
		};
		const branches = otherBranches(locals.get(worktreeId)?.changes);
		const preview = archive ? { known: upstreamOf(worktreeId) } : undefined;
		const load = options.loadUpstream(worktreeId, fresh, branches, preview);
		const promise = load.then(
			(upstream) =>
				settle(() => {
					const previous = remotes.get(worktreeId);
					const same = !!previous?.answered && sameUpstream(previous.upstream, upstream);
					// Fill in reviews and CI on the next tick if the preview found a new state.
					if (archive && !same) stale.add(worktreeId);
					// An answer from before (asked because of a push, say) is due again when that one
					// was. Unless it already is: then the forge is not asked for now (rate limited),
					// and looking again at once would not help.
					const cached =
						upstream?.checkedAt !== undefined &&
						previous?.stamp === upstream.checkedAt &&
						now() < previous.at + intervalOf(worktreeId, previous);
					earlier.delete(worktreeId);
					remotes.set(worktreeId, {
						at: cached ? previous.at : now(),
						stamp: upstream?.checkedAt,
						upstream: same ? previous.upstream : upstream,
						answered: true,
						failures: 0,
						problem: null
					});
					return !same || !!previous?.problem;
				}),
			(error) =>
				settle(() => {
					const previous = remotes.get(worktreeId);
					const message = reason(error);
					const failures = (previous?.failures ?? 0) + 1;
					// once may be a hiccup; twice is worth saying
					const problem = failures > 1 ? message : (previous?.problem ?? null);
					if (previous?.warned !== message) warn(worktreeId, message);
					remotes.set(worktreeId, {
						upstream: previous?.upstream ?? null,
						stamp: previous?.stamp,
						answered: previous?.answered ?? false,
						at: now(),
						failures,
						problem,
						warned: message
					});
					return !previous || problem !== previous.problem;
				})
		);
		looks.set(worktreeId, { token, promise });
		return promise;
	}

	/**
	 * Looks at local Git that is due, a few at a time: what a tick found due, and what changed
	 * where nobody has it open and no agent is at work. Open worktrees first, then the stalest.
	 */
	function pump() {
		const at = (id: string) => locals.get(id)?.at ?? -Infinity;
		const due = [...new Set([...waiting, ...[...dirty].filter((id) => !busy(id))])]
			.filter((id) => !reading.has(id))
			.sort((a, b) => Number(open(b)) - Number(open(a)) || at(a) - at(b) || 0);
		return due.slice(0, Math.max(0, AT_ONCE - reading.size)).map(startLocal);
	}

	/**
	 * Learns where the teams' repositories are, and says whether that is news. What was known
	 * stands if nobody can say.
	 */
	async function lookAddresses(teams: Reports[]) {
		const time = now();
		const due = [...new Set(teams.flatMap((team) => team.repoIds))].filter((repoId) => {
			const known = addresses.get(repoId);
			if (!known) return true;
			const wait = known.failures ? retryAfter(known.failures) : ADDRESS_MS;
			return !known.asking && time - known.at >= wait;
		});
		const news = await Promise.all(
			due.map(async (repoId) => {
				const known = addresses.get(repoId) ?? { at: time, failures: 0, asking: true };
				const before = address(repoId);
				addresses.set(repoId, known);
				known.asking = true;
				try {
					const url = await loadAddress(repoId);
					// nobody to ask yet: at once with the next tick
					if (url === undefined) known.at = -Infinity;
					else Object.assign(known, { url, at: now(), failures: 0 });
				} catch {
					Object.assign(known, { at: now(), failures: known.failures + 1 });
				} finally {
					known.asking = false;
				}
				if (address(repoId) === before) return false;
				for (const { team, repoIds } of teams) if (repoIds.includes(repoId)) tell(team);
				return true;
			})
		);
		return news.includes(true);
	}

	/**
	 * Where a repository is on its forge: `null` if on none we know, `undefined` while nobody
	 * could say, however often that failed. It must not make the team's own look foreign.
	 */
	const address = (repoId: string) => addresses.get(repoId)?.url;

	/** Every pull request a worktree's standing knows, by address. */
	function standingPulls() {
		const known = new Map<string, { source: object; pull: ReportedPull }>();
		for (const { upstream } of remotes.values()) {
			if (!upstream?.repoUrl) continue;
			for (const pull of upstream.others ?? [])
				if (pull.state !== 'unknown')
					known.set(reportKey(upstream.repoUrl, pull.number), { source: pull, pull });
		}
		// Last: a worktree on the branch knows more than another one's history.
		for (const { upstream } of remotes.values()) {
			const pull = upstream?.pull;
			if (upstream?.repoUrl && pull && pull.state !== 'unknown')
				known.set(reportKey(upstream.repoUrl, pull.number), {
					source: pull,
					pull: { ...pull, branch: upstream.branch }
				});
		}
		return known;
	}

	/** Notes which reported pull requests are wanted, and what worktrees know of them. */
	function noteReports(teams: Reports[]) {
		const wanted = new Map<string, Set<string>>();
		const known = standingPulls();
		for (const { team, repoIds, pulls } of teams) {
			const origins = new Set(repoIds.map((repoId) => address(repoId)?.toLowerCase()));
			for (const { origin, number } of pulls) {
				if (!origins.has(origin.toLowerCase())) continue;
				const key = reportKey(origin, number);
				const asking = wanted.get(key) ?? new Set();
				wanted.set(key, asking.add(team));
				if (!reported.has(key))
					reported.set(key, {
						origin,
						number,
						teams: asking,
						at: -Infinity,
						revision: 0,
						refreshAfterMs: FRESH_MS,
						failures: 0,
						reading: false,
						stale: false
					});
			}
		}
		for (const [key, entry] of reported) {
			const teams = wanted.get(key);
			if (!teams) {
				reported.delete(key);
				continue;
			}
			entry.teams = teams;
			const standing = known.get(key);
			// Kept for when the worktree is archived: it must not have to be read again to stay.
			if (standing && entry.source !== standing.source) {
				Object.assign(entry, { pull: standing.pull, at: now(), failures: 0, stale: false });
				entry.revision++;
				for (const team of teams) tell(team);
			}
			entry.source = standing?.source;
		}
	}

	/** Reads a reported pull request. What was known stands if the forge cannot be asked. */
	async function readReport(entry: NonNullable<ReturnType<typeof reported.get>>) {
		if (!loadPull) return;
		const before = reportedPull(entry.origin, entry.number);
		const { revision } = entry;
		entry.reading = true;
		entry.stale = false;
		const answer = await loadPull(entry.origin, entry.number).catch((error) => ({ error }));
		entry.reading = false;
		// a worktree's standing said so meanwhile, and counts, even if that is gone again
		if (entry.revision !== revision) return;
		entry.at = now();
		if ('error' in answer) {
			entry.failures++;
			if (entry.failures === 1) warn(reportKey(entry.origin, entry.number), reason(answer.error));
		} else {
			const { refreshAfterMs } = answer;
			// a state nobody can make sense of says no more than no answer
			const pull = answer.pull?.state === 'unknown' ? null : answer.pull;
			const same = !!pull && JSON.stringify(pull) === JSON.stringify(entry.pull);
			// One that was there and cannot be read now has not become another.
			if (!same && (pull || !entry.pull)) entry.pull = pull;
			Object.assign(entry, { refreshAfterMs, failures: pull ? 0 : entry.failures + 1 });
		}
		if (reportedPull(entry.origin, entry.number) !== before)
			for (const team of entry.teams) tell(team);
	}

	/**
	 * Looks at the reported pull requests no worktree is known to be on: those nothing is
	 * known of first, the latest before older ones, then what is due. Asking about a finished
	 * one costs no read of its own unless the repository's listing shows a change.
	 */
	async function lookReports() {
		const teams = reports();
		if (!teams.length && !reported.size) return;
		noteReports(teams);
		// asked for anew: a later tick may have noted more while this one waited
		if (await lookAddresses(teams)) noteReports(reports());
		const time = now();
		const due = [...reported.values()].reverse().filter((entry) => {
			if (entry.source || entry.reading) return false;
			if (entry.stale) return true;
			if (entry.failures) return time - entry.at >= retryAfter(entry.failures);
			return !entry.pull || time - entry.at >= entry.refreshAfterMs;
		});
		const running = [...reported.values()].filter((entry) => entry.reading).length;
		await Promise.all(
			due
				.sort((a, b) => Number(!!a.pull) - Number(!!b.pull))
				.slice(0, Math.max(0, REPORTS_AT_ONCE - running))
				.map(readReport)
		);
	}

	function reportedPull(origin: string, number: string): ReportedPull | null | undefined {
		const entry = reported.get(reportKey(origin, number));
		// once may be a hiccup; twice is worth saying
		return entry?.pull === undefined && (entry?.failures ?? 0) > 1 ? null : entry?.pull;
	}

	/** Looks at a worktree now, locally and upstream: see `look`. */
	async function look(
		worktreeId: string,
		{ fresh = false, announce = false }: { fresh?: boolean; announce?: boolean } = {}
	) {
		const token = Symbol();
		if (announce) {
			announced.set(worktreeId, token);
			tell(worktreeId);
		}
		try {
			await Promise.all([lookLocal(worktreeId), lookUpstream(worktreeId, { fresh, again: true })]);
		} finally {
			if (announced.get(worktreeId) === token) {
				announced.delete(worktreeId);
				tell(worktreeId);
			}
		}
	}

	return {
		/**
		 * How a worktree stands; `null` until both local Git and the forge were asked. Half
		 * of it would say the wrong thing: that a branch with a pull request has none.
		 */
		get(worktreeId: string): Standing | null {
			const local = locals.get(worktreeId);
			const before = earlier.get(worktreeId);
			if (!local || (!remotes.has(worktreeId) && !local.missing))
				return before ? { changes: null, upstream: null, earlier: before } : null;
			const upstream = upstreamOf(worktreeId);
			return { changes: local.changes, upstream, ...(!upstream && before && { earlier: before }) };
		},

		address,

		/**
		 * A pull request an agent reported creating: `undefined` until it has been looked up,
		 * `null` if that failed. Only one in a repository of the agent's team is (`Reports`).
		 */
		reported: reportedPull,
		// Include finished PRs and teams with several PRs, even when the sidebar shows no badge.
		referencePulls(all: readonly { id: string; repoId: string; worktreeId: string }[]) {
			const pulls = new Map<
				string,
				Pick<PullRequest, 'number' | 'url' | 'state' | 'title'> & { repoId: string }
			>();
			function add(repoId: string, { number, url, state, title }: PullRequest, current = false) {
				const key = JSON.stringify([repoId, number]);
				if (state !== 'unknown' && (current || !pulls.has(key)))
					pulls.set(key, { repoId, number, url, state, title });
			}
			const ids = new Map<string, string>();
			for (const { repoId, worktreeId, id } of all) {
				if (worktreeId !== id) continue;
				const remote = upstreamOf(worktreeId);
				const origin = remote?.repoUrl ?? address(repoId);
				if (origin) ids.set(origin.toLowerCase(), repoId);
				if (remote?.pull) add(repoId, remote.pull, true);
				for (const pull of (remote ? remote.others : earlier.get(worktreeId)) ?? [])
					add(repoId, pull);
			}
			for (const { origin, pull } of reported.values()) {
				const repoId = ids.get(origin.toLowerCase());
				if (repoId && pull) add(repoId, pull);
			}
			return [...pulls.values()];
		},

		/** Re-read both sides after the turn. Cached answers during outages are for display only. */
		async forQueuedAction(worktreeId: string): Promise<Standing | undefined> {
			const before = locals.get(worktreeId);
			await lookLocal(worktreeId);
			// The turn-end notification may have scheduled another read behind ours.
			if (reading.has(worktreeId)) await reading.get(worktreeId);
			const local = locals.get(worktreeId);
			if (!local || local === before) return;
			if (local.missing) return { changes: null, upstream: null };
			if (!local.changes) return;
			const stamp = remotes.get(worktreeId)?.stamp;
			await lookUpstream(worktreeId, { fresh: true });
			const remote = remotes.get(worktreeId);
			if (
				!remote?.answered ||
				remote.failures ||
				looks.has(worktreeId) ||
				(stamp !== undefined && remote.stamp === stamp) ||
				local !== locals.get(worktreeId) ||
				remote.upstream?.pull?.state === 'unknown' ||
				upstreamOf(worktreeId) !== remote.upstream
			)
				return;
			return { changes: local.changes, upstream: remote.upstream };
		},

		/**
		 * How a worktree stands, sure enough to remove it. Reads local Git first, so that a
		 * newly discovered checkout or earlier branch is included in the decision, even on
		 * the first read after a restart. The forge is not asked again about merged work, nor
		 * within seconds of an answer (the preview's, say). Rejects rather than keep the
		 * person waiting; a check that takes longer goes on, and trying again picks it up.
		 */
		async forTeamArchive(worktreeId: string): Promise<Standing> {
			const previous = locals.get(worktreeId);
			await lookLocal(worktreeId);
			const local = locals.get(worktreeId);
			if (local?.missing) return { changes: null, upstream: upstreamOf(worktreeId) };
			if (!local?.changes) throw new Error(local?.unavailable ?? 'No daemon could say');
			// A failed local read keeps the previous snapshot for display only.
			if (local === previous)
				throw new Error('Could not verify the team’s branches. Try archiving again.');
			const { changes } = local;
			const known = upstreamOf(worktreeId);
			if (allMerged(changes, known)) return { changes, upstream: known };

			const key = JSON.stringify([changes.branch, changes.head, otherBranches(changes)]);
			let check = checks.get(worktreeId);
			const usable =
				check?.key === key &&
				(!check.answer ||
					(now() - check.answer.at < CHECKED_MS &&
						remotes.get(worktreeId)?.upstream === check.answer.upstream));
			if (!check || !usable) {
				const started: Check = { key, done: verifyUpstream(worktreeId) };
				check = started;
				checks.set(worktreeId, started);
				started.done.then(
					(upstream) => (started.answer = { at: now(), upstream }),
					() => checks.get(worktreeId) === started && checks.delete(worktreeId)
				);
			}
			const upstream = await within(
				check.done,
				ARCHIVE_WAIT_MS,
				'The forge is taking long to say whether pull requests are open. Try archiving again in a moment.'
			);
			return { changes, upstream };
		},

		/** The same, with all that someone looking at the worktree is shown. */
		state(worktreeId: string): WorktreeStanding | null {
			const local = locals.get(worktreeId);
			const remote = remotes.get(worktreeId);
			if (!local && !remote) return null;
			return {
				changes: local?.changes ?? null,
				unavailable: local?.unavailable ?? null,
				missing: local?.missing ?? false,
				version: local?.version ?? 0,
				upstream: upstreamOf(worktreeId),
				upstreamProblem: remote?.problem ?? null,
				// a worktree that is not there has no branch to ask the forge about
				checking: !local || (!remote && !local.missing) || announced.has(worktreeId)
			};
		},

		/**
		 * Looks at a worktree now, locally and upstream. `fresh`: upstream as of now, because
		 * something may just have happened there that nothing here shows (a pull request
		 * opened, a review). `announce`: say that what is known may be out of date meanwhile.
		 */
		look,

		/**
		 * An agent's tool said something in a worktree. Where that names a pull request of its
		 * repository and the worktree has none open that we know of, it may just have been
		 * opened: looked for at once, rather than at the end of the turn.
		 */
		toolSaid(worktreeId: string, output: string) {
			const upstream = remotes.get(worktreeId)?.upstream;
			if (!upstream?.repoUrl || upstream.pull?.state === 'open') return;
			const seen = named.get(worktreeId) ?? new Set<string>();
			const before = seen.size;
			for (const [, url, number] of output.matchAll(PULL_URL))
				if (url.toLowerCase() === upstream.repoUrl.toLowerCase()) seen.add(number);
			if (seen.size === before) return;
			named.set(worktreeId, seen);
			void look(worktreeId, { fresh: true });
		},

		/**
		 * Pull requests of these branches of a repository (`repoUrl`) changed: looks at the
		 * worktrees that are, or were, on one of them. One being looked at already is looked
		 * at again with the next tick: that look may be what noticed, or have come too early.
		 */
		pullsChanged(repoUrl: string, branches: string[]) {
			const changed = new Set(branches);
			for (const [id, { upstream }] of remotes) {
				if (upstream?.repoUrl?.toLowerCase() !== repoUrl.toLowerCase()) continue;
				const own = [upstream.branch, ...otherBranches(locals.get(id)?.changes)];
				if (!own.some((branch) => changed.has(branch))) continue;
				if (looks.has(id)) stale.add(id);
				else void lookUpstream(id);
			}
			// looked at with the next tick
			for (const entry of reported.values())
				if (
					entry.origin.toLowerCase() === repoUrl.toLowerCase() &&
					entry.pull?.branch &&
					changed.has(entry.pull.branch)
				)
					entry.stale = true;
		},

		/**
		 * The worktree's pull request was merged from here: shown at once, rather than once the
		 * forge has been asked again (a look that started before the merge no longer counts).
		 */
		merged(worktreeId: string, number: string) {
			looks.delete(worktreeId);
			const remote = remotes.get(worktreeId);
			const pull = remote?.upstream?.pull;
			if (!remote?.upstream || pull?.number !== number || pull.state === 'merged') return;
			remote.upstream = { ...remote.upstream, pull: { ...pull, state: 'merged' } };
			tell(worktreeId);
		},

		/** A daemon says something changed in a worktree. */
		changed(worktreeId: string) {
			// someone is looking: at once, whoever is at work there
			if (open(worktreeId)) return void lookLocal(worktreeId);
			dirty.add(worktreeId);
			pump();
		},

		/**
		 * Looks at what is due: worktrees someone has open first, then those nothing is known
		 * of, then the stalest.
		 * `reconnected`: a daemon is there (again) to ask.
		 */
		async tick(reconnected = false) {
			// before the standing of an archived worktree is forgotten: its pull request may stay
			const reportsRead = lookReports();
			const inUse = worktrees();
			const used = new Set(inUse);
			for (const known of [locals, remotes, announced, earlier, named, checks])
				for (const id of known.keys()) if (!used.has(id)) known.delete(id);
			for (const pending of [dirty, waiting, stale])
				for (const id of pending) if (!used.has(id)) pending.delete(id);
			const key = inUse.join(' ');
			if (reconnected || key !== watched) {
				watched = key;
				options.watch?.(inUse);
			}
			const time = now();

			for (const id of inUse) {
				if (reading.has(id)) continue;
				const local = locals.get(id);
				if (!local) {
					waiting.add(id);
					continue;
				}
				const atWork = busy(id) && !open(id);
				const every =
					!local.changes && !local.missing
						? reconnected
							? 0
							: RETRY_MS
						: atWork
							? BUSY_LOCAL_MS
							: LOCAL_FALLBACK_MS;
				// what a daemon may have missed while it was away, where someone is looking
				if ((reconnected && open(id)) || time - local.at >= every) waiting.add(id);
			}
			const localDue = pump();

			const first: string[] = [];
			const due: { id: string; due: number }[] = [];
			for (const id of inUse) {
				if (looks.has(id) || locals.get(id)?.missing) continue;
				const remote = remotes.get(id);
				if (!remote || (reconnected && (!remote.answered || open(id)))) {
					first.push(id);
					continue;
				}
				const interval = stale.has(id) ? 0 : intervalOf(id, remote);
				if (remote.at + interval <= time) due.push({ id, due: remote.at + interval });
			}
			await Promise.all([
				reportsRead,
				...localDue,
				...first.slice(0, Math.max(0, FIRST_AT_ONCE - looks.size)).map((id) => lookUpstream(id)),
				...poll(
					due.sort((a, b) => a.due - b.due).map((entry) => entry.id),
					(id) => lookUpstream(id)
				)
			]);
		},

		/** Calls `listener` whenever something more is known of a worktree. Returns how to stop that. */
		subscribe(listener: (worktreeId: string) => void) {
			listeners.add(listener);
			return () => listeners.delete(listener);
		}
	};
}

export type Standings = ReturnType<typeof createStandings>;
