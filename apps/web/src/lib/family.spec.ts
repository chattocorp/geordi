import { describe, expect, it } from 'vitest';
import {
	dropTarget,
	gapDepths,
	nested,
	nextUnread,
	outlineRows,
	removalNotice,
	sidebarRows,
	stepThrough,
	unfolded,
	zoomedInto,
	zoomTrail,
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

describe('outlineRows', () => {
	const item = (id: string, parentId: string | null = null, done = false, workspace = false) => ({
		id,
		parentId,
		text: id,
		done,
		workspace,
		repoId: null as string | null
	});
	const items = [
		item('release'),
		item('bump', 'release', false, true),
		item('detail', 'bump'),
		item('ticked', 'bump', true),
		item('quiet', 'release', false, true),
		item('under-quiet', 'quiet'),
		item('elsewhere', null, false, true)
	];
	const workspaces = [
		{ id: 'bump', repoId: 'geordi' },
		{ id: 'quiet', repoId: 'geordi', inactive: true },
		{ id: 'elsewhere', repoId: 'sample' }
	];
	const shown = (options: Parameters<typeof outlineRows>[2]) =>
		ids(outlineRows(items, workspaces, options));

	it('shows every item, each under its parent', () => {
		expect(shown({})).toEqual([
			'release',
			'bump',
			'detail',
			'ticked',
			'quiet',
			'under-quiet',
			'elsewhere'
		]);
	});

	it('leaves out inactive workspaces, with what is under them, unless on screen; never ticked items', () => {
		// what is ticked off stays, crossed out
		expect(shown({ activeOnly: true })).toEqual([
			'release',
			'bump',
			'detail',
			'ticked',
			'elsewhere'
		]);
		expect(shown({ activeOnly: true, viewed: 'under-quiet' })).toEqual([
			'release',
			'bump',
			'detail',
			'ticked',
			'quiet',
			'under-quiet',
			'elsewhere'
		]);
	});

	it('shows a repository’s workspaces, what is above them and what is under them', () => {
		expect(shown({ focus: 'sample' })).toEqual(['elsewhere']);
		expect(shown({ focus: 'geordi' })).toEqual([
			'release',
			'bump',
			'detail',
			'ticked',
			'quiet',
			'under-quiet'
		]);
		// a repository with nothing shows everything
		expect(shown({ focus: 'gone' })).toHaveLength(items.length);
	});

	it('keeps empty folders and the repository’s own while a repository is shown alone', () => {
		const folder = (id: string, parentId: string | null = null, repoId: string | null = null) => ({
			...item(id, parentId),
			repoId
		});
		const all = [
			...items,
			// new, with nothing in them: at the top, in a folder that shows, and in one that doesn't
			folder('new'),
			folder('new-in-release', 'release'),
			folder('others'),
			item('other-work', 'others', false, true),
			folder('new-in-others', 'others'),
			// folders of repositories, with nothing in them
			folder('samples', null, 'sample'),
			folder('sample-plans', 'samples'),
			folder('geordis', null, 'geordi')
		];
		const allWorkspaces = [...workspaces, { id: 'other-work', repoId: 'other' }];
		const kept = (focus: string) => ids(outlineRows(all, allWorkspaces, { focus }));
		expect(kept('sample')).toEqual(['elsewhere', 'new', 'samples', 'sample-plans']);
		expect(kept('geordi')).toEqual([
			'release',
			'bump',
			'detail',
			'ticked',
			'quiet',
			'under-quiet',
			'new-in-release',
			'new',
			'geordis'
		]);
	});

	it('folds', () => {
		expect(shown({ folded: ['bump'] })).not.toContain('detail');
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

describe('dropTarget', () => {
	// 0 parent, 1 child, 2 grandchild, 3 sibling, 4 third, 5 other
	const all = [
		workspace('parent', 'one'),
		workspace('child', 'one', 'parent'),
		workspace('grandchild', 'one', 'child'),
		workspace('sibling', 'one', 'parent'),
		workspace('third', 'one', 'parent'),
		workspace('other', 'one')
	];
	const rows = nested(all);
	const at = (index: number) => all.find(({ id }) => id === rows[index].item.id)!;
	const gap = (from: number, after: number, depth: number, top = true) => {
		const target = dropTarget(rows, at(from), { after, depth }, top);
		return target && [target.parentId, target.before, target.reparents];
	};
	const onto = (from: number, row: number) => {
		const target = dropTarget(rows, at(from), { onto: row }, true);
		return target && [target.parentId, target.before, target.reparents];
	};

	it('takes anything into an empty list, at the top, where the top is allowed', () => {
		const empty = (top: boolean) => dropTarget([], at(0), { after: -1, depth: 0 }, top)?.parentId;
		expect(empty(true)).toBeNull();
		expect(empty(false)).toBeUndefined();
	});

	it('knows the depths each gap allows', () => {
		expect(gapDepths(rows, -1)).toEqual([0, 0]);
		expect(gapDepths(rows, 0)).toEqual([1, 1]); // above the first child: only under it
		expect(gapDepths(rows, 2)).toEqual([1, 2]);
		expect(gapDepths(rows, 4)).toEqual([0, 1]);
		expect(gapDepths(rows, 5)).toEqual([0, 0]);
	});

	it('moves a workspace among its siblings', () => {
		expect(gap(4, 0, 1)).toEqual(['parent', 'child', false]);
		expect(gap(1, 3, 1)).toEqual(['parent', 'third', false]);
	});

	it('takes the depth the pointer asks for, within what the gap allows', () => {
		expect(gap(5, 2, 2)).toEqual(['child', null, true]);
		expect(gap(5, 2, 1)).toEqual(['parent', 'sibling', true]);
		expect(gap(5, 2, 0)).toEqual(['parent', 'sibling', true]);
		expect(gap(1, 4, 9)).toEqual(['parent', null, false]);
		expect(gap(1, 4, 0)).toEqual([null, 'other', true]);
		expect(gap(1, 5, 4)).toEqual([null, null, true]);
	});

	it('shows one line for a gap, in at the depth it drops at', () => {
		expect(dropTarget(rows, at(5), { after: 2, depth: 1 }, true)?.line).toEqual({
			id: 'grandchild',
			edge: 'below',
			depth: 1
		});
		expect(dropTarget(rows, at(5), { after: -1, depth: 3 }, true)?.line).toEqual({
			id: 'parent',
			edge: 'above',
			depth: 0
		});
	});

	it('nests it under the row it is dropped onto, as the last child', () => {
		expect(onto(5, 3)).toEqual(['sibling', null, true]);
		expect(onto(4, 1)).toEqual(['child', null, true]);
	});

	it('moves a row up a level from below its own last row', () => {
		expect(gap(2, 2, 1)).toEqual(['parent', 'sibling', true]);
	});

	it('keeps it at the top only where that is allowed', () => {
		expect(gap(1, 4, 0, false)).toBeUndefined();
		expect(onto(1, 3)).toEqual(['sibling', null, true]);
	});

	it('never puts it under itself', () => {
		expect(onto(1, 1)).toBeUndefined();
		expect(onto(1, 2)).toBeUndefined();
		expect(gap(0, 1, 1)).toBeUndefined();
		expect(gap(1, 2, 2)).toBeUndefined();
	});

	it('says nothing where the row would stay', () => {
		expect(gap(1, 0, 1)).toBeUndefined();
		expect(gap(4, 4, 1)).toBeUndefined();
		expect(onto(4, 0)).toBeUndefined();
		expect(gap(5, 5, 0)).toBeUndefined();
	});

	it('takes a workspace from elsewhere', () => {
		const stranger = workspace('stranger', 'two');
		expect(dropTarget(rows, stranger, { onto: 5 }, false)).toMatchObject({
			parentId: 'other',
			reparents: true
		});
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

describe('zooming', () => {
	const item = (id: string, parentId: string | null, workspace = false) => ({
		id,
		parentId,
		text: id,
		done: false,
		workspace,
		repoId: null as string | null
	});
	const items = [
		item('release', null),
		item('lead', 'release', true),
		item('step', 'lead'),
		item('detail', 'step'),
		item('child', 'step', true),
		item('elsewhere', null)
	];
	const repos = [{ id: 'geordi', name: 'Geordi' }];
	const ids = (list: { id: string }[]) => list.map(({ id }) => id);

	it('shows everything under the item zoomed into, workspaces and all', () => {
		expect(ids(zoomedInto(items, 'lead'))).toEqual(['step', 'detail', 'child']);
		expect(ids(zoomedInto(items, 'detail'))).toEqual([]);
	});

	it('shows everything when not zoomed, or zoomed into what is gone', () => {
		expect(zoomedInto(items, null)).toBe(items);
		expect(zoomedInto(items, 'gone')).toBe(items);
	});

	it('leads down to it from the top', () => {
		expect(ids(zoomTrail(items, repos, 'step'))).toEqual(['release', 'lead', 'step']);
		// a repository's group is one step, named after the repository
		expect(zoomTrail(items, repos, 'repo:geordi')).toEqual([{ id: 'repo:geordi', text: 'Geordi' }]);
		// gone: nothing to lead down
		expect(zoomTrail(items, repos, 'gone')).toEqual([]);
		expect(zoomTrail(items, repos, 'repo:gone')).toEqual([]);
		expect(zoomTrail(items, repos, null)).toEqual([]);
	});
});

describe('sidebarRows', () => {
	/** An item: a workspace's in `repoId`, or a folder (`repoId`: its repository, if any). */
	const item = (
		id: string,
		parentId: string | null = null,
		repoId: string | null = null,
		workspace = true
	) => ({ id, parentId, text: id, done: false, workspace, repoId });
	const folder = (id: string, parentId: string | null = null, repoId: string | null = null) =>
		item(id, parentId, repoId, false);
	// a folder with a workspace in it; a lead filed nowhere, whose child works in sample
	const items = [
		folder('folder'),
		item('filed', 'folder', 'geordi'),
		item('lead', null, 'geordi'),
		item('child', 'lead', 'sample'),
		item('loose', null, 'sample'),
		item('other', null, 'geordi')
	];
	const workspaces = [
		{ id: 'filed', repoId: 'geordi' },
		{ id: 'lead', repoId: 'geordi' },
		{ id: 'child', repoId: 'sample' },
		{ id: 'loose', repoId: 'sample' },
		{ id: 'other', repoId: 'geordi' }
	];
	const repos = [
		{ id: 'sample', name: 'sample-project' },
		{ id: 'geordi', name: 'Geordi' }
	];
	const rowsOf = (rows: { item: { id: string }; depth: number }[]) =>
		rows.map(({ item, depth }) => `${item.id}@${depth}`);
	const shown = (options: Parameters<typeof sidebarRows>[3] = {}) => {
		const { groups, rows } = sidebarRows(items, workspaces, repos, options);
		return {
			groups: groups.map(({ repoId, rows }) => [repoId, rowsOf(rows)]),
			rows: rowsOf(rows)
		};
	};

	it('groups what is in no folder by repository, by name, above the folders', () => {
		expect(shown()).toEqual({
			groups: [
				['geordi', ['lead@0', 'child@1', 'other@0']],
				['sample', ['loose@0']]
			],
			rows: ['folder@0', 'filed@1']
		});
	});

	it('folds what is under a workspace', () => {
		expect(shown({ folded: ['lead'] }).groups[0]).toEqual(['geordi', ['lead@0', 'other@0']]);
	});

	it('leaves archived workspaces out in either mode, even when one is open', () => {
		const outline = [
			folder('sessions'),
			{ ...item('archived', 'sessions', 'geordi'), done: true },
			{ ...item('archived-child', 'archived', 'geordi'), done: true },
			item('carries-on', 'archived', 'sample'),
			item('inactive', 'sessions', 'geordi')
		];
		const workspaces = [
			{ id: 'carries-on', repoId: 'sample' },
			{ id: 'inactive', repoId: 'geordi', inactive: true }
		];

		for (const activeOnly of [true, false]) {
			const { groups, rows } = sidebarRows(outline, workspaces, repos, {
				activeOnly,
				viewed: 'archived',
				zoom: 'archived'
			});
			expect(groups.map(({ repoId, rows }) => [repoId, rowsOf(rows)])).toEqual([
				['sample', ['carries-on@0']]
			]);
			expect(rowsOf(rows)).toEqual(activeOnly ? ['sessions@0'] : ['sessions@0', 'inactive@1']);
		}
		expect(zoomTrail(outline, repos, 'archived')).toEqual([]);
	});

	it('puts a folder at the top in its repository, and one of a repository that is gone below', () => {
		const { groups, rows } = sidebarRows(
			[
				...items,
				folder('plans', null, 'sample'),
				folder('plan', 'plans'),
				folder('stale', null, 'gone')
			],
			workspaces,
			repos
		);
		expect(rowsOf(groups[1].rows)).toEqual(['loose@0', 'plans@0', 'plan@1']);
		expect(rowsOf(rows)).toEqual(['folder@0', 'filed@1', 'stale@0']);
	});

	it('shows only what is under the item zoomed into, ungrouped', () => {
		expect(shown({ zoom: 'folder' })).toEqual({ groups: [], rows: ['filed@0'] });
		// a workspace's too
		expect(shown({ zoom: 'lead' })).toEqual({ groups: [], rows: ['child@0'] });
	});

	it('shows only the repository’s group zoomed into, ungrouped', () => {
		expect(shown({ zoom: 'repo:geordi' })).toEqual({
			groups: [],
			rows: ['lead@0', 'child@1', 'other@0']
		});
		// a repository that is gone: everything, as when not zoomed
		expect(shown({ zoom: 'repo:gone' })).toEqual(shown());
	});
});

describe('removalNotice', () => {
	const item = (id: string, parentId: string | null, workspace = false) => ({
		id,
		parentId,
		text: id,
		done: false,
		workspace,
		repoId: null
	});
	const items = [
		item('empty', null),
		item('records', null),
		item('archived', 'records', true),
		item('space', null),
		item('ideas', 'space'),
		item('more', 'space'),
		item('kept', 'ideas', true),
		item('lone', null),
		item('only', 'lone', true)
	];
	const notice = (id: string) => removalNotice(items, id, (id) => id !== 'archived');

	it('asks nothing for a folder with nothing in it, or only archived workspaces', () => {
		expect(notice('empty')).toBeNull();
		expect(notice('records')).toBeNull();
	});

	it('says which folders go and which workspaces in use move up, nested ones too', () => {
		expect(notice('space')).toBe(
			'The 2 folders in it are removed too, and its workspace in use moves up to where it was.'
		);
		expect(notice('ideas')).toBe('Its workspace in use moves up to where it was.');
		expect(notice('lone')).toBe('Its workspace in use moves up to where it was.');
	});
});
