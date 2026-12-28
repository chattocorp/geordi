import type { ForgeProvider, ResolvedThreadRef, Thread } from 'forges';
import { graphqlOf } from './checks.ts';
import { findBranchPulls, readPull } from './pull-batch.ts';
import { ownBranch, type Repo } from './recent-pulls.ts';

/** How many of a repository's most recently updated pull requests are gone through for the branch. */
const SEARCH_LIMIT = 100;

/** Whether a pull request is for `branch` of this very repository (a fork may have a branch of the same name). */
export const isFor = (thread: Thread, repo: Repo, branch: string) =>
	ownBranch(thread, repo) === branch;

/** Where a repository's pull request `number` is. */
export function pullRef(repo: Repo, number: string): ResolvedThreadRef {
	return { forge: repo.forge, instance: repo.instance, repo, kind: 'pull_request', number };
}

/** Whether the forge answers for many issues and pull requests with one request. */
export const readsTogether = (provider: ForgeProvider) =>
	provider.forge === 'github' &&
	provider.authKind !== 'anonymous' &&
	provider.can('threads.getMany');

/** A pull request in full, with its checks and reviews: batched with others where the forge can. */
export async function readThread(provider: ForgeProvider, ref: Thread['ref']) {
	return (
		(readsTogether(provider) ? await readPull(provider, ref) : null) ?? provider.threads.get(ref)
	);
}

/** A branch's pull request on GitHub: the open one, otherwise the most recent. */
export async function findBranchPull(
	provider: ForgeProvider,
	{ owner, name }: Repo,
	branch: string
) {
	const same = (a: string | undefined, b: string) => a?.toLowerCase() === b.toLowerCase();
	const ours = (await findBranchPulls(provider, { owner, name, branch })).filter(
		(pull) => same(pull.headRepositoryOwner?.login, owner) && same(pull.headRepository?.name, name)
	);
	return ours.find((pull) => pull.state === 'OPEN') ?? ours[0];
}

/**
 * The pull request for a branch, with its checks and reviews: the open one if there is one,
 * otherwise the most recently updated.
 *
 * `forges` has no way to ask for a branch's pull request. Signed in to GitHub, we ask its
 * GraphQL API (one request for every branch asked about at once); elsewhere we search where
 * the forge's search understands `head:<branch>` (GitHub without credentials), and otherwise
 * go through the repository's recent pull requests. Throws where those do not say which
 * branches they are from: that is not the same as there being none.
 */
export async function findPull(
	provider: ForgeProvider,
	repo: Repo,
	branch: string
): Promise<Thread | null> {
	const get = (ref: Thread['ref']) => readThread(provider, ref);
	const order = { sort: 'updated', direction: 'desc' } as const;

	if (graphqlOf(provider)) {
		const found = await findBranchPull(provider, repo, branch);
		const thread = found && (await get(pullRef(repo, String(found.number))));
		return thread && isFor(thread, repo, branch) ? thread : null;
	}

	if (provider.can('search.threads')) {
		const query = { repo, kind: 'pull_request', queryRaw: `head:${branch}`, perPage: 5 } as const;
		const found = await provider.search.threads({ ...query, ...order }).page();
		const understood = !found.warnings?.some((warning) => warning.code === 'filter_unsupported');
		if (understood) {
			// Search results are summaries, and `head:` may match more than the exact branch.
			// An open pull request counts for more than one that was closed, however recently
			// someone commented on that.
			const open = (thread: Thread) => (thread.state === 'open' ? 0 : 1);
			for (const candidate of found.items.toSorted((a, b) => open(a) - open(b))) {
				const thread = await get(candidate.ref);
				if (isFor(thread, repo, branch)) return thread;
			}
			return null;
		}
	}

	let searched = 0;
	let closed: Thread | undefined;
	let unsaid = false;
	const recent = provider.threads.list(repo, { kind: 'pull_request', state: 'all', ...order });
	for await (const thread of recent) {
		if (isFor(thread, repo, branch)) {
			// the list is a summary; checks and reviews come with the full pull request
			if (thread.state === 'open') return get(thread.ref);
			closed ??= thread;
		}
		unsaid ||= !thread.branches;
		if (++searched >= SEARCH_LIMIT) break;
	}
	if (closed) return get(closed.ref);
	if (unsaid)
		throw new Error(`${provider.forge} does not say which branches its pull requests are from`);
	return null;
}
