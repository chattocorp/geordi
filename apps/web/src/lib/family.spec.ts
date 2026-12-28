import { describe, expect, it } from 'vitest';
import {
	goalOrder,
	goalsOf,
	stackRails,
	type SidebarPull,
	moveSidebarRepo,
	moveSidebarWorkspace,
	nested,
	nextUnread,
	sidebarRows,
	stepThrough,
	unfolded,
	effectiveSnooze,
	withAides
} from './family.ts';

const workspace = (id: string, repoId: string, parentId: string | null = null) => ({
	id,
	repoId,
	parentId
});
const ids = (listed: { item: { id: string } }[] | undefined) => listed?.map(({ item }) => item.id);

describe('effectiveSnooze', () => {
	const byId = new Map(
		[
			{ id: 'root', parentId: null, snoozedUntil: 2000 },
			{ id: 'child', parentId: 'root', snoozedUntil: 3000 },
			{ id: 'grandchild', parentId: 'child' },
			{ id: 'forever', parentId: 'root', snoozedUntil: 'indefinitely' as const },
			{ id: 'archived', parentId: 'root', archivedAt: '2026-01-01' },
			{ id: 'orphan', parentId: 'archived' }
		].map((w) => [w.id, w])
	);

	it('uses the last deadline in the chain, including indefinite snoozes', () => {
		expect(effectiveSnooze(byId, 'grandchild', 1000)).toBe(3000);
		expect(effectiveSnooze(byId, 'grandchild', 2000)).toBe(3000);
		expect(effectiveSnooze(byId, 'grandchild', 3000)).toBeNull();
		expect(effectiveSnooze(byId, 'forever', 9000)).toBe('indefinitely');
	});

	it('stops at an archived workspace', () => {
		expect(effectiveSnooze(byId, 'orphan', 1000)).toBeNull();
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
		{ ...workspace('lead', 'one'), snoozedUntil: 'indefinitely' as const },
		{ ...workspace('later', 'one'), snoozedUntil: 'indefinitely' as const }
	];
	const rows = (options?: Parameters<typeof sidebarRows>[2]) =>
		sidebarRows(workspaces, repos, options).map(({ repoId, rows }) => [repoId, ids(rows)]);

	it('groups workspaces by repository name and keeps cross-repository delegations together', () => {
		expect(rows()).toEqual([
			['two', ['independent']],
			['one', ['lead', 'child', 'later']]
		]);
	});

	it('moves whole repository groups and keeps hidden repositories in the saved order', () => {
		const all = [...repos, { id: 'hidden', name: 'Banana' }];
		const repoOrder = moveSidebarRepo(all, [], 'one', 'two', false);
		expect(repoOrder).toEqual(['one', 'two', 'hidden']);
		expect(rows({ repoOrder })).toEqual([
			['one', ['lead', 'child', 'later']],
			['two', ['independent']]
		]);
		expect(moveSidebarRepo(all, repoOrder, 'one', 'hidden', true)).toEqual([
			'two',
			'hidden',
			'one'
		]);
	});

	it('preserves delegation with an active child and keeps the workspace on screen visible', () => {
		expect(rows({ showSnoozed: false })).toEqual([
			['two', ['independent']],
			['one', ['lead', 'child']]
		]);
		expect(rows({ showSnoozed: false, viewed: 'later' })).toEqual(rows());
	});

	it('keeps ancestors and descendants of the selected repository’s workspaces', () => {
		expect(rows({ focus: 'one' })).toEqual([['one', ['lead', 'child', 'later']]]);
		expect(rows({ focus: 'two' })).toEqual([
			['two', ['independent']],
			['one', ['lead', 'child']]
		]);
	});

	it('keeps an empty repository focused until the repository is removed', () => {
		const other = [workspace('other', 'two')];
		expect(sidebarRows(other, repos, { focus: 'one' })).toEqual([]);
		expect(sidebarRows(other, [repos[1]], { focus: 'one' })).toEqual(sidebarRows(other, repos));
	});

	it('skips folded children', () => {
		expect(rows({ folded: ['lead'] })).toEqual([
			['two', ['independent']],
			['one', ['lead', 'later']]
		]);
	});

	it('keeps new workspaces first and carries descendants with a reordered sibling', () => {
		const order = moveSidebarWorkspace(workspaces, [], 'later', 'lead', false);
		const groups = sidebarRows([workspace('new', 'one'), ...workspaces], repos, { order });
		expect(groups.map(({ rows }) => ids(rows))).toEqual([
			['independent'],
			['new', 'later', 'lead', 'child']
		]);
	});

	it('uses replayed positions until a sibling group has been reordered in this browser', () => {
		const entries = [
			{ ...workspace('a', 'one'), sidebarPosition: 2 },
			{ ...workspace('b', 'one'), sidebarPosition: 0 },
			{ ...workspace('c', 'one'), sidebarPosition: 1 }
		];
		const shown = (order?: string[]) => ids(sidebarRows(entries, repos, { order })[0].rows);
		expect(shown()).toEqual(['b', 'c', 'a']);
		const order = moveSidebarWorkspace(entries, [], 'c', 'b', false);
		expect(shown(order)).toEqual(['c', 'b', 'a']);
	});

	it('reorders delegated siblings with different repositories and includes hidden siblings', () => {
		const entries = [
			...workspaces,
			{ ...workspace('snoozed', 'two', 'lead'), snoozedUntil: 'indefinitely' as const },
			workspace('another-child', 'one', 'lead')
		];
		const order = moveSidebarWorkspace(entries, [], 'another-child', 'child', false);
		expect(order).toEqual(['another-child', 'child', 'snoozed']);
		expect(moveSidebarWorkspace(entries, order, 'child', 'another-child', true)).toBe(order);
		expect(moveSidebarWorkspace(entries, order, 'child', 'lead', false)).toBe(order);
		expect(moveSidebarWorkspace(entries, order, 'later', 'independent', true)).toBe(order);
	});
});

describe('goalsOf', () => {
	const pull = (number: string, branch: string, base: string, rest = {}) => ({
		number,
		url: null,
		title: `Pull ${number}`,
		state: 'open' as 'open' | 'merged',
		branch,
		base,
		...rest
	});
	type Item = { id: string; repoId: string; parentId: string | null; pull?: SidebarPull };
	const item = (id: string, parentId: string | null, pull?: SidebarPull) =>
		({ id, repoId: 'r', parentId, ...(pull && { pull }) }) satisfies Item;
	const work = (items: Item[]) =>
		goalsOf(nested(items)).map(({ goal, work }) => [
			goal.id,
			work.map(({ pull, workspace }) => `${pull ? `#${pull.number}` : 'draft'}@${workspace.id}`)
		]);

	it('visits the goal once and skips its stack only when folded', () => {
		const goal = item('plan', null, pull('14', 'base', 'main'));
		const child = item('backend', 'plan', pull('16', 'backend', 'base'));
		const other = item('docs', null);
		const goals = goalsOf(nested([goal, child, other]));
		expect(goalOrder(goals)).toEqual([goal, child, other]);
		expect(goalOrder(goals, ['plan'])).toEqual([goal, other]);
	});

	it('lists a goal’s workspaces flat under it, as their pull requests, a stack bottom first', () => {
		expect(
			work([
				item('plan', null, pull('14', 'base', 'main')),
				item('backend', 'plan', pull('16', 'backend', 'base')),
				item('frontend', 'backend', pull('17', 'frontend', 'backend')),
				item('docs', 'plan', pull('20', 'docs', 'main')),
				item('spike', 'frontend')
			])
		).toEqual([['plan', ['#14@plan', '#16@backend', '#17@frontend', '#20@docs', 'draft@spike']]]);
	});

	it('lists merged pull requests on their own first, as they landed', () => {
		const merged = (number: string, branch: string, mergedAt: string) =>
			pull(number, branch, 'main', { state: 'merged', mergedAt });
		expect(
			work([
				item('plan', null),
				// #17 was opened first and merged last
				item('later', 'plan', merged('19', 'later', '2026-12-07T12:00:00Z')),
				item('slow', 'plan', merged('17', 'slow', '2026-12-07T13:00:00Z')),
				item('clock', 'plan', merged('18', 'clock', '2026-12-07T11:00:00Z')),
				item('pills', 'plan', pull('21', 'pills', 'main')),
				item('base', 'plan', pull('20', 'base', 'main')),
				item('top', 'plan', pull('22', 'top', 'base'))
			])
		).toEqual([
			['plan', ['#18@clock', '#19@later', '#17@slow', '#20@base', '#22@top', '#21@pills']]
		]);
	});

	it('keeps each branch together before the next sibling and independent pulls', () => {
		expect(
			work([
				item('plan', null, pull('10', 'base', 'main')),
				item('settings', 'plan', pull('12', 'settings', 'base')),
				item('backend', 'plan', pull('11', 'backend', 'base')),
				item('api', 'plan', pull('13', 'api', 'backend')),
				item('docs', 'plan', pull('20', 'docs', 'main'))
			])
		).toEqual([['plan', ['#10@plan', '#11@backend', '#13@api', '#12@settings', '#20@docs']]]);
	});

	it('links all branches of a stack in the same repository and follows a changed base', () => {
		const links = (base: string) => {
			const [{ work }] = goalsOf(
				nested([
					item('plan', null, pull('10', 'base', 'main')),
					item('backend', 'plan', pull('11', 'backend', base)),
					item('frontend', 'plan', pull('12', 'frontend', 'backend')),
					item('fork', 'plan', pull('13', 'fork', 'backend')),
					{ ...item('other', 'plan', pull('14', 'other', 'frontend')), repoId: 'other' },
					item('draft', 'plan')
				])
			);
			return work.flatMap(({ workspace, stackBaseId }) =>
				stackBaseId ? [[stackBaseId, workspace.id]] : []
			);
		};
		expect(links('base')).toEqual([
			['plan', 'backend'],
			['backend', 'frontend'],
			['backend', 'fork']
		]);
		expect(links('main')).toEqual([
			['backend', 'frontend'],
			['backend', 'fork']
		]);
	});

	it('traces through the pinned goal to a base below it, including earlier dependencies', () => {
		const [{ goal, work }] = goalsOf(
			nested([
				item('plan', null, pull('3', 'plan', 'base')),
				item('core', 'plan', pull('1', 'core', 'main')),
				item('base', 'plan', pull('2', 'base', 'core')),
				item('next', 'plan', pull('4', 'next', 'plan'))
			])
		);
		const { rows, rails, trace, description } = stackRails(goal, work);
		expect(rows.map((row) => row.workspace.id)).toEqual(['core', 'base', 'next']);
		expect(rails.map((line) => line.join('|'))).toEqual([
			'|start|start',
			'start|through|through',
			'end|through|end',
			'|end'
		]);
		expect(description('plan')).toBe('Builds on pull request #2');
		expect(description('next')).toBe('Builds on pull request #3');
		expect(description('core')).toBeUndefined();
		expect(trace('next')).toEqual(rails);
		expect(trace('plan').map((line) => line.join('|'))).toEqual([
			'||start',
			'start||through',
			'end||end'
		]);
	});

	it('keeps nested forks separate and reuses a lane for siblings', () => {
		const [{ goal, work }] = goalsOf(
			nested([
				item('plan', null),
				item('a', 'plan', pull('1', 'a', 'main')),
				item('b', 'plan', pull('2', 'b', 'a')),
				item('c', 'plan', pull('3', 'c', 'b')),
				item('d', 'plan', pull('4', 'd', 'b')),
				item('e', 'plan', pull('5', 'e', 'a')),
				item('f', 'plan', pull('6', 'f', 'a')),
				item('other', 'plan', pull('7', 'other', 'main'))
			])
		);
		const { rails, trace } = stackRails(goal, work);
		expect(rails.map((line) => line.join('|'))).toEqual([
			'',
			'start||start',
			'middle|start|through',
			'end|through|through',
			'|end|through',
			'||fork',
			'||end',
			''
		]);
		expect(
			trace('d')
				.map((line) => line.join('|'))
				.slice(1)
		).toEqual(['start', 'end|start', '|through', '|end']);
		expect(
			trace('f')
				.map((line) => line.join('|'))
				.slice(1)
		).toEqual(['||start', '||through', '||through', '||through', '||through', '||end']);
		expect(trace('e')[5][2]).toBe('end');
		expect(trace('b')[2][0]).toBe('end');
		expect(trace('other')).toEqual([]);
	});

	it('is one line where a goal has no workspaces below it', () => {
		expect(work([item('solo', null, pull('1', 'solo', 'main')), item('bare', null)])).toEqual([
			['solo', []],
			['bare', []]
		]);
	});
});
