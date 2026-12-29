import { previewFor, readPreviews, savePreviews } from './sidebar-preview.ts';
import { afterEach, describe, expect, it, vi } from 'vitest';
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

describe('last known sidebar signs', () => {
	afterEach(() => {
		vi.unstubAllGlobals();
	});
	it('restores only display data and drops it on activity, a clean result or removal', () => {
		let stored = '';
		vi.stubGlobal('localStorage', {
			getItem: () => stored,
			setItem: (_key: string, value: string) => {
				stored = value;
			}
		});
		const waiting = row('tree', { awaitingStanding: true });
		const saved = row('tree', {
			title: 'Private title',
			teamOpenPulls: 2,
			standing: {
				label: 'Conflicts',
				tone: 'danger',
				icon: 'icon-[lucide--git-merge-conflict]',
				hint: { text: 'private', href: 'private' }
			}
		});
		savePreviews([saved], 100);
		expect(stored).not.toMatch(/private|href|actions/i);
		savePreviews([waiting], 200);
		const previous = readPreviews(300);
		expect(previewFor(waiting, previous)).toMatchObject({
			at: 100,
			badge: '2 PRs',
			sign: { label: 'Conflicts' }
		});
		expect(list([waiting]).count).toBe(0);
		expect(previewFor({ ...waiting, working: true }, previous)).toBeUndefined();
		expect(previewFor({ ...waiting, updatedAt: 'changed' }, previous)).toBeUndefined();
		expect(previewFor(row('tree'), previous)).toBeUndefined();
		expect(readPreviews(86_400_101).size).toBe(0);
		savePreviews([row('tree')], 400);
		expect(readPreviews(401).size).toBe(0);
		savePreviews([saved], 500);
		savePreviews([], 600);
		expect(readPreviews(601).size).toBe(0);
	});
	it('ignores corrupt or unavailable browser storage', () => {
		vi.stubGlobal('localStorage', {
			getItem: () => '{',
			setItem: () => {
				throw new Error('disabled');
			}
		});
		expect(readPreviews().size).toBe(0);
		expect(() => savePreviews([review])).not.toThrow();
	});
});
