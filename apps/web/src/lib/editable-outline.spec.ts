import { expect, test } from 'vitest';
import { outlineTree, type DropZone, type OutlineEntry } from './editable-outline.ts';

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
