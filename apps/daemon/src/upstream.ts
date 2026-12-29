import type { KnownPull, MergeCandidate, ReleaseReview, UpstreamBranch } from '@geordi/protocol';
import type { RepositoryScan } from './scan.ts';
import { originOf, quietGit } from './git.ts';
import { reviewRelease } from './release-review.ts';
import { branchOf, gitIn, upstreamBranchOf, type Worktree } from './worktree.ts';

/**
 * The local side of what the forge does upstream (ADR-018): where a worktree's branch
 * belongs there, what merging it would release, and what we were told of its pull request.
 */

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
	repoPath: string,
	snapshot?: RepositoryScan
): Promise<UpstreamBranch | null> {
	const { url, problem } = snapshot?.origin ?? (await originOf(repoPath));
	if (problem) throw new Error(problem);
	const local = branchOf(worktree);
	// a detached HEAD has no branch to have a pull request
	if (!url || !local) return null;
	if (snapshot) return { remote: url, ...snapshot.branch(local) };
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

/**
 * Looks at what is about to be merged. Refused unless the worktree is at that very commit,
 * so that nothing unpushed is left behind and nothing unseen is merged. Answers with the
 * release a person has to confirm first, if any.
 */
export async function reviewMerge(
	worktree: Worktree,
	{
		candidate,
		auto,
		confirmation
	}: { candidate: MergeCandidate; auto: boolean; confirmation?: string },
	approved: (command: string) => boolean
): Promise<ReleaseReview | null> {
	const branch = branchOf(worktree);
	const commit =
		branch && (await gitIn(worktree, 'rev-parse', '--verify', `refs/heads/${branch}`)).trim();
	if (commit !== candidate.head)
		throw new Error('The pull request is not at the commit this workspace is at; push first');
	return reviewRelease(worktree, candidate, approved, auto, confirmation);
}
