import type { Check, ForgeProvider, GitHubProvider, Thread } from 'forges';
import type { PullCheck } from '@geordi/protocol';

/** GitHub's GraphQL API, where we may use it: signed in. */
export function graphqlOf(provider: ForgeProvider): GitHubProvider['graphql'] | null {
	return provider.forge === 'github' &&
		provider.authKind !== 'anonymous' &&
		'graphql' in provider &&
		typeof provider.graphql === 'function'
		? (provider as GitHubProvider).graphql
		: null;
}

export function toPullCheck(check: Check): PullCheck {
	return {
		id: check.ref.type + '/' + check.ref.id,
		name: check.name,
		state: check.state,
		status: (check.conclusionRaw || check.stateRaw).toLowerCase(),
		startedAt: check.startedAt?.getTime(),
		completedAt: check.completedAt?.getTime(),
		url: check.url
	};
}

/**
 * The checks that a pull request's summary was made of, where it was read with them: our
 * patch of `forges` keeps them for Forgejo and Gitea (none if it could not read them all).
 * Asked for again, they could have changed, and say something else than the summary does.
 */
export const checksReadWith = (pull: Thread): Check[] | undefined =>
	(pull.checks as { items?: Check[] } | undefined)?.items;

type Contexts = {
	totalCount: number;
	nodes: { id: string }[];
	pageInfo: { hasNextPage: boolean; endCursor: string | null };
};

type RollupResponse = {
	repository: {
		object: { statusCheckRollup: { contexts: Contexts } | null } | null;
	} | null;
};

const query = `query PullCheckIds($owner: String!, $name: String!, $sha: GitObjectID!, $after: String) {
	repository(owner: $owner, name: $name) {
		object(oid: $sha) {
			... on Commit {
				statusCheckRollup {
					contexts(first: 100, after: $after) {
						totalCount
						nodes { ... on CheckRun { id } ... on StatusContext { id } }
						pageInfo { hasNextPage endCursor }
					}
				}
			}
		}
	}
}`;

/** Only a complete rollup for this revision can identify the PR's checks. */
async function rollupIds(
	graphql: GitHubProvider['graphql'],
	pull: Thread,
	sha: string,
	available: number
) {
	const { owner, name } = pull.ref.repo;
	const ids = new Set<string>();
	let after: string | null = null;
	do {
		const data: RollupResponse = await graphql<RollupResponse>(query, { owner, name, sha, after });
		const commit = data.repository?.object;
		if (!commit) return null;
		if (commit.statusCheckRollup === null && !after) break;
		const page: Contexts | undefined = commit.statusCheckRollup?.contexts;
		if (!page) return null;
		if (page.totalCount !== pull.checks?.total || page.totalCount > available) return null;
		const previous = ids.size;
		for (const { id } of page.nodes) {
			if (!id) return null;
			ids.add(id);
		}
		if (ids.size !== previous + page.nodes.length) return null;
		if (!page.pageInfo.hasNextPage) break;
		if (!page.pageInfo.endCursor || ids.size === previous || ids.size >= page.totalCount)
			return null;
		after = page.pageInfo.endCursor;
	} while (after);
	if (ids.size !== (pull.checks?.total ?? 0)) return null;
	return ids;
}

type CheckGroups = {
	items: Check[];
	otherChecks?: PullCheck[];
	commitChecks?: PullCheck[];
};

/**
 * GitHub includes jobs outside the PR rollup, such as a manual release.
 * If the reads disagree, show all runs on the commit without counting
 * them towards the PR or claiming any of them are outside the rollup.
 */
export async function groupPullChecks(
	provider: ForgeProvider,
	pull: Thread,
	checks: Check[]
): Promise<CheckGroups> {
	const graphql = graphqlOf(provider);
	const sha = pull.branches?.head.sha;
	if (!graphql || !sha || !checks.length) return { items: checks };
	const fallback = (): CheckGroups => ({ items: [], commitChecks: checks.map(toPullCheck) });
	const ids = await rollupIds(graphql, pull, sha, checks.length).catch(() => null);
	if (!ids) return fallback();

	const items: Check[] = [];
	const otherChecks: PullCheck[] = [];
	const seen = new Set<string>();
	for (const check of checks) {
		const id = (check.raw as { node_id?: string } | null)?.node_id;
		if (!id || seen.has(id)) return fallback();
		seen.add(id);
		if (ids.has(id)) items.push(check);
		else otherChecks.push(toPullCheck(check));
	}
	if (items.length !== ids.size) return fallback();
	return { items, otherChecks: otherChecks.length ? otherChecks : undefined };
}
