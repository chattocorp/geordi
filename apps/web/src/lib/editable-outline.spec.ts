import { expect, test } from 'vitest';
import { openItems, outlineTree, type DropZone, type OutlineEntry } from './editable-outline.ts';

const entry = (id: string, parentId?: string): OutlineEntry => ({
	id,
	parentId,
	text: id,
	checked: false
});
const { byId, isWithin, dropTarget } = outlineTree([
	entry('a'),
	entry('a1', 'a'),
	entry('a1x', 'a1'),
	entry('a2', 'a'),
	entry('b'),
	entry('c')
]);
const drop = (id: string, onto: string, zone: DropZone) => dropTarget(id, byId.get(onto)!, zone);

test('knows what is within a row', () => {
	expect(isWithin(byId.get('a')!, 'a')).toBe(true);
	expect(isWithin(byId.get('a1x')!, 'a')).toBe(true);
	expect(isWithin(byId.get('a')!, 'a1x')).toBe(false);
	expect(isWithin(byId.get('b')!, 'a')).toBe(false);
});

test('drops a row before, after or inside another', () => {
	expect(drop('c', 'a1', 'before')).toEqual({ parentId: 'a', beforeId: 'a1' });
	expect(drop('c', 'a1', 'after')).toEqual({ parentId: 'a', beforeId: 'a2' });
	expect(drop('c', 'a2', 'after')).toEqual({ parentId: 'a', beforeId: undefined });
	expect(drop('c', 'a1', 'inside')).toEqual({ parentId: 'a1' });
	expect(drop('a1x', 'a', 'inside')).toEqual({ parentId: 'a' });
});

test('refuses to drop a row on itself or below itself', () => {
	for (const zone of ['before', 'after', 'inside'] as const) {
		expect(drop('a', 'a', zone)).toBeUndefined();
		expect(drop('a', 'a1x', zone)).toBeUndefined();
	}
});

test('leaves a row dropped just after the one above it where it is', () => {
	expect(drop('b', 'a', 'after')).toBeUndefined();
	expect(drop('a2', 'a1', 'after')).toBeUndefined();
});

const checked = (id: string, parentId?: string) => ({ ...entry(id, parentId), checked: true });
const ids = (items: OutlineEntry[]) => items.map(({ id }) => id);

test('leaves out completed branches, never open work', () => {
	const items = [
		checked('done'),
		checked('done1', 'done'),
		checked('parent'),
		checked('parent1', 'parent'),
		checked('parent2', 'parent'),
		entry('deep', 'parent2'),
		entry('open'),
		checked('open1', 'open')
	];
	expect(ids(openItems(items))).toEqual(['parent', 'parent2', 'deep', 'open']);
	expect(ids(openItems(items, 'done1'))).toEqual([
		'done',
		'done1',
		'parent',
		'parent2',
		'deep',
		'open'
	]);
	expect(openItems([checked('a')])).toEqual([]);
});

test('moves past hidden rows and never under one', () => {
	const tree = outlineTree(
		openItems([entry('a'), checked('x'), entry('b'), checked('y'), entry('c')])
	);
	const b = tree.byId.get('b')!;
	expect(tree.moveTarget(b, 'up')).toEqual({ parentId: undefined, beforeId: 'a' });
	expect(tree.moveTarget(b, 'down')).toEqual({ parentId: undefined, beforeId: undefined });
	expect(tree.moveTarget(b, 'in')).toEqual({ parentId: 'a' });
	expect(tree.after(tree.byId.get('a')!)).toEqual({ parentId: undefined, beforeId: 'b' });
	expect(tree.dropTarget('b', tree.byId.get('a')!, 'after')).toBeUndefined();
});

test('looks for the focus below, above, then around the parent', () => {
	const { nearby } = outlineTree([
		entry('a'),
		entry('b'),
		entry('b1', 'b'),
		entry('b2', 'b'),
		entry('b3', 'b'),
		entry('c')
	]);
	expect(nearby('b2')).toEqual(['b2', 'b3', 'b1', 'b', 'c', 'a', undefined]);
	expect(nearby('gone')).toEqual(['gone', undefined]);
	expect(nearby()).toEqual([undefined, undefined]);
});
