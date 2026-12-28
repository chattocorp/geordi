import { error } from '@sveltejs/kit';
import type { IssueBudget, ItemAddress, LookedUpIssue } from '@geordi/upstream';
import { retryAfter } from './standings.ts';
import { FOREIGN_ISSUE, issueKey, type createWorkspaces, type IssueLink } from './workspaces.ts';

/** An issue a team works on, with how it stands where its forge has said. */
export type LinkedIssue = IssueLink & {
	title?: string;
	state?: 'open' | 'closed';
	/**
	 * Its forge was asked and could not say, not even earlier, or its repository is no longer
	 * in Geordi. Absent while it is yet to be asked.
	 */
	unavailable?: true;
};

type Known = {
	url: string;
	/** Who links it. None while it is only being checked, or no longer linked. */
	teams: Set<string>;
	at: number;
	/** `undefined` until its forge answered; `null` if there is no such issue to read. */
	issue?: LookedUpIssue['issue'];
	refreshAfterMs: number;
	staleAfterMs: number;
	failures: number;
	/** It is a pull request. */
	pull?: boolean;
	/** The read under way. */
	reading?: Promise<void>;
	/** Something happened in its repository that may have closed it. */
	stale: boolean;
};

const HOUR_MS = 60 * 60_000;
/** How long linking waits for the forge to say that this is an issue. */
const CHECK_WAIT_MS = 5_000;
/** Of a forge that cannot be told. Reading then says why. */
const UNKNOWN: IssueBudget = { host: '', atOnce: 1, perHour: Infinity };
const PULL = 'This is a pull request. Only issues can be linked.';

const reason = (cause: unknown) => (cause instanceof Error ? cause.message : String(cause));

/**
 * The issues teams work on (FDR-031): linking them, and how they stand upstream. The links
 * are events (`workspaces`); titles and states are asked of the forge, kept in memory for
 * everyone, and never stored (ADR-003). No listing says when an issue changes, so all that
 * is due is read together, now and then, and sooner when pull requests of its repository
 * changed: merging one is how most issues are closed.
 */
export function createLinkedIssues(options: {
	workspaces: Pick<
		ReturnType<typeof createWorkspaces>,
		'issueRepos' | 'isRegistered' | 'issueLinks' | 'linkIssue' | 'unlinkIssue'
	>;
	/** What a URL leads to on its forge; `null` if to no issue or pull request we know of. */
	locate: (url: string) => Promise<ItemAddress | null>;
	/** Where a repository is on its forge; `null` if on none. Rejects if there is no telling. */
	address: (repoId: string) => Promise<string | null>;
	/** Reads an issue. Rejects if its forge could not be asked. */
	load: (url: string) => Promise<LookedUpIssue>;
	/** How much may be asked of its forge. */
	budget: (url: string) => Promise<IssueBudget>;
	warn?: (problem: string) => void;
	now?: () => number;
}) {
	const { workspaces, locate, address, load, budget, warn = () => {}, now = Date.now } = options;
	/** By `issueKey`: forges write the same address in more than one case. */
	const known = new Map<string, Known>();
	const listeners = new Set<(team: string) => void>();

	/**
	 * The issue at `url`, in one of these repositories: one that may be linked. Rejects with
	 * what to tell whoever named it.
	 */
	async function find(url: string, repoIds: string[]): Promise<IssueLink> {
		const item = await locate(url.trim());
		if (!item) error(400, 'This is not the URL of an issue on a forge Geordi knows.');
		if (item.kind === 'pull') error(400, PULL);
		const repoUrl = item.repoUrl.toLowerCase();
		let unsure = false;
		for (const repoId of repoIds) {
			const at = await address(repoId).catch(() => void (unsure = true));
			if (at?.replace(/\/$/, '').toLowerCase() !== repoUrl) continue;
			if (await isPull(item.url)) error(400, PULL);
			return { url: item.url, number: item.number, repoId };
		}
		if (unsure) error(503, 'Could not check which repository this issue is in. Try again.');
		error(400, FOREIGN_ISSUE);
	}

	/** What the pages and agents are shown of a linked issue. */
	function describe(link: IssueLink): LinkedIssue {
		if (!workspaces.isRegistered(link.repoId)) return { ...link, unavailable: true };
		const entry = known.get(issueKey(link.url));
		return { ...link, ...(entry && standing(entry)) };
	}
	function standing({ issue, failures }: Known): Omit<LinkedIssue, keyof IssueLink> {
		if (issue) return issue;
		// once may be a hiccup; twice is worth saying
		return issue === null || failures > 1 ? { unavailable: true } : {};
	}

	function tell({ url }: Known, teams: Set<string>) {
		for (const team of teams)
			for (const listener of listeners)
				try {
					listener(team);
				} catch (cause) {
					warn(`${url}: ${reason(cause)}`);
				}
	}

	/** What is known of the issue at `url`: kept while it is linked, or until it is due again. */
	function entryOf(url: string): Known {
		const key = issueKey(url);
		const entry = known.get(key) ?? {
			url,
			teams: new Set(),
			at: 0,
			refreshAfterMs: 0,
			staleAfterMs: 0,
			failures: 0,
			stale: false
		};
		known.set(key, entry);
		return entry;
	}

	/** Notes who links what, and forgets what nobody links any more. */
	function note() {
		const wanted = new Map<Known, Set<string>>();
		for (const { team, urls } of workspaces.issueLinks())
			for (const url of urls) {
				const entry = entryOf(url);
				wanted.set(entry, (wanted.get(entry) ?? new Set()).add(team));
			}
		for (const [key, entry] of known) {
			const teams = wanted.get(entry) ?? new Set();
			// The repository of an issue may be gone, or back, and with it the issue's page here.
			const changed = entry.teams.symmetricDifference(teams);
			entry.teams = teams;
			tell(entry, changed);
			if (!teams.size && isDue(entry)) known.delete(key);
		}
	}

	function isDue(entry: Known) {
		if (entry.reading) return false;
		// A merged pull request closes an issue. It does not bring a missing one about.
		const next = entry.stale && entry.issue ? entry.staleAfterMs : entry.refreshAfterMs;
		return now() - entry.at >= (entry.failures ? retryAfter(entry.failures) : next);
	}

	/** Notes what is now known of an issue, and tells its teams if that is news. */
	function settle(entry: Known, answer: LookedUpIssue | null) {
		const before = JSON.stringify(standing(entry));
		entry.at = now();
		if (answer) {
			// One that was there and cannot be read now has not become another.
			if (answer.issue || !entry.issue) entry.issue = answer.issue;
			entry.pull = answer.pull;
			entry.refreshAfterMs = answer.refreshAfterMs;
			entry.staleAfterMs = answer.staleAfterMs;
			entry.failures = 0;
		} else entry.failures++;
		if (JSON.stringify(standing(entry)) !== before) tell(entry, entry.teams);
	}

	/** What is being asked of each forge, and when it was asked in the last hour. */
	const hosts = new Map<string, { running: number; starts: number[] }>();
	function hostOf({ host, perHour }: IssueBudget) {
		const asked = hosts.get(host) ?? { running: 0, starts: [] };
		hosts.set(host, asked);
		if (perHour < Infinity) asked.starts = asked.starts.filter((at) => now() - at < HOUR_MS);
		return asked;
	}

	/** Reads an issue, or waits for the read under way. Never rejects. */
	function read(entry: Known, limit: IssueBudget) {
		return (entry.reading ??= (async () => {
			const asked = hostOf(limit);
			asked.running++;
			if (limit.perHour < Infinity) asked.starts.push(now());
			entry.stale = false;
			let answer: LookedUpIssue | null = null;
			try {
				answer = await load(entry.url);
			} catch (cause) {
				if (!entry.failures) warn(`${entry.url}: ${reason(cause)}`);
			}
			asked.running--;
			entry.reading = undefined;
			settle(entry, answer);
		})());
	}

	/**
	 * Reads what is due, the longest waiting first. A forge that can answers for many with one
	 * request; of others no more is asked than leaves room for everything else.
	 */
	async function tick() {
		note();
		const due = [...known.values()]
			.filter((entry) => entry.teams.size && isDue(entry))
			.sort((a, b) => a.at - b.at);
		const limits = await Promise.all(due.map(({ url }) => budget(url).catch(() => UNKNOWN)));
		await Promise.all(
			due.map((entry, i) => {
				const { running, starts } = hostOf(limits[i]);
				if (running >= limits[i].atOnce || starts.length >= limits[i].perHour) return;
				// another tick may have come to it meanwhile
				if (isDue(entry)) return read(entry, limits[i]);
			})
		);
	}

	/**
	 * Whether a pull request is at what reads as an issue's address: GitHub has both
	 * under each other's. Asks at once if that is not known, but only waits so long.
	 */
	async function isPull(url: string) {
		const limit = await budget(url).catch(() => UNKNOWN);
		const entry = entryOf(url);
		if (!entry.issue && (entry.reading || isDue(entry)))
			await Promise.race([
				read(entry, limit),
				new Promise((resolve) => setTimeout(resolve, CHECK_WAIT_MS).unref())
			]);
		return !!entry.pull;
	}

	return {
		describe,
		tick,

		/** Links the issue at `url` to the team of a workspace, or of one of its sessions. */
		async link(id: string, url: string, actor: string) {
			const issue = await find(url, workspaces.issueRepos(id, actor));
			workspaces.linkIssue(id, issue, actor);
			void tick();
		},

		async unlink(id: string, url: string, actor: string) {
			// also while its forge is no longer set up: then only the address as it was linked will do
			const item = await locate(url.trim()).catch(() => null);
			workspaces.unlinkIssue(id, item?.url ?? url.trim(), actor);
		},

		/**
		 * The issue a new workspace is started from. `undefined` if it is not one of the chosen
		 * repository, or there is no telling: that never keeps a workspace from starting.
		 */
		async forNew(repoId: string, url: string): Promise<IssueLink | undefined> {
			try {
				return await find(url, [repoId]);
			} catch (cause) {
				const problem = (cause as { body?: { message?: string } }).body?.message ?? reason(cause);
				if (problem !== FOREIGN_ISSUE && problem !== PULL) warn(`${url}: ${problem}`);
				return undefined;
			}
		},

		/** Pull requests of a repository changed: one may have closed an issue. */
		pullsChanged(repoUrl: string) {
			const prefix = `${repoUrl.replace(/\/$/, '')}/`.toLowerCase();
			for (const entry of known.values())
				if (entry.url.toLowerCase().startsWith(prefix)) entry.stale = true;
		},

		/** Calls `listener` with a team when more is known of an issue of its. Returns how to stop that. */
		subscribe(listener: (team: string) => void) {
			listeners.add(listener);
			return () => listeners.delete(listener);
		}
	};
}
