import { keyOf, type Pull } from './team-work.ts';

/**
 * Where the rows of the Outline are: the key of each, after the keys of the rows it is
 * under. All of them are unfolded to go there.
 */
export type RowPath = string[];

type TreeSection = 'changes' | 'terminals' | 'tasks';
const pullSections = ['description', 'checks', 'otherChecks', 'changes'] as const;

export const isSection = (key: string) =>
	['Todo', 'Team', 'Worktrees', 'Pull Requests'].includes(key);
export const treeRow = (tree: string): RowPath => ['Worktrees', 'tree:' + tree];
export const extraRow = ({ owner, path }: { owner: string; path: string }): RowPath => [
	'Worktrees',
	'extra:' + owner + ':' + path
];
export const memberRow = (member: string): RowPath => ['Team', 'member:' + member];
export const memberSection = (
	member: string,
	section: 'role' | 'instructions' | 'workflow'
): RowPath => [...memberRow(member), section + ':member:' + member];
/** The row that holds the finished pull requests. */
export const doneRow: RowPath = ['Pull Requests', 'pulls:done'];
export const pullRow = (pull: Pull): RowPath => [
	...(pull.state === 'open' ? ['Pull Requests'] : doneRow),
	'pull:' + keyOf(pull)
];
export const treeSection = (tree: string, section: TreeSection): RowPath => [
	...treeRow(tree),
	section + ':' + tree
];
export const pullSection = (pull: Pull, section: (typeof pullSections)[number]): RowPath => [
	...pullRow(pull),
	section + ':pull:' + keyOf(pull)
];
export const pullSectionKeys = (pull: Pull) =>
	pullSections.map((section) => pullSection(pull, section).at(-1)!);
/** A checkout's release notes are with the pull request it is linked to, if there is one. */
export const releaseRow = (tree: string, pull?: Pull): RowPath => [
	...(pull ? pullRow(pull) : treeRow(tree)),
	'release:' + tree
];
