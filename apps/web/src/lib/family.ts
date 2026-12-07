import type { WorkspaceStanding } from '@geordi/ui/actions';
import type { SnoozedUntil } from './snooze.ts';

export type Listed<T> = {
	item: T;
	/** The item it is under, if that is listed. */
	parent: T | null;
	/** How many listed ancestors it has: 0 for one that stands at the top. */
	depth: number;
};

/** The workspace and those that started it, nearest first; stops at one gone, or at a loop. */
export function lineOf<T extends { parentId: string | null }>(
	byId: Map<string, T>,
	id: string | null
): T[] {
	const line: T[] = [];
	let w = id ? byId.get(id) : undefined;
	while (w && !line.includes(w)) {
		line.push(w);
		w = w.parentId ? byId.get(w.parentId) : undefined;
	}
	return line;
}

/** A workspace stays snoozed until its own snooze and its supervisors' snoozes have elapsed. */
export function effectiveSnooze<
	T extends { parentId: string | null; snoozedUntil?: SnoozedUntil; archivedAt?: string | null }
>(byId: Map<string, T>, id: string, now = Date.now()): SnoozedUntil {
	let latest: number | null = null;
	for (const each of lineOf(byId, id)) {
		if (each.archivedAt) break;
		const until = each.snoozedUntil;
		if (until === 'indefinitely') return until;
		if (typeof until === 'number' && until > now && (latest === null || until > latest))
			latest = until;
	}
	return latest;
}

/**
 * The tree, top to bottom, in the order given: each item right after its parent, where that
 * is listed; else at the top.
 */
export function nested<T extends { id: string; parentId: string | null }>(all: T[]): Listed<T>[] {
	const byId = new Map(all.map((item) => [item.id, item]));
	const childrenOf = Map.groupBy(all, (item) =>
		item.parentId && byId.has(item.parentId) ? item.parentId : null
	);
	const listed: Listed<T>[] = [];
	const visited = new Set<string>();
	const list = (item: T, depth: number) => {
		if (visited.has(item.id)) return; // a cycle: list it once
		visited.add(item.id);
		listed.push({ item, parent: byId.get(item.parentId ?? '') ?? null, depth });
		for (const child of childrenOf.get(item.id) ?? []) list(child, depth + 1);
	};
	for (const item of childrenOf.get(null) ?? []) list(item, 0);
	// a loop has no root: list its members at the top, rather than not at all
	for (const item of all) list(item, 0);
	return listed;
}

/**
 * An agent that works in another workspace's directory (a reviewer, say) is no piece of
 * work of its own: it belongs to that workspace, and is shown in it. This sorts the
 * workspaces in use into those that stand for themselves, each with the agents working
 * alongside it (oldest first, given newest first). One whose workspace is no longer
 * around stands for itself.
 */
export function withAides<T extends { id: string; worktreeId: string }>(
	all: T[]
): { workspace: T; aides: T[] }[] {
	const ids = new Set(all.map((workspace) => workspace.id));
	const alongside = (workspace: T) =>
		workspace.worktreeId !== workspace.id && ids.has(workspace.worktreeId);
	return all
		.filter((workspace) => !alongside(workspace))
		.map((workspace) => ({
			workspace,
			aides: all.filter((other) => alongside(other) && other.worktreeId === workspace.id).reverse()
		}));
}

/**
 * The rows of a repository's list that show while the workspaces in `folded` have what
 * their agents started folded away under them; each with how many it has under it.
 */
export function unfolded<T extends { id: string }>(
	rows: Listed<T>[],
	folded: readonly string[]
): (Listed<T> & { under: number })[] {
	const shown: (Listed<T> & { under: number })[] = [];
	let hiddenBelow = Infinity; // rows deeper than this are folded away
	rows.forEach((row, index) => {
		if (row.depth > hiddenBelow) return;
		hiddenBelow = Infinity;
		let under = 0;
		while (rows[index + under + 1]?.depth > row.depth) under++;
		shown.push({ ...row, under });
		if (under > 0 && folded.includes(row.item.id)) hiddenBelow = row.depth;
	});
	return shown;
}

/** The workspace `step` places from `current` in `order`, round at the ends; from outside it, the first or last. */
export function stepThrough<T extends { id: string }>(
	order: T[],
	current: string | null,
	step: 1 | -1
): T | undefined {
	const at = order.findIndex(({ id }) => id === current);
	if (at === -1) return step === 1 ? order[0] : order.at(-1);
	return order[(at + step + order.length) % order.length];
}

/** Find the next unread row after the current one, wrapping once. */
export function nextUnread<T extends { id: string }>(
	order: T[],
	current: string | null,
	unread: ReadonlySet<string>
): T | undefined {
	const at = order.findIndex(({ id }) => id === current);
	const isUnread = (row: T) => unread.has(row.id);
	return order.slice(at + 1).find(isUnread) ?? order.slice(0, Math.max(0, at)).find(isUnread);
}

/** What a repository's group is folded away by, in the list of what is folded. */
export const groupKey = (repoId: string) => `repo:${repoId}`;

type SidebarWorkspace = {
	id: string;
	repoId: string;
	parentId: string | null;
	snoozedUntil?: SnoozedUntil;
	sidebarPosition?: number;
};

export const sidebarSiblingKey = (repoId: string, parentId: string | null) =>
	parentId === null ? groupKey(repoId) : `workspace:${parentId}`;

/** Use the replayed order for workspaces without a position saved in this browser. */
function inSidebarOrder<T extends SidebarWorkspace>(workspaces: T[], order: readonly string[]) {
	if (
		order.length === 0 &&
		!workspaces.some(({ sidebarPosition }) => sidebarPosition !== undefined)
	)
		return workspaces;
	const positions = new Map(order.map((id, index) => [id, index]));
	return [...workspaces].sort(
		(a, b) =>
			(positions.get(a.id) ?? -1) - (positions.get(b.id) ?? -1) ||
			(a.sidebarPosition ?? -1) - (b.sidebarPosition ?? -1)
	);
}

/** Move a workspace relative to a sibling, including siblings hidden by sidebar filters. */
export function moveSidebarWorkspace(
	workspaces: SidebarWorkspace[],
	order: string[],
	from: string,
	to: string,
	after: boolean
): string[] {
	const byId = new Map(workspaces.map((workspace) => [workspace.id, workspace]));
	const source = byId.get(from);
	if (!source || from === to) return order;
	const keyOf = ({ repoId, parentId }: SidebarWorkspace) =>
		sidebarSiblingKey(repoId, parentId && byId.has(parentId) ? parentId : null);
	const key = keyOf(source);
	const siblings = inSidebarOrder(
		workspaces.filter((workspace) => keyOf(workspace) === key),
		order
	).map(({ id }) => id);
	if (!siblings.includes(to)) return order;
	const previous = siblings.indexOf(from);
	siblings.splice(previous, 1);
	const next = siblings.indexOf(to) + Number(after);
	if (previous === next) return order;
	siblings.splice(next, 0, from);
	const moved = new Set(siblings);
	return [...order.filter((id) => !moved.has(id)), ...siblings];
}

/** List each workspace under its supervisor, in the repository group of the root workspace. */
export function sidebarRows<T extends SidebarWorkspace>(
	workspaces: T[],
	repos: { id: string; name: string }[],
	{
		showSnoozed = true,
		focus = null,
		folded = [],
		viewed = null,
		order = []
	}: {
		showSnoozed?: boolean;
		focus?: string | null;
		folded?: readonly string[];
		viewed?: string | null;
		order?: readonly string[];
	} = {}
) {
	const byId = new Map(workspaces.map((workspace) => [workspace.id, workspace]));
	const names = new Map(repos.map(({ id, name }) => [id, name]));
	const lines = new Map(workspaces.map(({ id }) => [id, lineOf(byId, id)]));
	const withAncestors = (entries: T[]) =>
		new Set(entries.flatMap(({ id }) => lines.get(id)!.map((each) => each.id)));
	const pinned = withAncestors(workspaces.filter(({ id }) => id === viewed));
	const visible = withAncestors(
		workspaces.filter((workspace) => showSnoozed || workspace.snoozedUntil == null)
	);
	const inRepo = focus ? workspaces.filter(({ repoId }) => repoId === focus) : [];
	const above = withAncestors(inRepo);
	const shown = workspaces.filter(
		({ id }) =>
			pinned.has(id) ||
			(visible.has(id) &&
				(!inRepo.length || above.has(id) || lines.get(id)!.some(({ repoId }) => repoId === focus)))
	);

	return [...Map.groupBy(shown, ({ id, repoId }) => lines.get(id)!.at(-1)?.repoId ?? repoId)]
		.map(([repoId, entries]) => ({
			repoId,
			rows: unfolded(nested(inSidebarOrder(entries, order)), folded)
		}))
		.sort((a, b) =>
			(names.get(a.repoId) ?? a.repoId).localeCompare(names.get(b.repoId) ?? b.repoId, undefined, {
				sensitivity: 'base'
			})
		);
}

/** A pull request of a workspace's, as the sidebar knows it (FDR-022). */
export type SidebarPull = {
	number: string;
	title: string;
	state: 'open' | 'closed' | 'merged' | 'unknown';
	/** The branch it is from, and the one it would merge into. */
	branch: string;
	base: string | null;
	/** When it merged, where the forge says. */
	mergedAt?: string;
	/** Whether it is the pull request of the branch the workspace's worktree is on now. */
	current: boolean;
	/** Its repository, where it is not that of the workspace it is listed with. */
	repoId?: string;
	standing: WorkspaceStanding | null;
};

/**
 * A row under a goal (FDR-024): a pull request, or a draft (a branch with work and no pull
 * request yet), and the workspace that works on it, if one does: the one whose worktree has
 * its branch checked out now. A branch is checked out in one worktree at most.
 */
export type WorkRow<T> = {
	key: string;
	repoId: string;
	pull?: SidebarPull;
	workspace?: T;
	/** Its place on its stack's rail, where it is in one. */
	rail?: Rail;
};

/**
 * A row's place on a stack's rail, drawn like a Git graph: lanes side by side, `lanes` of
 * them in all. Its dot is in `lane`. A line comes into it from above (`up`: it builds on a
 * pull request above it), goes on down in its lane (`down`), leaves for other lanes, to the
 * pull requests that build on it further down (`branches`), and passes it by in others
 * (`through`).
 */
export type Rail = {
	lane: number;
	lanes: number;
	up: boolean;
	down: boolean;
	branches: number[];
	through: number[];
};

/** A goal: a workspace no other started, with the work done for it, as rows. */
export type Goal<T> = { goal: T; work: WorkRow<T>[] };

type GoalItem = { id: string; repoId: string; pulls: SidebarPull[]; detached?: SidebarPull[] };

/**
 * The goals among a repository's rows (as `sidebarRows` lists them, unfolded), each with its
 * work, all of it directly under the goal however deep the agent that did it:
 * - the pull request of the branch each workspace in it is on, worked on by that workspace;
 * - the drafts of the workspaces below the goal that have no pull request yet;
 * - the pull requests of the branches its workspaces have left, and of those below it that
 *   were archived (`detached`): no workspace works on them now.
 * Merged pull requests that build on nothing else here come first, as they landed; then a
 * stack reads from the bottom up, in the order it merges; then the other pull requests that
 * build on nothing else here, the newest first; then the drafts. A goal whose only work
 * is its own branch's pull request, if any, is one line: no rows.
 */
export function goalsOf<T extends GoalItem>(rows: Listed<T>[]): Goal<T>[] {
	const goals: Goal<T>[] = [];
	let below: T[] = [];
	const finish = () => {
		const entry = goals.at(-1);
		if (!entry) return;
		const { goal } = entry;
		const pulls: (WorkRow<T> & { pull: SidebarPull })[] = [];
		const seen = new Set<string>();
		const add = (repoId: string, pull: SidebarPull, workspace?: T) => {
			const key = `${repoId}#${pull.number}`;
			if (seen.has(key)) return;
			seen.add(key);
			pulls.push({ key, repoId, pull, ...(workspace && { workspace }) });
		};
		const members = [goal, ...below];
		// worked on first: a pull request a workspace has checked out again is its, not left
		for (const workspace of members)
			for (const pull of workspace.pulls) if (pull.current) add(workspace.repoId, pull, workspace);
		for (const workspace of members)
			for (const pull of workspace.pulls) if (!pull.current) add(workspace.repoId, pull);
		for (const pull of goal.detached ?? []) add(pull.repoId ?? goal.repoId, pull);
		const drafts = below
			.filter((workspace) => !workspace.pulls.some((pull) => pull.current))
			.map((workspace) => ({ key: workspace.id, repoId: workspace.repoId, workspace }));
		const alone = !drafts.length && pulls.every((row) => row.workspace === goal);
		entry.work = alone ? [] : [...stacked(pulls), ...drafts];
		below = [];
	};
	for (const { item, depth } of rows) {
		if (depth > 0) {
			below.push(item);
			continue;
		}
		finish();
		goals.push({ goal: item, work: [] });
	}
	finish();
	return goals;
}

const newestFirst = (a: { number: string }, b: { number: string }) =>
	Number(b.number) - Number(a.number) || b.number.localeCompare(a.number);

type PullRow<T> = WorkRow<T> & { pull: SidebarPull };

/**
 * Pull requests in the order their stacks merge, then those on their own, the newest first.
 * A stack is a tree: what builds on a pull request follows it, each with what builds on it in
 * turn before the next (depth first, the oldest first). Each row of a stack gets its place on
 * the rail (`Rail`).
 */
function stacked<T>(rows: PullRow<T>[]): WorkRow<T>[] {
	// a branch is its repository's: the same name elsewhere is another branch
	const from = new Map(rows.map((row) => [`${row.repoId}\n${row.pull.branch}`, row]));
	const parentOf = (row: PullRow<T>) => {
		const parent = row.pull.base ? from.get(`${row.repoId}\n${row.pull.base}`) : undefined;
		return parent === row ? undefined : parent;
	};
	const childrenOf = Map.groupBy(
		rows.filter((row) => parentOf(row)),
		(row) => parentOf(row)!
	);
	const bottoms = rows.filter((row) => !parentOf(row)).sort(byNewestPull);
	const listed: { row: PullRow<T>; parent: number | null }[] = [];
	const seen = new Set<PullRow<T>>();
	const visit = (row: PullRow<T>, parent: number | null) => {
		if (seen.has(row)) return;
		seen.add(row);
		const at = listed.push({ row, parent }) - 1;
		for (const child of (childrenOf.get(row) ?? []).sort((a, b) => -byNewestPull(a, b)))
			visit(child, at);
	};
	for (const bottom of bottoms) if (childrenOf.has(bottom)) visit(bottom, null);
	// on their own: built on nothing here, nothing built on them (or in a loop). Those merged
	// come first, as they landed; the others after the stacks, the newest first.
	const alone = rows.filter((row) => !seen.has(row));
	const merged = alone.filter((row) => row.pull.state === 'merged');
	return [
		...merged.sort(
			(a, b) => (a.pull.mergedAt ?? '').localeCompare(b.pull.mergedAt ?? '') || -byNewestPull(a, b)
		),
		...railed(listed),
		...alone.filter((row) => !merged.includes(row)).sort(byNewestPull)
	];
}

const byNewestPull = <T>(a: PullRow<T>, b: PullRow<T>) => newestFirst(a.pull, b.pull);

/**
 * Each stacked row's place on the rail: its lane, and the lines through its row. What builds
 * first on a pull request stays in its lane; what else does takes the first lane free from
 * there down to it, and its line leaves the rail there.
 */
function railed<T>(listed: { row: PullRow<T>; parent: number | null }[]): WorkRow<T>[] {
	const lanes: number[] = [];
	/** The rows each lane is taken over, by a dot or a line. */
	const taken: [number, number][][] = [];
	const free = (lane: number, from: number, to: number) =>
		!(taken[lane] ?? []).some(([a, b]) => a <= to && from <= b);
	const take = (lane: number, from: number, to: number) => (taken[lane] ??= []).push([from, to]);
	listed.forEach(({ parent }, index) => {
		const first = parent !== null && listed.findIndex((each) => each.parent === parent) === index;
		let lane = first ? lanes[parent] : 0;
		if (parent === null || !first) while (!free(lane, parent ?? index, index)) lane++;
		lanes[index] = lane;
		take(lane, parent ?? index, index);
	});
	const width = Math.max(...lanes) + 1;
	return listed.map(({ row, parent }, index) => {
		const children = listed.flatMap((each, at) => (each.parent === index ? [at] : []));
		const rail: Rail = {
			lane: lanes[index],
			lanes: width,
			up: parent !== null,
			down: children.some((child) => lanes[child] === lanes[index]),
			branches: children
				.filter((child) => lanes[child] !== lanes[index])
				.map((child) => lanes[child]),
			through: listed.flatMap((each, at) =>
				each.parent !== null && each.parent < index && index < at ? [lanes[at]] : []
			)
		};
		return { ...row, rail };
	});
}
