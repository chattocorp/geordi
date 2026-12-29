import {
	CI_REFRESH_MS,
	countChecks,
	type PullRequest,
	type Upstream,
	type UpstreamBranch
} from '@geordi/protocol';
import type { ForgeProvider, Thread } from 'forges';
import { checksReadWith, graphqlOf, groupPullChecks, toPullCheck } from './checks.ts';
import {
	findBranchPull,
	findPull,
	isFor,
	pullRef,
	readThread,
	sidebarThread
} from './find-pull.ts';
import { concernsOne, rollupCounts } from './pull-batch.ts';
import { mergeUnknown, summarise, withKnownMergeability } from './pulls.ts';
import {
	createRecentPulls,
	ownBranch,
	pickFor,
	type ListedPull,
	type Repo
} from './recent-pulls.ts';
import { forges, limits } from './registry.ts';

/**
 * How branches stand upstream (ADR-018): a worktree's own, and the others it has been on.
 *
 * A repository's listing of recent pull requests says which of them changed. On GitHub,
 * signed in, one request every `CI_REFRESH_MS` lists them for every repository in use
 * (`pollPulls`), and `onPullsChanged` says whose pull request to look at again. So a look
 * is only needed now and then for what no listing says. Elsewhere, looking now and then is
 * how changes are found.
 */

const FRESH_ANONYMOUS_MS = 5 * 60_000;
const NO_PULL_MS = 20_000;
const SETTLED_MS = 60_000;
/** How soon to look again at a branch without an open pull request where the listings are polled. */
const POLLED_MS = 5 * 60_000;
/**
 * How often an open pull request is read in full though the listing says it is unchanged:
 * whether it conflicts with its base changes when the base moves, which does not count as
 * an update of the pull request.
 */
const OPEN_READ_MS = 60_000;
/**
 * How many times in a row an open pull request is read again at the next look while the
 * forge is still working out whether it can be merged (GitHub does so lazily). After that,
 * it is read as usual: a forge that never says must not cost a full read at every look.
 */
const UNSETTLED_READS = 3;
/** How long a repository is polled after someone last asked about a branch of it. */
const IN_USE_MS = 20 * 60_000;

/** Branches of a repository, by the address of its page, whose pull requests changed. */
export type PullsChanged = (repoUrl: string, branches: string[]) => void;
const listeners = new Set<PullsChanged>();

/** Calls `listener` when a listing shows that pull requests changed. Returns how to stop that. */
export function onPullsChanged(listener: PullsChanged) {
	listeners.add(listener);
	return () => listeners.delete(listener);
}

const recentPulls = createRecentPulls((provider, repo, branches) => {
	const url = provider.urlFor({ repo });
	if (url) for (const listener of listeners) listener(url, branches);
});

/** When each remote was last asked about. */
const inUse = new Map<string, number>();
let polling: Promise<unknown> | undefined;

/** Lists the pull requests of every repository in use again, where one request does for all. */
export function pollPulls(now = Date.now()): Promise<unknown> {
	return (polling ??= poll(now).finally(() => (polling = undefined)));
}

async function poll(now: number) {
	const all = await forges();
	const lists = [...inUse].map(async ([remote, at]) => {
		if (now - at >= IN_USE_MS) return void inUse.delete(remote);
		const found = all.parseUrl(remote);
		if (!found || !graphqlOf(found.provider)) return;
		const { provider, repo } = found;
		// one that was listed a moment ago, because someone asked, can wait for the next round
		await limits.read(new URL(provider.baseUrl).host, () =>
			recentPulls(provider, repo, CI_REFRESH_MS / 2, now)
		);
	});
	// what cannot be listed now is said where someone asks about it
	await Promise.allSettled(lists);
}

/** The repository's listing: from now if asked `fresh`, else as the last round of polling left it. */
function listingOf(provider: ForgeProvider, repo: Repo, fresh: boolean, now: number) {
	const maxAge = graphqlOf(provider) ? 2 * CI_REFRESH_MS : CI_REFRESH_MS;
	return recentPulls(provider, repo, fresh && provider.authKind !== 'anonymous' ? 0 : maxAge, now);
}

/** How soon to look again: soon while something is under way that no listing tells of. */
function nextLook(provider: ForgeProvider, pull: PullRequest | null, unsettled = false): number {
	if (provider.authKind === 'anonymous') return FRESH_ANONYMOUS_MS;
	const polled = !!graphqlOf(provider);
	if (pull?.state === 'open')
		return polled && !unsettled && !isPending(pull) ? OPEN_READ_MS : CI_REFRESH_MS;
	return polled ? POLLED_MS : pull ? SETTLED_MS : NO_PULL_MS;
}

const isPending = (pull: PullRequest) =>
	pull.checks?.state === 'pending' || !!pull.checks?.counts?.pending;

/** Background standings need only counts. An open workspace also requests individual checks. */
async function checksFor(
	provider: ForgeProvider,
	repo: Repo,
	pull: Thread,
	includeChecks: boolean
) {
	const counts = rollupCounts(pull);
	const sha = pull.branches?.head.sha;
	if (
		(!includeChecks && (counts || pull.state !== 'open')) ||
		(!pull.checks && !(includeChecks && graphqlOf(provider))) ||
		!sha ||
		!provider.can('checks.list')
	)
		return { counts };
	try {
		const known = checksReadWith(pull);
		const page = known ? { items: known } : await provider.checks.list(repo, sha);
		if (
			!page.cursor &&
			!page.warnings?.some((warning) => warning.code === 'checks_unreadable') &&
			page.items.length
		) {
			if (!includeChecks) return { counts: countChecks(page.items) };
			const { items, ...groups } = await groupPullChecks(provider, pull, page.items);
			return {
				counts: counts ?? (items.length ? countChecks(items) : undefined),
				items: items.map(toPullCheck),
				...groups
			};
		}
		if (includeChecks && graphqlOf(provider) && page.items.length)
			return { counts, commitChecks: page.items.map(toPullCheck) };
	} catch {
		// The pull request summary is still available.
	}
	return { counts };
}

type Cached = {
	/** What it is about: the remote and the branch, here and there. */
	key: string;
	at: number;
	includeChecks: boolean;
	/** When the pull request was last read in full, and its stamp in the listing then. */
	readAt?: number;
	stamp?: string;
	/** How many reads in a row found its forge still working out whether it can be merged. */
	unsettled: number;
	sha: string | null;
	value: Upstream;
};
const cache = new Map<string, Cached>();
/** Lookups under way, by worktree and whether with checks: calls that arrive meanwhile share them. */
const looking = new Map<string, Promise<Upstream | null>>();

type Options = {
	/** First background read, before anyone has opened the workspace. */
	initial?: boolean;
	/** Ask the forge now, rather than answer from what was learnt a moment ago. */
	fresh?: boolean;
	/** Someone has the worktree open: with each of the pull request's checks. */
	includeChecks?: boolean;
};

/**
 * How the branch a worktree is on stands upstream. `null` if its remote is on no forge we
 * know. Reads the pull request only where the listing or its own state gives reason to.
 * Calls that arrive while a lookup is under way share it, unless asked to look afresh: an
 * answer to that must not come from a lookup that began before it.
 */
export function branchStanding(
	worktreeId: string,
	branch: UpstreamBranch,
	options: Options = {},
	now = Date.now()
): Promise<Upstream | null> {
	const key = JSON.stringify([worktreeId, branch, !!options.includeChecks, !!options.initial]);
	const shared = !options.fresh && looking.get(key);
	if (shared) return shared;
	const lookup = lookUp(worktreeId, branch, options, now).finally(() => {
		if (looking.get(key) === lookup) looking.delete(key);
	});
	looking.set(key, lookup);
	return lookup;
}

async function lookUp(
	worktreeId: string,
	{ remote, local, branch, sha, tracked, defaultBranch }: UpstreamBranch,
	{ fresh: asked = false, includeChecks = false, initial = false }: Options,
	now: number
): Promise<Upstream | null> {
	const found = (await forges()).parseUrl(remote);
	if (!found) {
		cache.delete(worktreeId);
		return null;
	}
	const { provider, repo } = found;
	const anonymous = provider.authKind === 'anonymous';
	const polled = !!graphqlOf(provider);
	const host = new URL(provider.baseUrl).host;
	const pushed = sha !== null;
	const base: Upstream = {
		localBranch: local,
		checkedAt: now,
		forge: provider.forge,
		repo: `${repo.owner}/${repo.name}`,
		repoUrl: provider.urlFor({ repo }) ?? null,
		branch,
		...(defaultBranch && { defaultBranch }),
		pushed,
		createUrl: null,
		pull: null
	};
	const key = JSON.stringify([remote, branch, local]);
	const cached = cache.get(worktreeId);
	const baseline = cached?.key === key ? cached : undefined;
	const previous = baseline?.value;
	// A branch that is not upstream has no pull request to look for: unless it once was.
	// Forges delete a branch when its pull request is merged, and the next fetch forgets
	// it here; the pull request is still there, and still this branch's. What is left of
	// the push is that Git was told where the branch goes, or that we saw its pull request.
	if (!pushed && !previous?.pull && !tracked) return base;
	inUse.set(remote, now);

	// Without credentials there are few requests: those are for looking now and then.
	if (
		anonymous &&
		previous?.pushed === pushed &&
		(!includeChecks || baseline?.includeChecks) &&
		now - baseline!.at < FRESH_ANONYMOUS_MS
	)
		return previous;

	try {
		return await limits.read(host, look);
	} catch (error) {
		// Rate limited: what we last knew will do, until the forge lets us ask again.
		if (previous && limits.paused(host)) return previous;
		throw error;
	}

	async function look(): Promise<Upstream> {
		const known = previous?.pull ?? null;
		const listing = provider.can('threads.list')
			? await listingOf(provider, repo, asked, now)
			: null;
		const listed = listing && pickFor(listing.pulls, branch);
		// An open pull request must be read again whatever the listing says: when asked (a
		// change made here need not show there), at a new head (a push lists it as updated only
		// once the forge has caught up), and for its checks one by one and whether it conflicts
		// with its base, which change without it counting as updated.
		const unsettled = baseline?.unsettled ?? 0;
		const due =
			!baseline?.readAt ||
			(includeChecks && !baseline.includeChecks) ||
			(known?.state === 'open' &&
				(asked ||
					baseline.sha !== sha ||
					isPending(known) ||
					(unsettled > 0 && unsettled <= UNSETTLED_READS) ||
					now - baseline.readAt >= OPEN_READ_MS));
		/** `undefined`: what we know stands. */
		let pull: Thread | null | undefined;
		const sidebar = initial && polled && !includeChecks && !asked && !baseline;
		if (sidebar) {
			pull = listing?.complete && !listed ? null : await sidebarThread(provider, repo, branch);
		} else if (listed) {
			const same = known?.number === listed.number && baseline?.stamp === listed.stamp;
			pull = same && !due ? undefined : await readThread(provider, pullRef(repo, listed.number));
		} else if (
			asked &&
			!anonymous &&
			pushed &&
			!known &&
			(polled || provider.can('search.threads'))
		) {
			// One opened during this turn may not be in the repository listing yet.
			pull = await findPull(provider, repo, branch);
		} else if (listing && (listing.complete || baseline)) {
			// Not among the recently updated: there is none, or it has not changed since we read it.
			pull = !known ? null : due ? await readKnown(known.number) : undefined;
		} else pull = await findPull(provider, repo, branch);

		if (pull && !sidebar) noteNumbered(repo, pull, listed?.stamp, now);
		const reread = pull !== undefined;
		const unknown = !!pull && mergeUnknown(pull);
		const unsettledNow = reread ? (unknown ? unsettled + 1 : 0) : unsettled;
		const read = pull
			? summarise(pull, sidebar ? {} : await checksFor(provider, repo, pull, includeChecks))
			: null;
		// Not knowing for a moment whether it can be merged does not make it mergeable.
		const summary = !reread ? known : read && unknown ? withKnownMergeability(read, known) : read;
		const value: Upstream = {
			...base,
			refreshAfterMs: nextLook(
				provider,
				summary,
				unsettledNow > 0 && unsettledNow <= UNSETTLED_READS
			),
			pull: summary,
			createUrl:
				!summary && pushed && defaultBranch
					? (provider.urlFor({ compare: { repo, base: defaultBranch, head: branch } }) ?? null)
					: null
		};
		// A lookup that began later may have answered already.
		const latest = cache.get(worktreeId);
		if (!latest || latest === cached || latest.at <= now)
			cache.set(worktreeId, {
				key,
				at: now,
				includeChecks: reread ? includeChecks : !!baseline?.includeChecks,
				readAt: reread ? now : baseline?.readAt,
				stamp: reread ? listed?.stamp : baseline?.stamp,
				unsettled: unsettledNow,
				sha,
				value
			});
		return value;
	}

	/** The pull request we know of, read again; or, closed or retargeted, its successor. */
	async function readKnown(number: string): Promise<Thread | null> {
		const pull = await readThread(provider, pullRef(repo, number));
		return pull?.state === 'open' && isFor(pull, repo, branch)
			? pull
			: await findPull(provider, repo, branch);
	}
}

/** Archive needs branch states and warning titles, never reviews or CI. Keep these
 * summaries out of the full standing cache. Other forges use the regular lookup. */
export async function archiveStanding(
	{ remote, local, branch, sha, tracked }: UpstreamBranch,
	others: string[],
	hadPull: boolean
): Promise<Upstream | undefined> {
	const found = (await forges()).parseUrl(remote);
	if (!found || !graphqlOf(found.provider)) return undefined;
	const { provider, repo } = found;
	const checkedAt = Date.now();
	const branches = [...new Set([branch, ...others])];
	const pulls = await limits.read(new URL(provider.baseUrl).host, () =>
		Promise.all(
			branches.map(async (name) => {
				if (name === branch && !sha && !tracked && !hadPull) return null;
				const pull = await findBranchPull(provider, repo, name);
				if (!pull) return null;
				return {
					branch: name,
					number: String(pull.number),
					title: pull.title,
					url: pull.url,
					state:
						pull.state === 'OPEN'
							? 'open'
							: pull.state === 'MERGED'
								? 'merged'
								: pull.state === 'CLOSED'
									? 'closed'
									: 'unknown',
					draft: pull.isDraft,
					base: pull.baseRefName,
					checks: null,
					review: null
				} satisfies PullRequest & { branch: string };
			})
		)
	);
	return {
		forge: provider.forge,
		repo: `${repo.owner}/${repo.name}`,
		repoUrl: provider.urlFor({ repo }) ?? null,
		localBranch: local,
		branch,
		checkedAt,
		pushed: sha !== null,
		createUrl: null,
		pull: pulls[0],
		others: pulls.slice(1).filter((pull) => pull !== null)
	};
}

type Other = { at: number; stamp?: string; pull: PullRequest | null };

/** Whether to read a known pull request again: the listing has another stamp for it, or it is open and may have changed unlisted. */
const isDue = (known: Other, listed: ListedPull | undefined, fresh: boolean, now: number) =>
	(!!listed && listed.stamp !== known.stamp) ||
	(known.pull?.state === 'open' &&
		(fresh || isPending(known.pull) || now - known.at >= OPEN_READ_MS));

/** What is known of other branches' pull requests, by repository: their numbers, and each as last read. */
const others = new Map<
	string,
	{ numbers: Map<string, string | null>; pulls: Map<string, Other> }
>();

/**
 * The pull requests of a workspace's other branches (FDR-024), one per branch: the open
 * one if there is one, otherwise the most recently updated. Its own, not a fork's of the
 * same name. One that is no longer among the repository's recent ones is still known.
 * `fresh`: as of now, not of a moment ago (asked just before something that can't be taken
 * back).
 */
export async function branchPulls(
	remote: string,
	branches: string[],
	{ fresh = false, sidebar = false }: { fresh?: boolean; sidebar?: boolean } = {},
	now = Date.now()
): Promise<(PullRequest & { branch: string })[]> {
	if (!branches.length) return [];
	const located = (await forges()).parseUrl(remote);
	if (!located?.provider.can('threads.list')) return [];
	const { provider, repo } = located;
	const key = `${repo.owner}/${repo.name} ${remote}`;
	const { numbers, pulls } = others.get(key) ?? { numbers: new Map(), pulls: new Map() };
	others.set(key, { numbers, pulls });
	inUse.set(remote, now);

	async function find(branch: string, listing: Awaited<ReturnType<typeof listingOf>>) {
		if (sidebar && !fresh && graphqlOf(provider)) {
			if (listing.complete && !pickFor(listing.pulls, branch)) return null;
			const thread = await sidebarThread(provider, repo, branch);
			return thread && summarise(thread);
		}
		const listed = pickFor(listing.pulls, branch);
		if (listed) numbers.set(branch, listed.number);
		// older than the listing goes back: looked for once, since it would be listed if it changed
		else if (!numbers.has(branch) && !listing.complete && graphqlOf(provider)) {
			const found = await findBranchPull(provider, repo, branch);
			numbers.set(branch, found ? String(found.number) : null);
		}
		const number = numbers.get(branch);
		if (!number) return null;

		const known = pulls.get(number);
		if (known && !isDue(known, listed, fresh, now)) return known.pull;
		const anonymous = provider.authKind === 'anonymous';
		if (known && !listed && anonymous && now - known.at < FRESH_ANONYMOUS_MS) return known.pull;
		// A listing says nothing of the checks and reviews that an open one still needs.
		const enough = listed && (listed.state !== 'open' || anonymous);
		const thread = (enough && listed.thread) || (await readThread(provider, pullRef(repo, number)));
		noteNumbered(repo, thread, listed?.stamp, now);
		const pull = summarise(thread, { counts: rollupCounts(thread) });
		// a listing does not say how the checks stand: that is not the same as there being none
		if (thread === listed?.thread && pull.state === 'open')
			pull.checks ??= { state: 'unknown', total: null, failed: null, url: null };
		pulls.set(number, { at: now, stamp: listed?.stamp, pull });
		return pull;
	}

	return limits.read(new URL(provider.baseUrl).host, async () => {
		const listing = await listingOf(provider, repo, fresh, now);
		const found = await Promise.all(
			branches.map(async (branch) => {
				const pull = await find(branch, listing);
				return pull ? [{ ...pull, branch }] : [];
			})
		);
		return found.flat();
	});
}

/** A pull request looked up by its number; `null` if there is none to read. */
export type NumberedPull = {
	/** With the branch it is from, unless that is a fork's. */
	pull: (PullRequest & { branch?: string }) | null;
	/** How soon to ask again: one that has not changed costs no request of its own. */
	refreshAfterMs: number;
};

/**
 * Pull requests as last read, by repository and number, whoever read them: a worktree may
 * have seen one reopened that has left the listing by the time it is asked about by number.
 */
const numbered = new Map<
	string,
	{ at: number; stamp?: string; pull: NonNullable<NumberedPull['pull']> }
>();
const numberedKey = (repo: Repo, number: string) =>
	JSON.stringify([repo.instance, repo.owner, repo.name, number]).toLowerCase();

/** Notes a pull request as read by a lookup that began at `at`, unless a later one has. */
function noteNumbered(repo: Repo, thread: Thread, stamp: string | undefined, at: number) {
	if (thread.state === 'unknown') return null;
	const key = numberedKey(repo, thread.ref.number);
	const latest = numbered.get(key);
	if (latest && latest.at > at) return latest.pull;
	const branch = ownBranch(thread, repo);
	const pull = {
		...summarise(thread, { counts: rollupCounts(thread) }),
		...(branch && { branch })
	};
	numbered.set(key, { at, stamp, pull });
	return pull;
}

/**
 * A repository's pull request by its number, for one that no worktree is known to be on
 * (FDR-029). A finished one is read again only when the repository's listing, shared by all
 * who ask, has another stamp for it. Asking also keeps the repository polled, so that
 * `onPullsChanged` tells of changes. Reads that arrive together share a request where the
 * forge can answer for several. Rejects if the forge could not be asked.
 */
export async function numberedPull(
	remote: string,
	number: string,
	now = Date.now()
): Promise<NumberedPull> {
	const found = (await forges()).parseUrl(remote);
	if (!found) return { pull: null, refreshAfterMs: POLLED_MS };
	const { provider, repo } = found;
	inUse.set(remote, now);

	async function read(): Promise<NumberedPull['pull']> {
		const listing = provider.can('threads.list')
			? await listingOf(provider, repo, false, now)
			: null;
		const listed = listing?.pulls.find((pull) => pull.number === number);
		const known = numbered.get(numberedKey(repo, number));
		if (known && !isDue(known, listed, false, now)) return known.pull;
		// Without credentials there are few requests: the listing says enough of a finished one.
		const enough = provider.authKind === 'anonymous' && listed && listed.state !== 'open';
		const thread = (enough && listed.thread) || (await readThread(provider, pullRef(repo, number)));
		if (thread.ref.kind !== 'pull_request') return null;
		return noteNumbered(repo, thread, listed?.stamp, now);
	}

	const pull = await limits.read(new URL(provider.baseUrl).host, () =>
		read().catch((error) => {
			if (concernsOne(error)) return null;
			throw error;
		})
	);
	return { pull, refreshAfterMs: nextLook(provider, pull) };
}
