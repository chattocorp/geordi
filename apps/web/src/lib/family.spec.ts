import { describe, expect, it } from 'vitest';
import {
	nested,
	nextUnread,
	sidebarRows,
	stepThrough,
	unfolded,
	isInactive,
	withAides
} from './family.ts';

const workspace = (id: string, repoId: string, parentId: string | null = null) => ({
	id,
	repoId,
	parentId
});
const ids = (listed: { item: { id: string } }[] | undefined) => listed?.map(({ item }) => item.id);

describe('isInactive', () => {
	const byId = new Map(
		[
			{ id: 'inactive', parentId: null, inactive: true },
			{ id: 'child', parentId: 'inactive' },
			{ id: 'grandchild', parentId: 'child' },
			{ id: 'archived', parentId: 'inactive', archivedAt: '2026-01-01' },
			{ id: 'orphan', parentId: 'archived' },
			{ id: 'active', parentId: null }
		].map((w) => [w.id, w])
	);

	it('counts what an inactive workspace started, at any depth, as inactive too', () => {
		expect(['inactive', 'child', 'grandchild'].map((id) => isInactive(byId, id))).toEqual([
			true,
			true,
			true
		]);
		expect(isInactive(byId, 'active')).toBe(false);
	});

	it('stops at an archived workspace, as at one gone', () => {
		expect(isInactive(byId, 'orphan')).toBe(false);
	});
});

describe('nested', () => {
	it('puts each item right after its parent, however deep, in the order given', () => {
		const rows = nested([
			workspace('grandchild', 'one', 'child'),
			workspace('other', 'one'),
			workspace('child', 'one', 'parent'),
			workspace('sibling', 'two', 'parent'),
			workspace('parent', 'one')
		]);
		expect(ids(rows)).toEqual(['other', 'parent', 'child', 'grandchild', 'sibling']);
		expect(rows[2].parent?.id).toBe('parent');
		expect(rows[0].parent).toBeNull();
		expect(rows.map(({ depth }) => depth)).toEqual([0, 0, 1, 2, 1]);
	});

	it('lists one whose parent is gone at the top, and a loop rather than losing it', () => {
		expect(ids(nested([workspace('orphan', 'one', 'gone')]))).toEqual(['orphan']);
		expect(ids(nested([workspace('a', 'one', 'b'), workspace('b', 'one', 'a')]))?.sort()).toEqual([
			'a',
			'b'
		]);
	});
});

describe('withAides', () => {
	const at = (id: string, worktreeId = id) => ({ id, worktreeId });

	it('gives each workspace the agents working in its directory, oldest first', () => {
		const sorted = withAides([at('second', 'work'), at('other'), at('first', 'work'), at('work')]);
		expect(sorted.map(({ workspace }) => workspace.id)).toEqual(['other', 'work']);
		expect(sorted[1].aides.map((aide) => aide.id)).toEqual(['first', 'second']);
		expect(sorted[0].aides).toEqual([]);
	});

	it('lets an agent stand for itself once the workspace it worked in is gone', () => {
		const sorted = withAides([at('left', 'archived')]);
		expect(sorted.map(({ workspace }) => workspace.id)).toEqual(['left']);
	});
});

describe('unfolded', () => {
	const rows = nested([
		workspace('parent', 'one'),
		workspace('child', 'one', 'parent'),
		workspace('grandchild', 'one', 'child'),
		workspace('sibling', 'one', 'parent'),
		workspace('other', 'one')
	]);

	it('counts what is under each row', () => {
		expect(unfolded(rows, []).map(({ under }) => under)).toEqual([3, 1, 0, 0, 0]);
	});

	it('hides what is under a folded workspace, however deep', () => {
		expect(ids(unfolded(rows, ['parent']))).toEqual(['parent', 'other']);
		expect(ids(unfolded(rows, ['child']))).toEqual(['parent', 'child', 'sibling', 'other']);
	});

	it('ignores a folded workspace with nothing under it', () => {
		expect(ids(unfolded(rows, ['other', 'grandchild']))).toEqual(ids(rows));
	});
});

describe('stepThrough', () => {
	const order = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];

	it('steps forward and back, round at the ends', () => {
		expect(stepThrough(order, 'b', 1)?.id).toBe('c');
		expect(stepThrough(order, 'c', 1)?.id).toBe('a');
		expect(stepThrough(order, 'a', -1)?.id).toBe('c');
	});

	it('starts at the first or last from outside the list', () => {
		expect(stepThrough(order, null, 1)?.id).toBe('a');
		expect(stepThrough(order, null, -1)?.id).toBe('c');
		expect(stepThrough([], null, 1)).toBeUndefined();
	});
});

describe('nextUnread', () => {
	const order = ['a', 'b', 'c', 'd'].map((id) => ({ id }));
	const unread = new Set(['a', 'd']);

	it('starts after the current row, skips read rows, and wraps', () => {
		expect(nextUnread(order, 'b', unread)?.id).toBe('d');
		expect(nextUnread(order, 'd', unread)?.id).toBe('a');
		expect(nextUnread(order, null, unread)?.id).toBe('a');
	});

	it('stays put when no other listed workspace is unread', () => {
		expect(nextUnread(order, 'a', new Set(['a', 'hidden']))).toBeUndefined();
		expect(nextUnread(order, null, new Set())).toBeUndefined();
	});
});

describe('sidebarRows', () => {
	const repos = [
		{ id: 'one', name: 'Zebra' },
		{ id: 'two', name: 'Apple' }
	];
	const workspaces = [
		workspace('child', 'two', 'lead'),
		workspace('independent', 'two', 'archived'),
		{ ...workspace('lead', 'one'), inactive: true },
		{ ...workspace('later', 'one'), inactive: true }
	];
	const rows = (options?: Parameters<typeof sidebarRows>[2]) =>
		sidebarRows(workspaces, repos, options).map(({ repoId, rows }) => [repoId, ids(rows)]);

	it('groups workspaces by repository name and keeps cross-repository delegations together', () => {
		expect(rows()).toEqual([
			['two', ['independent']],
			['one', ['lead', 'child', 'later']]
		]);
	});

	it('preserves delegation with an active child and keeps the workspace on screen visible', () => {
		expect(rows({ activeOnly: true })).toEqual([
			['two', ['independent']],
			['one', ['lead', 'child']]
		]);
		expect(rows({ activeOnly: true, viewed: 'later' })).toEqual(rows());
	});

	it('keeps ancestors and descendants of the selected repository’s workspaces', () => {
		expect(rows({ focus: 'one' })).toEqual([['one', ['lead', 'child', 'later']]]);
		expect(rows({ focus: 'two' })).toEqual([
			['two', ['independent']],
			['one', ['lead', 'child']]
		]);
	});

	it('skips folded children', () => {
		expect(rows({ folded: ['lead'] })).toEqual([
			['two', ['independent']],
			['one', ['lead', 'later']]
		]);
	});
});
