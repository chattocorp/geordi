import type { KnownPull, MergeCandidate, ReleaseReview, UpstreamBranch } from '@geordi/protocol';
import {
	MergeMethodRequiredError,
	type ForgeProvider,
	type MergeMethod,
	type Thread
} from 'forges';
import { graphqlOf } from './checks.ts';
import { findPull, isFor, pullRef, readThread } from './find-pull.ts';
import { summarise, type GitHubPull } from './pulls.ts';
import type { Repo } from './recent-pulls.ts';
import { forges } from './registry.ts';

/**
 * Acting on the pull request of the branch a worktree is on (ADR-018), and asking about it
 * for something that must not go by an answer from a moment ago.
 */

/**
 * Has the machine with the worktree look at what is about to be merged. Throws unless the
 * worktree is at that very commit, so that nothing unpushed is left behind and nothing
 * unseen is merged. Answers with what a person has to confirm first, if anything.
 */
export type ReviewMerge = (candidate: MergeCandidate) => Promise<ReleaseReview | null>;

const PUSH_FIRST = 'The pull request is not at the commit this workspace is at; push first';

async function locate(branch: UpstreamBranch | null) {
	const found = branch && (await forges()).parseUrl(branch.remote);
	if (!found) throw new Error('This workspace has no branch on a forge Geordi knows');
	return { provider: found.provider, repo: found.repo, branch: branch.branch };
}

/** The part of a pull request that a daemon is told. */
export const knownPull = ({ number, state, base, mergedHead }: KnownPull): KnownPull => ({
	number,
	state,
	base,
	mergedHead
});

/** The merged or closed pull request (`expected`, if given) that lets a worktree move on to new work. */
export async function settledPull(
	upstream: UpstreamBranch | null,
	expected?: string
): Promise<KnownPull> {
	const { provider, repo, branch } = await locate(upstream);
	const pull = await findPull(provider, repo, branch);
	if (pull?.state !== 'merged' && pull?.state !== 'closed')
		throw new Error('Continue requires a merged or closed pull request on the current branch');
	if (expected && pull.ref.number !== expected)
		throw new Error('The pull request on this branch changed. Check Outline again.');
	return knownPull(summarise(pull));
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

/** Sets GitHub's native auto-merge on a branch's open pull request. */
export async function setAutoMerge(
	upstream: UpstreamBranch | null,
	{ pullNumber, enabled }: { pullNumber: string; enabled: boolean },
	review: ReviewMerge
): Promise<ReleaseReview | null> {
	const { provider, repo, branch } = await locate(upstream);
	const graphql = graphqlOf(provider);
	if (!graphql) throw new Error('This forge does not support auto-merge');
	const pull = await selectedPull(provider, repo, branch, pullNumber);
	const id = pull.ref.externalId;
	if (!id) throw new Error('The forge did not return a pull request ID');
	const raw = pull.raw as GitHubPull;
	if (!!raw.autoMergeRequest === enabled) return null;
	if (enabled) {
		if (pull.isDraft || !raw.viewerCanEnableAutoMerge)
			throw new Error('Auto-merge is unavailable for this pull request');
		const head = pull.branches?.head.sha;
		if (!head) throw new Error(PUSH_FIRST);
		const { ref, sha } = pull.branches!.base;
		const toConfirm = await review({ number: pullNumber, head, branch: ref, base: sha });
		if (toConfirm) return toConfirm;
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
			{ input: { pullRequestId: id, expectedHeadOid: head, mergeMethod: method } }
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
	return null;
}

/** Marks a branch's open pull request ready for review. */
export async function markReady(upstream: UpstreamBranch | null, pullNumber: string) {
	const { provider, repo, branch } = await locate(upstream);
	const pull = await provider.threads.get(pullRef(repo, pullNumber));
	await markDraftReady(provider, repo, branch, pull);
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
 * Merges a branch's open pull request, at the commit that was reviewed. `queued` if the
 * forge merges it later, on its own (a merge queue, say).
 */
export async function mergePull(
	upstream: UpstreamBranch | null,
	pullNumber: string,
	review: ReviewMerge
): Promise<'merged' | 'queued' | ReleaseReview> {
	const { provider, repo, branch } = await locate(upstream);
	if (!provider.can('threads.merge'))
		throw new Error(`Geordi cannot merge pull requests on ${provider.forge}`);
	const { head, base, method } = await mergeTarget(provider, repo, branch, pullNumber);
	if (!head || !base) throw new Error(PUSH_FIRST);
	const toConfirm = await review({ number: pullNumber, head, branch: base.ref, base: base.sha });
	if (toConfirm) return toConfirm;
	const { status } = await merge(provider.threads, pullRef(repo, pullNumber), head, method);
	return status;
}
