import { describe, expect, it } from 'vitest';
import {
	goalsOf,
	type Rail,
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
	const pull = (number: string, branch: string, base: string, current = false) => ({
		number,
		title: `Pull ${number}`,
		state: 'open' as 'open' | 'merged',
		branch,
		base,
		current,
		standing: null
	});
	type Item = {
		id: string;
		repoId: string;
		parentId: string | null;
		pulls: ReturnType<typeof pull>[];
		detached?: ReturnType<typeof pull>[];
	};
	const item = (id: string, parentId: string | null, pulls: Item['pulls'] = [], rest = {}) =>
		({ id, repoId: 'r', parentId, pulls, ...rest }) satisfies Item;
	const work = (items: Item[]) =>
		goalsOf(nested(items)).map(({ goal, work }) => [
			goal.id,
			work.map(
				({ pull, workspace }) => `${pull ? `#${pull.number}` : 'draft'}@${workspace?.id ?? '-'}`
			)
		]);

	it('lists a goal’s pull requests and drafts flat under it, a stack bottom first', () => {
		expect(
			work([
				item('plan', null, [pull('14', 'base', 'main', true)]),
				item('backend', 'plan', [pull('16', 'backend', 'base', true)]),
				item('frontend', 'backend', [pull('17', 'frontend', 'backend', true)]),
				item('docs', 'plan', [pull('20', 'docs', 'main', true)]),
				item('spike', 'frontend')
			])
		).toEqual([['plan', ['#14@plan', '#16@backend', '#17@frontend', '#20@docs', 'draft@spike']]]);
	});

	it('lists merged pull requests on their own first, as they landed', () => {
		const merged = (number: string, branch: string, mergedAt: string) => ({
			...pull(number, branch, 'main'),
			state: 'merged' as const,
			mergedAt
		});
		expect(
			work([
				item('plan', null, [], {
					// #17 was opened first and merged last
					detached: [
						merged('19', 'later', '2026-12-07T12:00:00Z'),
						merged('17', 'slow', '2026-12-07T13:00:00Z'),
						merged('18', 'clock', '2026-12-07T11:00:00Z')
					]
				}),
				item('pills', 'plan', [pull('21', 'pills', 'main', true)]),
				item('base', 'plan', [pull('20', 'base', 'main', true)]),
				item('top', 'plan', [pull('22', 'top', 'base', true)])
			])
		).toEqual([['plan', ['#18@-', '#19@-', '#17@-', '#20@base', '#22@top', '#21@pills']]]);
	});

	const rails = (pulls: ReturnType<typeof pull>[]) =>
		goalsOf(nested([item('plan', null, [], { detached: pulls })]))[0].work.map(
			({ pull, rail }): [string | undefined, Rail | undefined] => [
				pull?.number,
				rail && { ...rail }
			]
		);
	const at = (lane: number, lanes: number, rest: Partial<Rail> = {}): Rail => ({
		lane,
		lanes,
		up: true,
		down: false,
		branches: [],
		through: [],
		...rest
	});

	it('joins a stack’s pull requests on one lane, each to the one it builds on', () => {
		expect(
			rails([
				pull('14', 'base', 'main'),
				pull('16', 'backend', 'base'),
				pull('17', 'frontend', 'backend'),
				pull('20', 'docs', 'main')
			])
		).toEqual([
			['14', at(0, 1, { up: false, down: true })],
			['16', at(0, 1, { down: true })],
			['17', at(0, 1)],
			['20', undefined]
		]);
	});

	it('forks a stack into lanes: each fork’s own stack first, the next beside it', () => {
		expect(
			rails([
				pull('10', 'base', 'main'),
				pull('11', 'backend', 'base'),
				pull('12', 'frontend', 'base'),
				pull('13', 'api', 'backend')
			])
		).toEqual([
			['10', at(0, 2, { up: false, down: true, branches: [1] })],
			['11', at(0, 2, { down: true, through: [1] })],
			['13', at(0, 2, { through: [1] })],
			['12', at(1, 2)]
		]);
	});

	it('takes another lane where one is still in use further down', () => {
		expect(
			rails([
				pull('1', 'a', 'main'),
				pull('2', 'b', 'a'),
				pull('3', 'c', 'a'),
				pull('4', 'd', 'b'),
				pull('5', 'e', 'b')
			]).map(([number, rail]) => [number, rail?.lane])
		).toEqual([
			['1', 0],
			['2', 0],
			['4', 0],
			['5', 1],
			['3', 2]
		]);
	});

	it('keeps pull requests no workspace works on now: branches left, and archived workspaces’', () => {
		expect(
			work([
				item('plan', null, [pull('3', 'now', 'main', true), pull('2', 'before', 'main')], {
					detached: [pull('5', 'archived', 'main'), pull('3', 'now', 'main')]
				})
			])
		).toEqual([['plan', ['#5@-', '#3@plan', '#2@-']]]);
	});

	it('is one line where a goal has nothing but its own branch’s pull request', () => {
		expect(
			work([item('solo', null, [pull('1', 'solo', 'main', true)]), item('bare', null)])
		).toEqual([
			['solo', []],
			['bare', []]
		]);
	});
});
