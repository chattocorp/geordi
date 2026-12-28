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
	all: T[],
	owner: (workspace: T) => string = (w) => w.worktreeId
): { workspace: T; aides: T[] }[] {
	const ids = new Set(all.map((workspace) => workspace.id));
	const alongside = (workspace: T) =>
		owner(workspace) !== workspace.id && ids.has(owner(workspace));
	return all
		.filter((workspace) => !alongside(workspace))
		.map((workspace) => ({
			workspace,
			aides: all.filter((other) => alongside(other) && owner(other) === workspace.id).reverse()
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
	return moveSibling(siblings, order, from, to, after);
}

function moveSibling(
	siblings: string[],
	order: string[],
	from: string,
	to: string,
	after: boolean
) {
	if (from === to || !siblings.includes(from) || !siblings.includes(to)) return order;
	const previous = siblings.indexOf(from);
	siblings.splice(previous, 1);
	const next = siblings.indexOf(to) + Number(after);
	if (previous === next) return order;
	siblings.splice(next, 0, from);
	const moved = new Set(siblings);
	return [...order.filter((id) => !moved.has(id)), ...siblings];
}

type SidebarRepo = { id: string; name: string };

function compareRepos(names: Map<string, string>, order: readonly string[]) {
	const positions = new Map(order.map((id, index) => [id, index]));
	return (a: string, b: string) =>
		(positions.get(a) ?? order.length) - (positions.get(b) ?? order.length) ||
		(names.get(a) ?? a).localeCompare(names.get(b) ?? b, undefined, { sensitivity: 'base' });
}

/** Keep the positions of repositories hidden by the current filters. */
export function moveSidebarRepo(
	repos: SidebarRepo[],
	order: string[],
	from: string,
	to: string,
	after: boolean
) {
	const names = new Map(repos.map(({ id, name }) => [id, name]));
	return moveSibling([...names.keys()].sort(compareRepos(names, order)), order, from, to, after);
}

/** List each workspace under its supervisor, in the repository group of the root workspace. */
export function sidebarRows<T extends SidebarWorkspace>(
	workspaces: T[],
	repos: SidebarRepo[],
	{
		showSnoozed = true,
		focus = null,
		folded = [],
		viewed = null,
		repoOrder = [],
		order = []
	}: {
		showSnoozed?: boolean;
		focus?: string | null;
		folded?: readonly string[];
		viewed?: string | null;
		repoOrder?: readonly string[];
		order?: readonly string[];
	} = {}
) {
	const byId = new Map(workspaces.map((workspace) => [workspace.id, workspace]));
	const names = new Map(repos.map(({ id, name }) => [id, name]));
	const compare = compareRepos(names, repoOrder);
	const lines = new Map(workspaces.map(({ id }) => [id, lineOf(byId, id)]));
	const withAncestors = (entries: T[]) =>
		new Set(entries.flatMap(({ id }) => lines.get(id)!.map((each) => each.id)));
	const pinned = withAncestors(workspaces.filter(({ id }) => id === viewed));
	const visible = withAncestors(
		workspaces.filter((workspace) => showSnoozed || workspace.snoozedUntil == null)
	);
	const focused = focus !== null && names.has(focus);
	const inRepo = focused ? workspaces.filter(({ repoId }) => repoId === focus) : [];
	const above = withAncestors(inRepo);
	const shown = workspaces.filter(
		({ id }) =>
			pinned.has(id) ||
			(visible.has(id) &&
				(!focused || above.has(id) || lines.get(id)!.some(({ repoId }) => repoId === focus)))
	);

	return [...Map.groupBy(shown, ({ id, repoId }) => lines.get(id)!.at(-1)?.repoId ?? repoId)]
		.map(([repoId, entries]) => ({
			repoId,
			rows: unfolded(nested(inSidebarOrder(entries, order)), folded)
		}))
		.sort((a, b) => compare(a.repoId, b.repoId));
}

/** A workspace's pull request, as the sidebar knows it (FDR-024). */
export type SidebarPull = {
	repoId?: string;
	number: string;
	url: string | null;
	title: string;
	state: 'open' | 'closed' | 'merged' | 'unknown';
	/** The branch it is from, and the one it would merge into. */
	branch: string;
	base: string | null;
	/** When it merged, where the forge says. */
	mergedAt?: string;
};

/**
 * A row under a goal (FDR-024): a workspace, with its pull request where it has one, else
 * its branch's work as a draft.
 */
export type WorkRow<T> = {
	workspace: T;
	pull?: SidebarPull;
	/** The workspace whose branch this pull request targets within the goal. */
	stackBaseId?: string;
};

/** A goal: a workspace no other started, with the work done for it, as rows. */
export type Goal<T> = { goal: T; work: WorkRow<T>[] };

/** Keyboard and attention order. A goal with its own PR still counts only once. */
export function goalOrder<T extends { id: string }>(
	goals: Goal<T>[],
	folded: readonly string[] = []
): T[] {
	return goals.flatMap(({ goal, work }) => [
		goal,
		...(folded.includes(goal.id)
			? []
			: work.flatMap(({ workspace }) => (workspace === goal ? [] : [workspace])))
	]);
}

type GoalItem = { id: string; repoId: string; pull?: SidebarPull | null };

/**
 * The goals among a repository's rows (as `sidebarRows` lists them, unfolded), each with its
 * work, all of it directly under the goal however deep the agent that did it: a row for each
 * workspace with a pull request (the goal's own too), then one for each workspace below it
 * without one (a draft). Merged pull requests that build on nothing else here come first, as
 * they landed. Each stack keeps a branch together before the next sibling, followed by the other
 * pull requests, the newest first; then the drafts. A goal whose only work is its own
 * pull request, if any, is one line: no rows.
 */
export function goalsOf<T extends GoalItem>(rows: Listed<T>[]): Goal<T>[] {
	const goals: Goal<T>[] = [];
	let below: T[] = [];
	const finish = () => {
		const entry = goals.at(-1);
		if (!entry) return;
		const pulls = [entry.goal, ...below].flatMap((workspace) =>
			workspace.pull ? [{ workspace, pull: workspace.pull }] : []
		);
		const drafts = below.filter((workspace) => !workspace.pull).map((workspace) => ({ workspace }));
		entry.work = below.length ? [...stacked(pulls), ...drafts] : [];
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

type PullRow<T extends GoalItem> = WorkRow<T> & { pull: SidebarPull };

const newestFirst = <T extends GoalItem>(a: PullRow<T>, b: PullRow<T>) =>
	Number(b.pull.number) - Number(a.pull.number) || b.pull.number.localeCompare(a.pull.number);

/**
 * Pull requests in the order their stacks merge, then those on their own, the newest first.
 * Visit each fork oldest first, keeping the whole branch together before the next sibling.
 */
function stacked<T extends GoalItem>(rows: PullRow<T>[]): WorkRow<T>[] {
	const from = new Map(rows.map((row) => [`${row.workspace.repoId}\n${row.pull.branch}`, row]));
	const children = Map.groupBy(rows, (row) => {
		const base = row.pull.base && from.get(`${row.workspace.repoId}\n${row.pull.base}`);
		return base && base !== row ? base : undefined;
	});
	const stacks: WorkRow<T>[] = [];
	const seen = new Set<PullRow<T>>();
	function visit(row: PullRow<T>, stackBaseId?: string) {
		seen.add(row);
		stacks.push({ ...row, stackBaseId });
		for (const child of (children.get(row) ?? []).sort((a, b) => -newestFirst(a, b)))
			visit(child, row.workspace.id);
	}
	// Every row has at most one base. A cycle has no root and stays unlinked.
	for (const root of (children.get(undefined) ?? []).sort(newestFirst))
		if (children.has(root)) visit(root);
	// on their own: those merged come first, as they landed; the others after the stacks
	const alone = rows.filter((row) => !seen.has(row));
	const merged = alone.filter((row) => row.pull.state === 'merged');
	return [
		...merged.sort(
			(a, b) => (a.pull.mergedAt ?? '').localeCompare(b.pull.mergedAt ?? '') || -newestFirst(a, b)
		),
		...stacks,
		...alone.filter((row) => !merged.includes(row)).sort(newestFirst)
	];
}

export type RailSegment = 'start' | 'middle' | 'end' | 'through' | 'fork';

/**
 * One set of gutter lines per visible row, including the goal at index zero.
 * Draw the first child on the inner rail. All its siblings share one outer rail.
 * Working upwards lets each fork clear the branches already drawn inside it.
 */
export function stackRails<T extends { id: string }>(goal: T, work: WorkRow<T>[]) {
	const rows = work.filter((row) => row.workspace.id !== goal.id);
	const goalBase = work.find((row) => row.workspace.id === goal.id)?.stackBaseId;
	const rails: RailSegment[][] = Array.from({ length: rows.length + 1 }, () => []);
	const links = new Map<string, { start: number; end: number; lane: number; base: string }>();
	const numbers = new Map(work.map((row) => [row.workspace.id, row.pull?.number]));
	const children = new Map<string, number[]>();
	for (const [index, { stackBaseId }] of rows.entries()) {
		if (!stackBaseId) continue;
		const siblings = children.get(stackBaseId) ?? [];
		siblings.push(index + 1);
		children.set(stackBaseId, siblings);
	}
	function connect(start: number, ends: number[], reversed = false) {
		const end = ends.at(-1)!;
		let lane = 0;
		for (let i = start; i < end; i++) lane = Math.max(lane, rails[i].length);
		if (reversed) {
			// The pinned goal can itself depend on a row below. Keep this line
			// outside other branches, including any that start at its base.
			lane = Math.max(lane, rails[end].length);
			links.set(goal.id, { start, end, lane, base: rows[end - 1].workspace.id });
		} else {
			const base = start ? rows[start - 1].workspace.id : goal.id;
			for (const index of ends)
				links.set(rows[index - 1].workspace.id, { start, end: index, lane, base });
		}
		rails[start][lane] = 'start';
		for (let i = start + 1; i < end; i++) rails[i][lane] = 'through';
		for (const i of ends.slice(0, -1)) rails[i][lane] = 'fork';
		rails[end][lane] = rails[end][lane] === 'start' ? 'middle' : 'end';
	}
	for (let i = rows.length - 1; i >= 0; i--) {
		const ends = children.get(i === 0 ? goal.id : rows[i - 1].workspace.id);
		if (!ends) continue;
		connect(i, [ends[0]]);
		if (ends.length > 1) connect(i, ends.slice(1));
	}
	if (goalBase) {
		const index = rows.findIndex((row) => row.workspace.id === goalBase);
		if (index >= 0) connect(0, [index + 1], true);
	}
	function description(id: string) {
		const link = links.get(id);
		const number = link && numbers.get(link.base);
		return number ? `Builds on pull request #${number}` : undefined;
	}
	// Trace just the path to the base. On a shared lane, pass earlier siblings
	// without highlighting their elbows and stop at the selected row.
	function trace(id?: string) {
		const path: RailSegment[][] = [];
		let link = id ? links.get(id) : undefined;
		while (link) {
			const { start, end, lane } = link;
			(path[start] ??= [])[lane] = 'start';
			for (let i = start + 1; i < end; i++) (path[i] ??= [])[lane] = 'through';
			const line = (path[end] ??= []);
			line[lane] = line[lane] === 'start' ? 'middle' : 'end';
			link = links.get(link.base);
		}
		return path;
	}
	return { rows, rails, trace, description };
}
