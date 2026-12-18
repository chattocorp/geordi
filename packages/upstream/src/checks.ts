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

/**
 * GitHub's check runs include jobs outside the PR rollup, such as a manual
 * release. Match the same commit by node ID: even one workflow can repeat a
 * job name. On a partial read keep the PR summary alone until the next refresh.
 */
export async function groupPullChecks(provider: ForgeProvider, pull: Thread, checks: Check[]) {
	const graphql = graphqlOf(provider);
	const sha = pull.branches?.head.sha;
	if (!graphql || !sha || !checks.length) return { items: checks };
	const { owner, name } = pull.ref.repo;
	const ids = new Set<string>();
	let after: string | null = null;
	do {
		const data: RollupResponse = await graphql<RollupResponse>(query, { owner, name, sha, after });
		const commit = data.repository?.object;
		if (!commit) return { items: [] };
		if (commit.statusCheckRollup === null && !after) break;
		const page: Contexts | undefined = commit.statusCheckRollup?.contexts;
		if (!page) return { items: [] };
		if (page.totalCount !== pull.checks?.total || page.totalCount > checks.length)
			return { items: [] };
		const previous = ids.size;
		for (const { id } of page.nodes) ids.add(id);
		if (ids.size !== previous + page.nodes.length) return { items: [] };
		if (!page.pageInfo.hasNextPage) break;
		if (!page.pageInfo.endCursor || ids.size === previous || ids.size >= page.totalCount)
			return { items: [] };
		after = page.pageInfo.endCursor;
	} while (after);
	if (ids.size !== (pull.checks?.total ?? 0)) return { items: [] };

	const items: Check[] = [];
	const otherChecks: PullCheck[] = [];
	const seen = new Set<string>();
	for (const check of checks) {
		const id = (check.raw as { node_id?: string } | null)?.node_id;
		if (!id || seen.has(id)) return { items: [] };
		seen.add(id);
		if (ids.has(id)) items.push(check);
		else otherChecks.push(toPullCheck(check));
	}
	if (items.length !== ids.size) return { items: [] };
	return { items, otherChecks: otherChecks.length ? otherChecks : undefined };
}
