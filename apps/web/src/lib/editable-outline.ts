import * as v from 'valibot';

export type OutlineEntry = {
	id: string;
	parentId?: string;
	text: string;
	description?: string;
	checked: boolean;
};
export type OutlineList = { version: number; items: OutlineEntry[] };
export const emptyOutline: OutlineList = { version: 0, items: [] };
const id = v.pipe(v.string(), v.minLength(1));
const text = v.pipe(v.string(), v.minLength(1), v.maxLength(1000), v.regex(/^[^\r\n]*\S[^\r\n]*$/));
const description = v.optional(v.string());
const position = { parentId: v.optional(id), beforeId: v.optional(id) };
export const outlineInputs = {
	add: v.strictObject({ text, description, ...position }),
	edit: v.strictObject({
		id,
		text: v.optional(text),
		description,
		previous: v.optional(v.string()),
		previousDescription: v.optional(v.string())
	}),
	check: v.strictObject({ id, checked: v.boolean() }),
	move: v.strictObject({ id, ...position }),
	remove: v.strictObject({ id, subtree: v.optional(v.boolean()) })
};
export const outlineChange = v.variant('kind', [
	v.strictObject({ kind: v.literal('add'), ...outlineInputs.add.entries }),
	v.strictObject({ kind: v.literal('edit'), ...outlineInputs.edit.entries }),
	v.strictObject({ kind: v.literal('check'), ...outlineInputs.check.entries }),
	v.strictObject({ kind: v.literal('move'), ...outlineInputs.move.entries }),
	v.strictObject({ kind: v.literal('remove'), ...outlineInputs.remove.entries })
]);
export type OutlineChange = v.InferOutput<typeof outlineChange>;
export type SaveOutline = (change: OutlineChange) => Promise<OutlineList>;

export type OutlineEvent = OutlineChange & { id: string };

// Sibling order is the order in the array. Moving a row keeps its descendants attached.
export function applyOutline(list: OutlineList, change: OutlineEvent): OutlineList {
	const { items } = list;
	const byId = new Map(items.map((item) => [item.id, item]));
	const item = byId.get(change.id);
	if (change.kind !== 'add' && !item) throw new Error('This item no longer exists.');
	const next = (items: OutlineEntry[]) => ({ items, version: list.version + 1 });
	if (change.kind === 'edit' || change.kind === 'check') {
		const updated = { ...item! };
		if (change.kind === 'check') updated.checked = change.checked;
		else {
			if (change.text === undefined && change.description === undefined)
				throw new Error('Supply a title or a description.');
			if (
				(change.previous !== undefined && change.previous !== updated.text) ||
				(change.previousDescription !== undefined &&
					change.previousDescription !== (updated.description ?? ''))
			)
				throw new Error('This item changed. Cancel and reopen it to edit the latest text.');
			if (change.text !== undefined) updated.text = change.text.trim();
			if (change.description !== undefined) {
				const value = change.description.trim();
				if (value) updated.description = value;
				else delete updated.description;
			}
		}
		return next(items.map((row) => (row.id === change.id ? updated : row)));
	}
	if (change.kind === 'remove') {
		const children = Map.groupBy(items, (row) => row.parentId);
		if (children.has(change.id) && !change.subtree)
			throw new Error('This item has children. Specify subtree to remove them too.');
		const removed = new Set([change.id]);
		for (const id of removed) for (const child of children.get(id) ?? []) removed.add(child.id);
		return next(items.filter((row) => !removed.has(row.id)));
	}
	const { id, parentId, beforeId } = change;
	if (change.kind === 'add' && item) throw new Error('Duplicate item.');
	for (let parent = parentId; parent;) {
		if (parent === id) throw new Error('Cannot move an item under itself or its descendants.');
		const ancestor = byId.get(parent);
		if (!ancestor) throw new Error('Unknown parent item.');
		parent = ancestor.parentId;
	}
	const rows = items.filter((row) => row.id !== id);
	const index = beforeId
		? rows.findIndex((row) => row.id === beforeId && row.parentId === parentId)
		: rows.length;
	if (index < 0) throw new Error('The destination must be a sibling at the new level.');
	const row =
		change.kind === 'add'
			? {
					id,
					text: change.text.trim(),
					checked: false,
					...(change.description?.trim() && { description: change.description.trim() })
				}
			: item!;
	rows.splice(index, 0, { ...row, parentId });
	return next(rows);
}

export type Position = { parentId?: string; beforeId?: string };
export type DropZone = 'before' | 'after' | 'inside';

/** The items that are not completed, and the one in use (`keep`) with the items it is under. */
export function openItems(items: OutlineEntry[], keep?: string): OutlineEntry[] {
	const { byId, isCompleted, isWithin } = outlineTree(items);
	const kept = keep ? byId.get(keep) : undefined;
	return items.filter((item) => !isCompleted(item) || (kept && isWithin(kept, item.id)));
}

export function outlineTree(items: OutlineEntry[]) {
	const children = Map.groupBy(items, (item) => item.parentId);
	const byId = new Map(items.map((item) => [item.id, item]));
	function after(item: OutlineEntry): Position {
		const siblings = children.get(item.parentId) ?? [];
		const index = siblings.findIndex((row) => row.id === item.id);
		return { parentId: item.parentId, beforeId: siblings[index + 1]?.id };
	}
	function indent(position: Position, out: boolean): Position | undefined {
		const { parentId, beforeId } = position;
		if (out) {
			const parent = parentId && byId.get(parentId);
			return parent ? after(parent) : undefined;
		}
		const siblings = children.get(parentId) ?? [];
		const index = beforeId ? siblings.findIndex((row) => row.id === beforeId) : siblings.length;
		if (index > 0) return { parentId: siblings[index - 1].id };
	}
	// A draft occupies the gap just before beforeId, or the end of the list.
	function moveTarget(row: Position & { id?: string }, direction: string) {
		const { id, parentId } = row;
		const beforeId = id ?? row.beforeId;
		if (direction === 'in' || direction === 'out')
			return indent({ parentId, beforeId }, direction === 'out');
		const siblings = children.get(parentId) ?? [];
		const index = beforeId ? siblings.findIndex((item) => item.id === beforeId) : siblings.length;
		if (index < 0) return;
		if (direction === 'up')
			return index > 0 ? { parentId, beforeId: siblings[index - 1].id } : undefined;
		const next = siblings[index + (id ? 1 : 0)];
		return next ? after(next) : undefined;
	}
	/** Where the focus goes from a row that may be gone, best first. Undefined is the top. */
	function nearby(id?: string): (string | undefined)[] {
		const item = id ? byId.get(id) : undefined;
		if (!item) return [id, undefined];
		const siblings = (children.get(item.parentId) ?? []).map((row) => row.id);
		const index = siblings.indexOf(item.id);
		return [
			item.id,
			...siblings.slice(index + 1),
			...siblings.slice(0, index).reverse(),
			...(item.parentId ? nearby(item.parentId) : [undefined])
		];
	}
	/** Whether an item is under a checked one, which completes it whatever its own state. */
	function isImplied(item: OutlineEntry): boolean {
		const parent = item.parentId && byId.get(item.parentId);
		return !!parent && isCompleted(parent);
	}
	const isCompleted = (item: OutlineEntry) => item.checked || isImplied(item);
	/** Whether a row is the one with this ID, or below it. */
	function isWithin(item: OutlineEntry, id: string): boolean {
		if (item.id === id) return true;
		const parent = item.parentId && byId.get(item.parentId);
		return !!parent && isWithin(parent, id);
	}
	/** Where dropping a row on another leads, if it may go there and would move at all. */
	function dropTarget(id: string, onto: OutlineEntry, zone: DropZone): Position | undefined {
		if (isWithin(onto, id)) return;
		if (zone === 'inside') return { parentId: onto.id };
		if (zone === 'before') return { parentId: onto.parentId, beforeId: onto.id };
		const target = after(onto);
		return target.beforeId === id ? undefined : target;
	}
	return {
		children,
		byId,
		after,
		indent,
		moveTarget,
		nearby,
		isImplied,
		isCompleted,
		isWithin,
		dropTarget
	};
}
