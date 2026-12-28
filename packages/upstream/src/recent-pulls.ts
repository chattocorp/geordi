import type { ForgeProvider, Thread } from 'forges';
import { graphqlOf } from './checks.ts';
import { concernsOne, listRecentPulls, type RecentPull } from './pull-batch.ts';

export type Repo = Parameters<ForgeProvider['threads']['list']>[0];

/** A pull request as a repository's listing has it. */
export type ListedPull = {
	number: string;
	state: Thread['state'];
	/**
	 * The branch it is from, if that is the repository's own: a fork may have one of the same
	 * name. `undefined` where the forge's listing does not say.
	 */
	branch: string | null | undefined;
	/** Another one whenever the pull request changed, or its checks as a whole. */
	stamp: string;
	/** The pull request itself, where the forge lists it. */
	thread?: Thread;
};

/** A repository's most recently updated pull requests, as last listed. */
export type Listing = {
	at: number;
	/** The forge's validator for the listing, where it has one. */
	etag?: string;
	pulls: ListedPull[];
	/** The listing holds all of the repository's pull requests, with their branches: one not in it does not exist. */
	complete: boolean;
};

/** How many are listed where the forge has no GraphQL API to ask for just what is needed. */
const SIZE = 30;
/** How long a listing is reused where the forge cannot say that it is unchanged for free. */
const UNCONDITIONAL_MS = 60_000;
/** How long a repository that cannot be read is left alone: it would fail the others' request. */
const UNREADABLE_MS = 5 * 60_000;

const same = (a: string | undefined, b: string) => a?.toLowerCase() === b.toLowerCase();

/** The branch a pull request is from, if it is one of this very repository. `undefined`: not said. */
export function ownBranch(thread: Thread, repo: Repo): string | null | undefined {
	const head = thread.branches?.head;
	if (!head) return undefined;
	const ours = !head.repo || (same(head.repo.owner, repo.owner) && same(head.repo.name, repo.name));
	return ours ? head.ref : null;
}

const fromGitHub = (pull: RecentPull, repo: Repo): ListedPull => ({
	number: String(pull.number),
	state: pull.state.toLowerCase() as ListedPull['state'],
	branch:
		same(pull.headRepositoryOwner?.login, repo.owner) && same(pull.headRepository?.name, repo.name)
			? pull.headRefName
			: null,
	stamp: [pull.state, pull.updatedAt, pull.headRefOid, pull.statusCheckRollup?.state].join(' ')
});

const fromThread = (thread: Thread, repo: Repo): ListedPull => ({
	number: thread.ref.number,
	state: thread.state,
	branch: ownBranch(thread, repo),
	stamp: [thread.state, thread.updatedAt?.getTime(), thread.branches?.head.sha].join(' '),
	thread
});

/** Of the pull requests for a branch, the open one if there is one, otherwise the most recent. */
export function pickFor(pulls: ListedPull[], branch: string): ListedPull | undefined {
	const ours = pulls.filter((pull) => pull.branch === branch);
	return ours.find((pull) => pull.state === 'open') ?? ours[0];
}

/** The branches whose pull requests are not what they were. One that merely dropped out is. */
function changedBranches(before: Listing, after: Listing): string[] {
	const stamps = ({ pulls }: Listing) => {
		const byBranch = new Map<string, string>();
		for (const { branch, number, stamp } of pulls)
			if (branch) byBranch.set(branch, `${byBranch.get(branch) ?? ''}${number} ${stamp}\n`);
		return byBranch;
	};
	const known = stamps(before);
	return [...stamps(after)].flatMap(([branch, stamp]) =>
		known.get(branch) === stamp ? [] : [branch]
	);
}

/**
 * Lists a repository's pull requests, the most recently updated first, for all of its
 * worktrees at once. Anything that happens to a pull request (a push, a review, a comment,
 * a merge) makes it the most recently updated, so this says which of them changed.
 *
 * On GitHub, signed in, one small GraphQL request answers for every repository asked about
 * at once, and says how the checks stand too. Elsewhere each repository is listed with the
 * listing's validator, where the forge has them: `304 Not Modified` costs nothing.
 *
 * `onChange` is told of branches whose pull requests changed since the listing before.
 */
export function createRecentPulls(
	onChange: (provider: ForgeProvider, repo: Repo, branches: string[]) => void = () => {}
) {
	const listings = new Map<string, Listing>();
	const reading = new Map<string, Promise<Listing>>();
	const unreadable = new Map<string, { until: number; error: unknown }>();

	async function list(
		provider: ForgeProvider,
		repo: Repo,
		known: Listing | undefined,
		now: number
	): Promise<Listing> {
		if (graphqlOf(provider)) {
			const { nodes, pageInfo } = await listRecentPulls(provider, repo);
			const pulls = nodes.map((pull) => fromGitHub(pull, repo));
			return { at: now, pulls, complete: !pageInfo.hasNextPage };
		}
		const page = await provider.threads
			.list(repo, {
				kind: 'pull_request',
				state: 'all',
				sort: 'updated',
				direction: 'desc',
				perPage: SIZE,
				...(known?.etag && { cursor: { etag: known.etag } })
			})
			.page();
		if (page.notModified && known) return { ...known, at: now };
		const pulls = page.items.map((thread) => fromThread(thread, repo));
		const complete = !page.cursor && pulls.every((pull) => pull.branch !== undefined);
		return { at: now, etag: page.etag, pulls, complete };
	}

	/** The listing, at most `maxAge` old (longer where asking again is not cheap). */
	return function recentPulls(
		provider: ForgeProvider,
		repo: Repo,
		maxAge: number,
		now = Date.now()
	): Promise<Listing> {
		const key = JSON.stringify([repo.forge, repo.instance, repo.owner, repo.name]).toLowerCase();
		const known = listings.get(key);
		const cheap = known?.etag || graphqlOf(provider);
		if (maxAge > 0) {
			if (known && now - known.at < (cheap ? maxAge : Math.max(maxAge, UNCONDITIONAL_MS)))
				return Promise.resolve(known);
			const failed = unreadable.get(key);
			if (failed && now < failed.until) return Promise.reject(failed.error);
		}
		let read = reading.get(key);
		// An explicit refresh must observe changes made after an in-flight read began.
		if (!read || maxAge === 0) {
			const started = list(provider, repo, known, now)
				.then(
					(listing) => {
						if (reading.get(key) !== started) return listing;
						unreadable.delete(key);
						const before = listings.get(key);
						listings.set(key, listing);
						const changed = before ? changedBranches(before, listing) : [];
						if (changed.length) onChange(provider, repo, changed);
						return listing;
					},
					(error) => {
						if (concernsOne(error)) unreadable.set(key, { until: now + UNREADABLE_MS, error });
						throw error;
					}
				)
				.finally(() => {
					if (reading.get(key) === started) reading.delete(key);
				});
			read = started;
			reading.set(key, read);
		}
		return read;
	};
}
