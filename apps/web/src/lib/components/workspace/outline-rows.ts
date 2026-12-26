import { teamPullKey } from '#lib/review.ts';
import { keyOf, type Chat, type Pull, type TeamRoster } from './team-work.ts';

/**
 * Where the rows of the Outline are: the key of each, after the keys of the rows it is
 * under. All of them are unfolded to go there.
 */
export type RowPath = string[];

/** Not `Team`: a browser that folded it while it started open has that saved. */
export const teamRow: RowPath = ['section:team'];
export const workRow: RowPath = ['Work'];
/** The row that holds the finished pull requests. */
export const doneRow: RowPath = [...workRow, 'pulls:done'];
/** The team rarely changes. Its section starts folded, the work open. */
export const startsOpen = (key: string) => ['Todo', ...workRow].includes(key);
export const extraRow = ({ owner, path }: { owner: string; path: string }): RowPath => [
	...workRow,
	'extra:' + owner + ':' + path
];
export const memberRow = (member: string): RowPath => [...teamRow, 'member:' + member];
export const memberSection = (
	member: string,
	section: 'role' | 'instructions' | 'workflow'
): RowPath => [...memberRow(member), section + ':member:' + member];

/** A worktree among several on one pull request, which has the row they are under. */
export const subtreeKey = (tree: string) => 'worktree:' + tree;
type TreeSection = 'agents' | 'changes' | 'terminals' | 'tasks' | 'release';
export const treeSectionKey = (tree: string, section: TreeSection) => section + ':' + tree;
type PullSection = 'description' | 'checks' | 'otherChecks' | 'changes';
export const pullSectionKey = (pull: Pull, section: PullSection) =>
	section + ':pull:' + keyOf(pull);

/** A piece of work: a worktree, a pull request, or a pull request with its worktrees. */
export type WorkRow = {
	/** By its worktree, if it has one: the row stays the same when a pull request opens or merges. */
	key: string;
	pull?: Pull;
	checkouts: TeamRoster['checkouts'];
	/** Worktrees made outside Geordi that are on its branch. */
	extras: TeamRoster['extras'];
	/** The open pull requests based on this one. */
	stacked: WorkRow[];
};

/** Each open pull request that is based on the branch of another, with that one. Where the
 * base could be one of several, or they form a cycle, they stay flat. */
function basesOf(pulls: Pull[], details: Chat['pullDetails']) {
	const open = pulls.flatMap((pull) => {
		const remote = pull.state === 'open' && details[teamPullKey(pull.number, pull.repoId)];
		return remote ? [{ key: keyOf(pull), pull, branch: remote.branch, base: remote.base }] : [];
	});
	const bases = new Map<string, string>();
	for (const { key, pull, base } of open) {
		const found = open.filter((p) => base && p.pull.repoId === pull.repoId && p.branch === base);
		if (found.length === 1) bases.set(key, found[0].key);
	}
	function ends(key: string) {
		const seen = new Set<string>();
		for (let at: string | undefined = key; at; at = bases.get(at)) {
			if (seen.has(at)) return false;
			seen.add(at);
		}
		return true;
	}
	return new Map([...bases].filter(([key]) => ends(key)));
}

/**
 * The team's work, each piece in the one row it has, and the way to it. Worktrees come first,
 * in the order they were made, with or without a pull request. Then the open pull requests
 * nobody has checked out here, and the worktrees that are not Geordi's. A finished pull
 * request stays with a worktree that is still on its branch. Otherwise it is done.
 */
export function outlineWork(roster: TeamRoster, details: Chat['pullDetails']) {
	const bases = basesOf(roster.history, details);
	const all: WorkRow[] = [];
	const byPull = new Map<string, WorkRow>();
	const byTree = new Map<string, WorkRow>();
	function add(row: Omit<WorkRow, 'extras' | 'stacked'>) {
		const made: WorkRow = {
			...row,
			extras: row.pull
				? roster.extras.filter(({ linked }) => linked && keyOf(linked) === keyOf(row.pull!))
				: [],
			stacked: []
		};
		all.push(made);
		if (row.pull) byPull.set(keyOf(row.pull), made);
		for (const { tree } of row.checkouts) byTree.set(tree, made);
	}
	for (const checkout of roster.checkouts) {
		const pull = checkout.linked;
		if (pull && byPull.has(keyOf(pull))) continue;
		const checkouts = pull ? roster.checkoutsFor.get(keyOf(pull))! : [checkout];
		add({ key: 'tree:' + checkout.tree, pull, checkouts });
	}
	for (const pull of roster.history)
		if (!byPull.has(keyOf(pull))) add({ key: 'pull:' + keyOf(pull), pull, checkouts: [] });

	const rows: WorkRow[] = [];
	const done: WorkRow[] = [];
	for (const row of all) {
		const base = row.pull && bases.get(keyOf(row.pull));
		if (base) byPull.get(base)!.stacked.push(row);
		else if (row.pull?.state !== 'open' && row.pull && !row.checkouts.length) done.push(row);
		else rows.push(row);
	}

	function treeRow(tree: string): RowPath {
		const row = byTree.get(tree);
		if (!row) return workRow;
		return [...workRow, row.key, ...(row.checkouts.length > 1 ? [subtreeKey(tree)] : [])];
	}
	function pullRow(pull: Pull): RowPath {
		const row = byPull.get(keyOf(pull));
		return row ? [...(done.includes(row) ? doneRow : workRow), row.key] : workRow;
	}
	return {
		/** All but what is stacked on another. */
		rows,
		done,
		/** Every one of them, in no particular order. */
		all,
		/** Those not on a pull request with a row. */
		extras: roster.extras.filter((extra) => !all.some((row) => row.extras.includes(extra))),
		treeRow,
		pullRow,
		treeSection: (tree: string, section: TreeSection): RowPath => [
			...treeRow(tree),
			treeSectionKey(tree, section)
		],
		/** With one worktree, the changes are those of the worktree. */
		pullSection(pull: Pull, section: PullSection): RowPath {
			const checkouts = byPull.get(keyOf(pull))?.checkouts ?? [];
			const key =
				section === 'changes' && checkouts.length === 1
					? treeSectionKey(checkouts[0].tree, section)
					: pullSectionKey(pull, section);
			return [...pullRow(pull), key];
		}
	};
}
export type OutlineWork = ReturnType<typeof outlineWork>;
