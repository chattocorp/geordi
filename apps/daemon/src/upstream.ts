import { reviewRelease } from './release-review.ts';
import { originOf, quietGit } from './git.ts';
import type { KnownPull, UpstreamBranch } from '@geordi/protocol';
import {
	MergeMethodRequiredError,
	type ForgeProvider,
	type MergeMethod,
	type Thread
} from 'forges';
import {
	findPull,
	forges,
	graphqlOf,
	hostOf,
	isFor,
	pullRef,
	readThread,
	summarise,
	type GitHubPull,
	type Repo
} from '@geordi/upstream';
import { upstreamBranchOf, branchOf, gitIn, headOf, type Worktree } from './worktree.ts';

/**
 * Talks to the forge a repository is hosted on (ADR-006), through the `forges` library so
 * that GitHub is just the first of many. How branches stand there is the forge's to ask
 * (ADR-018, `@geordi/upstream`): what is here is the local side of that, and acting on a
 * pull request, which is still to move.
 */

/**
 * The host of the repository's `origin` remote, if it is one we have no provider for:
 * then there is no pull request to be had until one is configured (`FORGES_*`).
 */
export async function unknownForge(repoPath: string): Promise<string | null> {
	const remote = await quietGit(repoPath, 'remote', 'get-url', 'origin');
	const host = remote && hostOf(remote);
	if (!host) return null;
	return (await forges()).parseUrl(remote) ? null : host;
}

/**
 * Where a worktree's branch lives upstream. `null` if the repository has no `origin` remote
 * on a forge we know, or the worktree is on no branch.
 */
async function locate(worktree: Worktree, repoPath: string) {
	const remote = await quietGit(repoPath, 'remote', 'get-url', 'origin');
	if (!remote) return null;

	const all = await forges();
	const parsed = all.parseUrl(remote);
	if (!parsed) return null;

	const head = headOf(worktree);
	// a detached HEAD has no branch to have a pull request
	if (!head.startsWith('refs/heads/')) return null;
	// what the branch is called upstream, which is where its pull request is
	const branch = await upstreamBranchOf(repoPath, head.slice('refs/heads/'.length));
	return { remote, ...parsed, branch, head };
}

// A branch change needs a direct answer, even when the sidebar can use a cached one.
export async function pullForContinue(worktree: Worktree, repoPath: string, expected?: string) {
	const source = await locate(worktree, repoPath);
	const pull = source && (await findPull(source.provider, source.repo, source.branch));
	if (!source || !pull || (pull.state !== 'merged' && pull.state !== 'closed'))
		throw new Error('Continue requires a merged or closed pull request on the current branch');
	if (expected && pull.ref.number !== expected)
		throw new Error('The pull request on this branch changed. Check Work again.');
	if (headOf(worktree) !== source.head) throw new Error('The branch changed during Continue');
	return summarise(pull);
}

/**
 * The pull request of the branch each worktree is on, as the forge last told us
 * (`worktree.pull`): its target is what the worktree's work is compared with.
 */
const known = new Map<string, { branch: string; pull: KnownPull | null }>();

/** Notes what the forge knows. Returns whether that changes what the work is compared with. */
export function rememberPull(id: string, branch: string, pull: KnownPull | null): boolean {
	const before = known.get(id)?.pull?.base;
	known.set(id, { branch, pull });
	return before !== pull?.base;
}

/** The pull request of the branch a worktree is on, as last known; `undefined` if nobody has said. */
export function knownPull(id: string, branch: string | null): KnownPull | null | undefined {
	const last = known.get(id);
	return last?.branch === branch ? last?.pull : undefined;
}

/**
 * Where the branch a worktree is on belongs upstream, for the forge to ask about it
 * (ADR-018). `null` if there is no `origin`, or it is on no branch.
 */
export async function upstreamBranch(
	worktree: Worktree,
	repoPath: string
): Promise<UpstreamBranch | null> {
	const { url, problem } = await originOf(repoPath);
	if (problem) throw new Error(problem);
	const local = branchOf(worktree);
	// a detached HEAD has no branch to have a pull request
	if (!url || !local) return null;
	const branch = await upstreamBranchOf(repoPath, local);
	const [sha, remote, start] = await Promise.all([
		quietGit(repoPath, 'rev-parse', '--verify', '--quiet', `refs/remotes/origin/${branch}`),
		quietGit(repoPath, 'config', '--get', `branch.${local}.remote`),
		quietGit(repoPath, 'symbolic-ref', '--short', 'refs/remotes/origin/HEAD')
	]);
	return {
		remote: url,
		local,
		branch,
		sha,
		tracked: !!remote,
		defaultBranch: start?.replace(/^origin\//, '') ?? null
	};
}

async function selectedPull(provider: ForgeProvider, repo: Repo, branch: string, number: string) {
	const pull = await readThread(provider, pullRef(repo, number));
	if (pull?.state !== 'open' || !isFor(pull, repo, branch))
		throw new Error(`Pull request #${number} is no longer open for ${branch}`);
	return pull;
}

/** What merging a pull request needs to know of it. `method`: how, where that is known. */
type MergeTarget = {
	head?: string;
	base?: { ref: string; sha?: string };
	method?: MergeMethod;
};

/**
 * What merging the pull request needs to know, as of now: only that, because the merge
 * waits for it. On GitHub one small GraphQL request, which also says how the repository
 * may be merged (otherwise `forges` asks for that before merging); elsewhere the pull
 * request in full.
 */
async function mergeTarget(
	provider: ForgeProvider,
	repo: Repo,
	branch: string,
	number: string
): Promise<MergeTarget> {
	const graphql = graphqlOf(provider);
	if (!graphql) {
		const { branches } = await selectedPull(provider, repo, branch, number);
		return { head: branches?.head.sha, base: branches?.base };
	}
	type Data = {
		repository:
			| (NonNullable<GitHubPull['repository']> & {
					pullRequest: {
						state: 'OPEN' | 'CLOSED' | 'MERGED';
						headRefName: string;
						headRefOid: string;
						baseRefName: string;
						baseRefOid: string;
						headRepository: { name: string; owner: { login: string } } | null;
					} | null;
			  })
			| null;
	};
	const { repository } = await graphql<Data>(
		`
			query MergeTarget($owner: String!, $name: String!, $number: Int!) {
				repository(owner: $owner, name: $name) {
					squashMergeAllowed
					mergeCommitAllowed
					rebaseMergeAllowed
					pullRequest(number: $number) {
						state
						headRefName
						headRefOid
						baseRefName
						baseRefOid
						headRepository {
							name
							owner {
								login
							}
						}
					}
				}
			}
		`,
		{ owner: repo.owner, name: repo.name, number: Number(number) }
	);
	const pull = repository?.pullRequest;
	const fork =
		pull?.headRepository &&
		(pull.headRepository.owner.login !== repo.owner || pull.headRepository.name !== repo.name);
	if (pull?.state !== 'OPEN' || pull.headRefName !== branch || fork)
		throw new Error(`Pull request #${number} is no longer open for ${branch}`);
	return {
		head: pull.headRefOid,
		base: { ref: pull.baseRefName, sha: pull.baseRefOid },
		method: preferredMethod(repository ?? undefined)
	};
}

/** Set GitHub's native auto-merge on the pull request selected in the workspace. */
export async function setAutoMerge(
	worktree: Worktree,
	{
		repoPath,
		pullNumber,
		enabled,
		confirmation
	}: {
		repoPath: string;
		pullNumber: string;
		enabled: boolean;
		confirmation?: string;
	},
	approved: (command: string) => boolean
) {
	const found = await locate(worktree, repoPath);
	if (!found) throw new Error('This workspace has no upstream branch');
	const { provider, repo, branch, head } = found;
	const graphql = graphqlOf(provider);
	if (!graphql) throw new Error('This forge does not support auto-merge');
	const pull = await selectedPull(provider, repo, branch, pullNumber);
	const id = pull.ref.externalId;
	if (!id) throw new Error('The forge did not return a pull request ID');
	const raw = pull.raw as GitHubPull;
	if (!!raw.autoMergeRequest !== enabled) {
		if (enabled) {
			const sha = (await gitIn(worktree, 'rev-parse', '--verify', head)).trim();
			if (pull.branches?.head.sha !== sha)
				throw new Error('Push the workspace commit before enabling auto-merge');
			if (pull.isDraft || !raw.viewerCanEnableAutoMerge)
				throw new Error('Auto-merge is unavailable for this pull request');
			const review = await reviewRelease(
				worktree,
				{
					number: pullNumber,
					head: sha,
					branch: pull.branches.base.ref,
					base: pull.branches.base.sha
				},
				approved,
				true,
				confirmation
			);
			if (review) return review;
			const method = preferredMethod(raw.repository)?.toUpperCase();
			if (!method) throw new Error('The repository has no available merge method');
			await graphql(
				`
					mutation EnableAutoMerge($input: EnablePullRequestAutoMergeInput!) {
						enablePullRequestAutoMerge(input: $input) {
							pullRequest {
								id
							}
						}
					}
				`,
				{ input: { pullRequestId: id, expectedHeadOid: sha, mergeMethod: method } }
			);
		} else {
			await graphql(
				`
					mutation DisableAutoMerge($id: ID!) {
						disablePullRequestAutoMerge(input: { pullRequestId: $id }) {
							pullRequest {
								id
							}
						}
					}
				`,
				{ id }
			);
		}
	}
	return null;
}

/** Mark the open pull request the person saw ready, if it still belongs to this branch. */
export async function markReady(
	worktree: Worktree,
	{ repoPath, pullNumber }: { repoPath: string; pullNumber: string }
) {
	const found = await locate(worktree, repoPath);
	if (!found) throw new Error('This workspace has no branch on a forge Geordi knows');
	const { provider, repo, branch } = found;
	const pull = await provider.threads.get(pullRef(repo, pullNumber));
	await markDraftReady(provider, repo, branch, pull);
	return null;
}

export async function markDraftReady(
	provider: ForgeProvider,
	repo: Repo,
	branch: string,
	pull: Thread
) {
	// forges has no common draft update. Its GitHub provider exposes authenticated GraphQL.
	const graphql = graphqlOf(provider);
	if (!graphql)
		throw new Error(`Geordi cannot mark pull requests ready for review on ${provider.forge}`);
	if (pull.state !== 'open' || !isFor(pull, repo, branch))
		throw new Error(`Pull request #${pull.ref.number} is no longer open for ${branch}`);
	if (pull.isDraft) {
		const id = pull.ref.externalId;
		if (!id) throw new Error('The forge did not return a pull request ID');
		await graphql(
			`
				mutation MarkReady($id: ID!) {
					markPullRequestReadyForReview(input: { pullRequestId: $id }) {
						pullRequest {
							id
						}
					}
				}
			`,
			{ id }
		);
	}
}

/** How Geordi merges where a repository allows several ways: one commit per piece of work. */
const PREFERRED: MergeMethod[] = ['squash', 'merge', 'rebase'];

/** The first of `PREFERRED` that a GitHub repository allows. */
function preferredMethod(allowed: GitHubPull['repository']): MergeMethod | undefined {
	if (!allowed) return undefined;
	const allows: Partial<Record<MergeMethod, boolean>> = {
		squash: allowed.squashMergeAllowed,
		merge: allowed.mergeCommitAllowed,
		rebase: allowed.rebaseMergeAllowed
	};
	return PREFERRED.find((method) => allows[method]);
}

/**
 * Merges a pull request, provided it is still at `sha`: with `method` where that is known,
 * otherwise with the repository's one way of merging, or the first of `PREFERRED` that it
 * allows.
 */
export async function merge(
	threads: Pick<ForgeProvider['threads'], 'merge'>,
	ref: Thread['ref'],
	sha: string,
	method?: MergeMethod
) {
	try {
		return await threads.merge(ref, { sha, method });
	} catch (error) {
		if (!(error instanceof MergeMethodRequiredError)) throw error;
		const allowed = PREFERRED.find((m) => error.allowed.includes(m)) ?? error.allowed[0];
		if (!allowed) throw error;
		return threads.merge(ref, { sha, method: allowed });
	}
}

/**
 * Merges the pull request for the workspace's branch. Only what the workspace has: the
 * pull request must be open and at the commit checked out here, so that nothing unpushed
 * is left behind and nothing unseen is merged.
 */
export async function mergePull(
	worktree: Worktree,
	{
		repoPath,
		pullNumber,
		confirmation
	}: { repoPath: string; pullNumber: string; confirmation?: string },
	approved: (command: string) => boolean
) {
	const found = await locate(worktree, repoPath);
	if (!found) throw new Error('This workspace has no branch on a forge Geordi knows');
	const { provider, repo, branch, head } = found;
	if (!provider.can('threads.merge'))
		throw new Error(`Geordi cannot merge pull requests on ${provider.forge}`);

	const [target, commit] = await Promise.all([
		mergeTarget(provider, repo, branch, pullNumber),
		gitIn(worktree, 'rev-parse', '--verify', head).then((sha) => sha.trim())
	]);
	if (target.head !== commit || !target.base)
		throw new Error('The pull request is not at the commit this workspace is at; push first');

	const review = await reviewRelease(
		worktree,
		{ number: pullNumber, head: commit, branch: target.base.ref, base: target.base.sha },
		approved,
		false,
		confirmation
	);
	if (review) return review;
	const ref = pullRef(repo, pullNumber);
	const { status } = await merge(provider.threads, ref, commit, target.method);
	return status;
}
