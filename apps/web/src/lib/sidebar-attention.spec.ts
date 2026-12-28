import { describe, expect, it } from 'vitest';
import { TURN_FAILED } from '@geordi/ui/actions';
import { sidebarList } from './sidebar-attention.ts';
import { groupKey, stepThrough } from './family.ts';
import type { Navigation } from './server/views.ts';

type Item = Navigation['workspaces'][number];
function row(id: string, properties: Partial<Item> = {}): Item {
	return {
		id,
		title: id,
		repoId: 'repo',
		parentId: null,
		status: 'idle',
		working: false,
		outcome: 'completed',
		standing: null,
		actions: [],
		branch: id,
		pull: null,
		updatedAt: '2026-12-01T00:00:00Z',
		...properties
	};
}
const list = (workspaces: Item[], viewed?: string) =>
	sidebarList({ workspaces, repos: [] }, { viewed });
const problem = row('plan', {
	standing: { label: 'Conflicts', problem: 'Conflict', tone: 'danger', icon: 'conflict' }
});
const review = row('child', { parentId: 'plan', reviewTree: 'tree' });
const question = row('ask', { outcome: 'asking' });

describe('sidebar attention', () => {
	it('ignores a conflict while a child works but keeps the question accessible', () => {
		const state = list([problem, { ...review, working: true }, { ...question, parentId: 'plan' }]);
		expect(state.working.has('plan')).toBe(true);
		expect(state.asking.get('plan')?.id).toBe('ask');
		expect(state.count).toBe(1);
		expect(state.nextAttention()).toEqual({ id: 'ask', query: '?question' });
		expect(list([{ ...problem, unfinished: true }]).count).toBe(1);
	});
	it('leaves completed work to its busy supervisor', () => {
		expect(list([{ ...problem, working: true }, review]).count).toBe(0);
		expect(list([problem, review]).count).toBe(2);
	});
	it('wraps through folded work, skipping snoozed work and revisiting a sole match', () => {
		const rows = [
			row('plan'),
			review,
			row('later', { outcome: 'asking', snoozedUntil: 'indefinitely' }),
			question
		];
		const state = list(rows, 'ask');
		expect(state.order([groupKey('repo')], false)).toEqual([]);
		expect(state.nextAttention()).toEqual({ id: 'child', query: '?changes=tree&resume' });
		expect(list(rows, 'child').nextAttention()?.id).toBe('ask');
		expect(list([question], 'ask').nextAttention()?.id).toBe('ask');
	});
	it('steps from a just-handled row without adding it back to the filtered list', () => {
		const state = list([problem, row('done'), question], 'done');
		expect(state.groups(true)[0].goals.map(({ goal }) => goal.id)).toEqual(['plan', 'ask']);
		expect(stepThrough(state.order([], true), 'done', 1)?.id).toBe('ask');
		expect(stepThrough(state.order([], true), 'done', -1)?.id).toBe('plan');
	});
	it('opens the failed lead even if an aide completed later', () => {
		expect(list([row('lead', { standing: TURN_FAILED })]).nextAttention()).toEqual({
			id: 'lead',
			query: '?tab=chat'
		});
	});
});
