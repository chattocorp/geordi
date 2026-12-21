import { setTimeout as delay } from 'node:timers/promises';
import {
	ForgeApiError,
	RateLimitedError,
	threadKey,
	type ForgeProvider,
	type ResolvedThreadRef,
	type Thread
} from 'forges';
import { graphqlOf } from './checks.ts';
import type { PullRequest } from '@geordi/protocol';

/**
 * Calls that arrive together (within 20ms) share one call of `run`
 * per provider, which answers for each of their items in order. Calls with the same key
 * share an item.
 */
function batched<T, R>(run: (provider: ForgeProvider, items: T[]) => Promise<R[]>) {
	type Batch = { items: Map<string, T>; results: Promise<Map<string, R>> };
	const queues = new WeakMap<ForgeProvider, Batch>();
	return async (provider: ForgeProvider, key: string, item: T): Promise<R> => {
		let batch = queues.get(provider);
		if (!batch) {
			const items = new Map<string, T>();
			const results = delay(20).then(async () => {
				queues.delete(provider);
				const results = await run(provider, [...items.values()]);
				return new Map([...items.keys()].map((key, i) => [key, results[i]]));
			});
			batch = { items, results };
			queues.set(provider, batch);
		}
		batch.items.set(key, item);
		return (await batch.results).get(key)!;
	};
}

const getMany = batched((provider, refs: ResolvedThreadRef[]) => provider.threads.getMany(refs));

export async function readPull(
	provider: ForgeProvider,
	ref: ResolvedThreadRef
): Promise<Thread | null> {
	const result = await getMany(provider, threadKey(ref), ref);
	if (result.ok) return result.thread;
	if (result.warning.code === 'thread_unreadable') return null;
	throw new Error(result.warning.message);
}

/** A pull request for a branch, as GitHub names it: from any repository, a fork's too. */
export type BranchPull = {
	number: number;
	state: 'OPEN' | 'CLOSED' | 'MERGED';
	headRepositoryOwner: { login: string } | null;
	headRepository: { name: string } | null;
};
type Branch = { owner: string; name: string; branch: string };

/** One request for the pull requests of several branches, the most recently updated first. */
async function queryBranches(provider: ForgeProvider, branches: Branch[]) {
	const params = branches.map((_, i) => `$o${i}: String!, $n${i}: String!, $b${i}: String!`);
	const fields = branches.map(
		(_, i) => `r${i}: repository(owner: $o${i}, name: $n${i}) {
			pullRequests(headRefName: $b${i}, first: 5, orderBy: { field: UPDATED_AT, direction: DESC }) {
				nodes { number state headRepositoryOwner { login } headRepository { name } }
			}
		}`
	);
	const variables = Object.fromEntries(
		branches.flatMap(({ owner, name, branch }, i) => [
			[`o${i}`, owner],
			[`n${i}`, name],
			[`b${i}`, branch]
		])
	);
	type Data = Record<string, { pullRequests: { nodes: BranchPull[] } } | null>;
	const data = await graphqlOf(provider)!<Data>(
		`query BranchPulls(${params.join(', ')}) { ${fields.join('\n')} }`,
		variables
	);
	return branches.map((_, i) => data[`r${i}`]?.pullRequests.nodes ?? []);
}

/**
 * Whether a request failed for one of the things it asked for (a repository that is gone,
 * or not ours to read), rather than for the forge or the way there.
 */
export const concernsOne = (error: unknown) =>
	error instanceof ForgeApiError &&
	!(error instanceof RateLimitedError) &&
	error.status !== 401 &&
	error.status < 500;

/**
 * Asks for all items at once. One that cannot be read fails the whole request: then each is
 * asked for alone. Not when the forge refuses us or is not there, which asking more would
 * not help.
 */
async function allOrEach<T, R>(
	items: T[],
	ask: (items: T[]) => Promise<R[]>
): Promise<(R | Error)[]> {
	try {
		return await ask(items);
	} catch (error) {
		if (items.length === 1 || !concernsOne(error)) return items.map(() => error as Error);
		return Promise.all(
			items.map((item) =>
				ask([item]).then(
					([answer]) => answer,
					(error: Error) => error
				)
			)
		);
	}
}

const findMany = batched((provider, branches: Branch[]) =>
	allOrEach(branches, (some) => queryBranches(provider, some))
);

/**
 * A branch's pull requests on GitHub, the most recently updated first: one GraphQL request
 * for every branch asked about at once. The GraphQL API has a budget of its own, much
 * larger than search's (30 a minute).
 */
export async function findBranchPulls(
	provider: ForgeProvider,
	branch: Branch
): Promise<BranchPull[]> {
	const result = await findMany(provider, JSON.stringify(branch), branch);
	if (result instanceof Error) throw result;
	return result;
}

/** A pull request as the listing of recent ones names it: enough to see whether it changed. */
export type RecentPull = BranchPull & {
	updatedAt: string;
	headRefName: string;
	headRefOid: string;
	statusCheckRollup: { state: string } | null;
};
export type RecentPulls = { pageInfo: { hasNextPage: boolean }; nodes: RecentPull[] };
type RepoName = { owner: string; name: string };

/** One request for the most recently updated pull requests of several repositories. */
async function queryRecent(provider: ForgeProvider, repos: RepoName[], first: number) {
	const params = repos.map((_, i) => `, $o${i}: String!, $n${i}: String!`).join('');
	const fields = repos.map(
		(_, i) => `r${i}: repository(owner: $o${i}, name: $n${i}) { ...Recent }`
	);
	const variables = Object.fromEntries(
		repos.flatMap(({ owner, name }, i) => [
			[`o${i}`, owner],
			[`n${i}`, name]
		])
	);
	const data = await graphqlOf(provider)!<Record<string, { pullRequests: RecentPulls } | null>>(
		`query RecentPulls($first: Int!${params}) { ${fields.join('\n')} }
		fragment Recent on Repository {
			pullRequests(first: $first, orderBy: { field: UPDATED_AT, direction: DESC }) {
				pageInfo { hasNextPage }
				nodes {
					number state updatedAt headRefName headRefOid
					headRepositoryOwner { login } headRepository { name }
					statusCheckRollup { state }
				}
			}
		}`,
		{ first, ...variables }
	);
	return repos.map(
		(_, i) => data[`r${i}`]?.pullRequests ?? { pageInfo: { hasNextPage: false }, nodes: [] }
	);
}

/**
 * How many of a repository's most recently updated pull requests are listed: more than change
 * between two listings, and few enough for one request to cover many repositories. Those of
 * older ones are found by branch.
 */
const RECENT = 20;

const listMany = batched((provider, repos: RepoName[]) =>
	allOrEach(repos, (some) => queryRecent(provider, some, RECENT))
);

/**
 * A repository's most recently updated pull requests on GitHub: one GraphQL request for all
 * repositories asked about at once.
 */
export async function listRecentPulls(
	provider: ForgeProvider,
	{ owner, name }: RepoName
): Promise<RecentPulls> {
	const result = await listMany(provider, JSON.stringify([owner, name]), { owner, name });
	if (result instanceof Error) throw result;
	return result;
}

type Count = { state: string; count: number };
type Rollup = {
	totalCount: number;
	checkRunCountsByState: Count[];
	statusContextCountsByState: Count[];
};

/** GitHub includes grouped check counts in the batch response, alongside the combined state. */
export function rollupCounts(thread: Thread): NonNullable<PullRequest['checks']>['counts'] {
	const raw = thread.raw as {
		commits?: { nodes?: { commit: { statusCheckRollup?: { contexts: Rollup } | null } }[] };
	} | null;
	const contexts = raw?.commits?.nodes?.[0]?.commit.statusCheckRollup?.contexts;
	if (!contexts || thread.checks?.failed == null) return;
	const states = [...contexts.checkRunCountsByState, ...contexts.statusContextCountsByState];
	const counts = { passed: 0, pending: 0, failed: thread.checks.failed, skipped: 0 };
	for (const { state, count } of states) {
		if (state === 'SUCCESS') counts.passed += count;
		if (['EXPECTED', 'PENDING', 'QUEUED', 'IN_PROGRESS', 'WAITING', 'REQUESTED'].includes(state))
			counts.pending += count;
	}
	counts.skipped = contexts.totalCount - counts.passed - counts.pending - counts.failed;
	return counts;
}
