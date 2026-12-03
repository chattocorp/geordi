/**
 * The outline as the sidebar shows it (FDR-016, FDR-019): items, each right after the one it
 * is under, some of them workspaces.
 */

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

/**
 * Whether a workspace is put aside: marked inactive itself, or started by one that is, at
 * any depth. `inactive` on each is whether a person marked that one; an archived one is
 * as good as gone.
 */
export function isInactive<
	T extends { parentId: string | null; inactive?: boolean; archivedAt?: string | null }
>(byId: Map<string, T>, id: string) {
	for (const each of lineOf(byId, id)) {
		if (each.archivedAt) return false;
		if (each.inactive) return true;
	}
	return false;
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

/**
 * Where something is dropped in the outline: onto a row (under it, last), or into the gap
 * after a row (`after`: its index; -1 for the gap above the first row) at a `depth`, which
 * is kept within what that gap allows.
 */
export type DropPlace = { onto: number } | { after: number; depth: number };

/** What shows where a drop would go: a line below (or above) a row, in at `depth`, or the row lit up. */
type Line = { id: string; edge: 'above' | 'below' | 'onto'; depth: number };

/**
 * The depths a gap between two rows allows (FDR-019): from that of the row below it (or the
 * top level, below the last row) to that of the row above it. Where the row below is the
 * first under the row above, only its depth.
 */
export function gapDepths(rows: { depth: number }[], after: number): [number, number] {
	const low = rows[after + 1]?.depth ?? 0;
	return [low, after < 0 ? low : Math.max(rows[after].depth, low)];
}

/**
 * Where a dragged item would go, dropped at `place` (FDR-016, FDR-019): under `parentId`,
 * right above `before` (`null`: after the last of its new siblings); `line` is what shows it.
 * `reparents` whether that changes its parent. Every gap between two rows is one place,
 * reached from the row above it or the row below it alike, so the line doesn't jump. Nothing
 * where it would stay where it is, or may not go: under itself, or at the top unless
 * `topLevel`.
 */
export function dropTarget<T extends { id: string; parentId: string | null }>(
	rows: Listed<T>[],
	dragged: T,
	place: DropPlace,
	topLevel: boolean
): { parentId: string | null; before: string | null; reparents: boolean; line: Line } | undefined {
	// nothing here yet: it goes in, at the top
	if (!rows.length)
		return topLevel
			? {
					parentId: null,
					before: null,
					reparents: true,
					line: { id: '', edge: 'above', depth: 0 }
				}
			: undefined;
	const id = (index: number) => rows[index].item.id;
	/** The row's parent in this list: the nearest row above it that is less deep. */
	const parentAt = (index: number) => {
		for (let above = index - 1; above >= 0; above--)
			if (rows[above].depth < rows[index].depth) return id(above);
		return null;
	};
	/** The next row with the same parent, if any. */
	const nextSibling = (index: number) => {
		for (let below = index + 1; below < rows.length; below++) {
			if (rows[below].depth < rows[index].depth) return null;
			if (rows[below].depth === rows[index].depth) return id(below);
		}
		return null;
	};

	const from = rows.findIndex(({ item }) => item.id === dragged.id);
	let end = from;
	while (from !== -1 && rows[end + 1]?.depth > rows[from].depth) end++;
	/** Whether a row is the dragged one, or under it. */
	const inside = (index: number) => from !== -1 && index >= from && index <= end;

	let target: { parentId: string | null; before: string | null; line: Line };
	if ('onto' in place) {
		if (!rows[place.onto] || inside(place.onto)) return undefined;
		const { item, depth } = rows[place.onto];
		target = {
			parentId: item.id,
			before: null,
			line: { id: item.id, edge: 'onto', depth }
		};
	} else {
		const { after } = place;
		if (after >= rows.length) return undefined;
		// within what it moves, but not at its end: it can't be put between its own rows
		if (inside(after) && after !== end) return undefined;
		const [low, high] = gapDepths(rows, after);
		const depth = Math.min(high, Math.max(low, place.depth));
		let parent = -1;
		for (let above = after; above >= 0 && depth > 0; above--)
			if (rows[above].depth === depth - 1) {
				parent = above;
				break;
			}
		if (parent !== -1 && inside(parent)) return undefined;
		let next = after + 1;
		while (next < rows.length && rows[next].depth > depth) next++;
		target = {
			parentId: parent === -1 ? null : id(parent),
			before: rows[next]?.depth === depth ? id(next) : null,
			line:
				after < 0 ? { id: id(0), edge: 'above', depth } : { id: id(after), edge: 'below', depth }
		};
	}

	if (target.parentId === null && !topLevel) return undefined;
	const reparents = from === -1 || target.parentId !== parentAt(from);
	if (!reparents && (target.before === dragged.id || target.before === nextSibling(from)))
		return undefined;
	return { ...target, reparents };
}

/** An item of the outline (FDR-019), as the navigation view sends it. */
export type OutlineEntry = {
	id: string;
	parentId: string | null;
	text: string;
	done: boolean;
	/** Whether a workspace is attached: the one with this item's ID. */
	workspace: boolean;
	/**
	 * The repository it belongs to: a workspace's own; a folder's at the top, where it has one
	 * (it is then shown in that repository's group).
	 */
	repoId: string | null;
};

/** What the outline needs to know of a workspace in use, to show it or leave it out. */
type Shown = { id: string; repoId: string; inactive?: boolean };

/** Archived workspace records keep their place for restoration, but leave the sidebar. */
const sidebarItems = <T extends OutlineEntry>(items: T[]) =>
	items.filter((item) => !item.workspace || !item.done);

/**
 * The rows the outline shows, top to bottom (FDR-019), each with how deep it is and how
 * many rows are under it. Leaves out, with what is under them: with `activeOnly`, the
 * inactive workspaces; with a `focus`, everything but that repository's
 * workspaces, what is above them and what is under them, its folders, and the folders of no
 * repository with nothing in them; and what is `folded` away. The
 * item on screen (`viewed`) and every workspace in use that
 * is not inactive stay, with what is above them.
 */
export function outlineRows<T extends OutlineEntry>(
	items: T[],
	workspaces: Shown[],
	{
		activeOnly = false,
		focus = null,
		folded = [],
		viewed = null
	}: {
		activeOnly?: boolean;
		focus?: string | null;
		folded?: readonly string[];
		viewed?: string | null;
	} = {}
): (Listed<T> & { under: number })[] {
	const byId = new Map(workspaces.map((workspace) => [workspace.id, workspace]));
	const itemById = new Map(items.map((entry) => [entry.id, entry]));
	const lineOfItem = (id: string | null) => lineOf(itemById, id);
	const hidden = (entry: T) => activeOnly && entry.workspace && !!byId.get(entry.id)?.inactive;
	const lineIds = (ids: (string | null)[]) =>
		new Set(ids.flatMap((id) => lineOfItem(id).map((entry) => entry.id)));
	/** What is on screen: it stays, whatever else is left out. */
	const pinned = lineIds([viewed]);
	/** The workspaces in use and not put aside: never hidden, by anything above them either. */
	const live = lineIds(
		items.filter((entry) => entry.workspace && !hidden(entry)).map(({ id }) => id)
	);

	let shown = items.filter(
		(entry) => pinned.has(entry.id) || live.has(entry.id) || !lineOfItem(entry.id).some(hidden)
	);
	if (focus) {
		// a repository with nothing to show shows nothing; one that is gone, everything
		const inRepo = new Set(
			items
				.filter((entry) => entry.workspace && byId.get(entry.id)?.repoId === focus)
				.map(({ id }) => id)
		);
		if (inRepo.size) {
			const above = new Set([...inRepo].flatMap((id) => lineOfItem(id).map((entry) => entry.id)));
			const under = (entry: T) => lineOfItem(entry.id).some(({ id }) => inRepo.has(id));
			/** The folders with a workspace in them, of any repository, at any depth. */
			const holding = lineIds(items.filter((entry) => entry.workspace).map(({ id }) => id));
			// a folder of this repository stays, and so does one in no repository with nothing in
			// it (a new one, say) where what it is under shows: else writing one shows nothing
			const folder = (entry: T) => {
				if (entry.workspace) return false;
				const line = lineOfItem(entry.id);
				const repoId = line.at(-1)?.repoId ?? null;
				if (repoId === focus) return true;
				return (
					repoId === null &&
					line.every(({ id }) => above.has(id) || pinned.has(id) || !holding.has(id))
				);
			};
			shown = shown.filter(
				(entry) => above.has(entry.id) || under(entry) || pinned.has(entry.id) || folder(entry)
			);
		}
	}
	return unfolded(nested(shown), folded);
}

/**
 * What shows zoomed into an item (FDR-019): everything under it, at any depth. Where the
 * item is gone (removed, or out of sight), the whole of `items`.
 */
export function zoomedInto<T extends OutlineEntry>(items: T[], zoom: string | null): T[] {
	if (!zoom || !items.some(({ id }) => id === zoom)) return items;
	const byId = new Map(items.map((item) => [item.id, item]));
	return items.filter((item) => lineOf(byId, item.parentId).some(({ id }) => id === zoom));
}

/**
 * The way down to what is zoomed into, for a breadcrumb: the items from the top of the
 * outline to it, itself last; a repository's group is the only step. Empty where it is gone.
 */
export function zoomTrail<T extends OutlineEntry>(
	items: T[],
	repos: { id: string; name: string }[],
	zoom: string | null
): { id: string; text: string }[] {
	if (!zoom) return [];
	const repo = repos.find(({ id }) => groupKey(id) === zoom);
	if (repo) return [{ id: zoom, text: repo.name }];
	return lineOf(new Map(sidebarItems(items).map((item) => [item.id, item])), zoom).reverse();
}

/** A list of the sidebar's rows, top to bottom: as `outlineRows` gives them. */
type Rows<T extends OutlineEntry> = ReturnType<typeof outlineRows<T>>;

/**
 * What the sidebar shows (FDR-019): at the top, the workspaces filed in no folder and the
 * folders that belong to a repository, each with what is under it, under their repository's
 * heading (`groups`, the repositories by name; within one, in their order in the outline);
 * below them, the folders across repositories, with what is in them (`rows`). A folder of a
 * repository that is gone is across them. A tree stays whole, so a child in another repository stays
 * under its parent. Zoomed in (`zoom`), ungrouped: into an item, only what is under it; into
 * a repository's group (its `groupKey`), only that group.
 */
export function sidebarRows<T extends OutlineEntry>(
	outline: T[],
	workspaces: Shown[],
	repos: { id: string; name: string }[],
	{ zoom = null, ...options }: Parameters<typeof outlineRows>[2] & { zoom?: string | null } = {}
): { groups: { repoId: string; rows: Rows<T> }[]; rows: Rows<T> } {
	const items = sidebarItems(outline);
	if (zoom && items.some(({ id }) => id === zoom))
		return { groups: [], rows: outlineRows(zoomedInto(items, zoom), workspaces, options) };
	const byId = new Map(items.map((item) => [item.id, item]));
	const names = new Map(repos.map((repo) => [repo.id, repo.name]));
	/** The repository whose group an item is in: that of the item at its top, where it has one. */
	const groupOf = (item: T) => {
		const repoId = lineOf(byId, item.id).at(-1)?.repoId;
		return repoId && names.has(repoId) ? repoId : undefined;
	};
	const groups = new Map<string, Rows<T>>();
	for (const row of outlineRows(items.filter(groupOf), workspaces, options)) {
		const repoId = groupOf(row.item)!;
		groups.set(repoId, [...(groups.get(repoId) ?? []), row]);
	}
	const zoomedGroup = repos.find(({ id }) => groupKey(id) === zoom);
	if (zoomedGroup) return { groups: [], rows: groups.get(zoomedGroup.id) ?? [] };
	const name = (repoId: string) => names.get(repoId) ?? repoId;
	return {
		groups: [...groups]
			.map(([repoId, rows]) => ({ repoId, rows }))
			.sort((a, b) =>
				name(a.repoId).localeCompare(name(b.repoId), undefined, { sensitivity: 'base' })
			),
		rows: outlineRows(
			items.filter((item) => !groupOf(item)),
			workspaces,
			options
		)
	};
}

/** What a repository's group is folded away by, in the list of what is folded. */
export const groupKey = (repoId: string) => `repo:${repoId}`;

/**
 * What removing a folder changes that the person agrees to first (FDR-019), shown or not:
 * the folders in it go with it, and its workspaces in use (`inUse`) move up to where it was.
 * `null` where there is nothing to ask: nothing is in it, or only archived workspaces, which
 * stay in the archive.
 */
export function removalNotice(
	items: OutlineEntry[],
	id: string,
	inUse: (id: string) => boolean
): string | null {
	const byId = new Map(items.map((item) => [item.id, item]));
	const under = items.filter(
		(item) => item.id !== id && lineOf(byId, item.id).some((above) => above.id === id)
	);
	const folders = under.filter((item) => !item.workspace).length;
	const working = under.filter((item) => item.workspace && inUse(item.id)).length;
	if (!folders && !working) return null;
	const removed =
		folders === 1
			? 'the folder in it is removed too'
			: folders
				? `the ${folders} folders in it are removed too`
				: '';
	const moved =
		working === 1
			? 'its workspace in use moves up to where it was'
			: working
				? `its ${working} workspaces in use move up to where it was`
				: '';
	const sentence = [removed, moved].filter(Boolean).join(', and ');
	return sentence[0].toUpperCase() + sentence.slice(1) + '.';
}
