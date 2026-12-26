import type { WatchedState } from './server/watchers.ts';

/**
 * What the rows of a worktree need to know of its Git state. The lead's page has that state
 * with its workspace, the other worktrees get it with a view: both say the same.
 */
export function gitRun(git: WatchedState | null | undefined) {
	return {
		version: git?.version,
		paths: git?.changes?.files.map((file) => file.path),
		target: git?.changes?.comparisonTarget,
		/** What its pull request sets as the target, also one the team dismissed. */
		pullTarget: git?.upstream?.pull?.base,
		...(git?.upstream?.defaultBranch && { defaultBranch: git.upstream.defaultBranch }),
		release: git?.release ?? null
	};
}
