import * as v from 'valibot';

export type Todo = {
	id: string;
	parentId?: string;
	text: string;
	description?: string;
	checked: boolean;
};
export type TodoList = { version: number; items: Todo[] };
export const emptyTodos: TodoList = { version: 0, items: [] };
const id = v.pipe(v.string(), v.minLength(1));
const text = v.pipe(v.string(), v.minLength(1), v.maxLength(1000), v.regex(/^[^\r\n]*\S[^\r\n]*$/));
const description = v.optional(v.string());
const position = { parentId: v.optional(id), beforeId: v.optional(id) };
export const todoInputs = {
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
export const todoChange = v.variant('kind', [
	v.strictObject({ kind: v.literal('add'), ...todoInputs.add.entries }),
	v.strictObject({ kind: v.literal('edit'), ...todoInputs.edit.entries }),
	v.strictObject({ kind: v.literal('check'), ...todoInputs.check.entries }),
	v.strictObject({ kind: v.literal('move'), ...todoInputs.move.entries }),
	v.strictObject({ kind: v.literal('remove'), ...todoInputs.remove.entries })
]);
export type TodoChange = v.InferOutput<typeof todoChange>;
export type TodoEvent = TodoChange & { id: string };
export type SaveTodo = (change: TodoChange) => Promise<TodoList>;

// Sibling order is the order in the array. Moving a row keeps its descendants attached.
export function applyTodo(list: TodoList, change: TodoEvent): TodoList {
	const { items } = list;
	const byId = new Map(items.map((item) => [item.id, item]));
	const item = byId.get(change.id);
	if (change.kind !== 'add' && !item) throw new Error('This todo no longer exists.');
	const next = (items: Todo[]) => ({ items, version: list.version + 1 });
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
				throw new Error('This todo changed. Cancel and reopen it to edit the latest text.');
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
			throw new Error('This todo has children. Specify subtree to remove them too.');
		const removed = new Set([change.id]);
		for (const id of removed) for (const child of children.get(id) ?? []) removed.add(child.id);
		return next(items.filter((row) => !removed.has(row.id)));
	}
	const { id, parentId, beforeId } = change;
	if (change.kind === 'add' && item) throw new Error('Duplicate todo.');
	for (let parent = parentId; parent;) {
		if (parent === id) throw new Error('Cannot move a todo under itself or its descendants.');
		const ancestor = byId.get(parent);
		if (!ancestor) throw new Error('Unknown parent todo.');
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
