/**
 * How Geordi reaches upstream forges (GitHub and the like) through the `forges` library
 * (ADR-006). The forge does the talking (ADR-018); until the move is complete, the daemon
 * uses this too, for what it still does upstream.
 */
export { graphqlOf, groupPullChecks, toPullCheck } from './checks.ts';
export { forges, limits } from './registry.ts';
export { createRateLimits, isPauseError, pauseUntil } from './rate-limit.ts';
export { branchPulls, branchStanding, onPullsChanged, pollPulls } from './branch-standing.ts';
export { findPull, isFor, pullRef, readThread } from './find-pull.ts';
export type { Repo } from './recent-pulls.ts';
export { hostOf, withoutCredentials } from './urls.ts';
export {
	checkForge,
	repositoryList,
	repositoryOverview,
	warmLists,
	type ListFilter,
	type RepositoryItem,
	type RepositoryList,
	type RepositoryOverview,
	type Why
} from './repository.ts';
export {
	conflictsOf,
	mergeUnknown,
	pullFiles,
	summarise,
	withKnownMergeability,
	type GitHubPull,
	type PullFile
} from './pulls.ts';
export {
	pullFileText,
	pullStats,
	repositoryThread,
	warmThreads,
	type RepositoryThread,
	type ThreadCheck,
	type ThreadEntry,
	type ThreadReviewer
} from './thread.ts';
export {
	milestoneItems,
	repositoryMilestones,
	warmMilestones,
	type MilestoneItems,
	type RepositoryMilestone
} from './milestones.ts';
