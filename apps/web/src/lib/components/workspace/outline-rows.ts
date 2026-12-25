/**
 * Where the rows of the Outline are: the key of each, after the keys of the rows it is
 * under. All of them are unfolded to go there.
 */
export type RowPath = string[];

type TreeSection = 'changes' | 'terminals' | 'tasks' | 'release';
const pullSections = ['description', 'checks', 'otherChecks', 'changes'] as const;

export const isSection = (key: string) =>
	['Todo', 'Team', 'Worktrees', 'Pull Requests'].includes(key);
export const treeRow = (tree: string): RowPath => ['Worktrees', 'tree:' + tree];
export const extraRow = ({ owner, path }: { owner: string; path: string }): RowPath => [
	'Worktrees',
	'extra:' + owner + ':' + path
];
/** `key`: from `keyOf`. */
export const pullRow = (key: string): RowPath => ['Pull Requests', 'pull:' + key];
export const treeSection = (tree: string, section: TreeSection): RowPath => [
	...treeRow(tree),
	section + ':' + tree
];
export const pullSection = (key: string, section: (typeof pullSections)[number]): RowPath => [
	...pullRow(key),
	section + ':pull:' + key
];
export const pullSectionKeys = (key: string) =>
	pullSections.map((section) => pullSection(key, section).at(-1)!);
