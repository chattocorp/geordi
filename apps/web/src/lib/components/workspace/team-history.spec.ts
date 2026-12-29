import { describe, expect, it, vi } from 'vitest';
import { readActivity } from './activity-location.ts';
import { activityStep, historyQueue, restoreActivity, workStep } from './team-history.ts';
import type { Pull, Tree } from './team-work.ts';

const thread = { input: 7, expanded: false };
const agent = { session: 'ada', expanded: true };
const available = () => true;

describe('conversation history', () => {
	it('stacks conversations above a review, replaces expansion, and closes back to the review', () => {
		const review = '?changes=one&resume=';
		const first = activityStep(review, undefined, thread);
		expect(first).toEqual({ search: review + '&thread=7', overlays: 1, replace: false });
		const second = activityStep(first!.search!, first!.overlays, agent);
		expect(second).toEqual({ search: review + '&agent=ada', overlays: 2, replace: false });
		const resized = activityStep(
			second!.search!,
			second!.overlays,
			{ ...agent, expanded: false },
			true
		);
		expect(resized).toEqual({
			search: review + '&agent=ada&expanded=false',
			overlays: 2,
			replace: true
		});
		expect(activityStep(resized!.search!, resized!.overlays)).toEqual({ back: 2 });
	});

	it('closes direct links in place without going back to another page', () => {
		expect(activityStep('?work=1&agent=ada', undefined)).toEqual({
			search: '?work=1',
			replace: true,
			overlays: undefined
		});
		expect(activityStep('?agent=ada', undefined, thread)).toEqual({
			search: '?thread=7',
			replace: false,
			overlays: undefined
		});
		expect(
			activityStep('?thread=7', undefined, { ...thread, expanded: true }, true)?.overlays
		).toBeUndefined();
	});

	it('restores nested targets, expansion and the previous thread on Back and Forward', () => {
		const nested = readActivity('?agent=ada&input=7&child=audit&expanded=false');
		expect(restoreActivity(thread, nested, available)).toEqual({
			expanded: false,
			view: { session: 'ada', target: { input: 7, child: 'audit' } }
		});
		expect(restoreActivity(nested, thread, available)).toEqual({
			expanded: false,
			view: { input: 7 }
		});
		expect(restoreActivity(thread, undefined, available)).toBe('close');
		expect(restoreActivity(undefined, thread, available)).toEqual({
			expanded: false,
			view: { input: 7 }
		});
	});

	it('ignores equivalent addresses and unavailable sessions', () => {
		expect(activityStep('?agent=ada&expanded=true', 1, agent)).toBeUndefined();
		expect(restoreActivity(agent, readActivity('?agent=ada'), available)).toBeUndefined();
		expect(restoreActivity(thread, agent, () => false)).toBeUndefined();
		expect(restoreActivity(undefined, undefined, available)).toBeUndefined();
	});

	it('opens classic lead links in chat unless they target a specific reply', () => {
		expect(restoreActivity(undefined, agent, available, 'ada')).toBe('chat');
		expect(
			restoreActivity(undefined, { ...agent, target: { input: 7 } }, available, 'ada')
		).toMatchObject({ view: { target: { input: 7 } } });
	});

	it('waits for Back before reading the next address', async () => {
		const step = historyQueue(() => 'one');
		const back = Promise.withResolvers<void>();
		let search = '?agent=ada';
		void step(async () => {
			await back.promise;
			search = '?changes=one';
		});
		const next = step(() => activityStep(search, undefined, thread));
		back.resolve();
		expect(await next).toMatchObject({ search: '?changes=one&thread=7', overlays: 1 });
	});

	it('discards queued work after a workspace switch', async () => {
		let workspace = 'one';
		const step = historyQueue(() => workspace);
		const stale = vi.fn();
		const queued = step(stale);
		workspace = 'two';
		await queued;
		expect(stale).not.toHaveBeenCalled();
		expect(await step(() => workspace)).toBe('two');
	});
});

describe('work history', () => {
	const tree: Tree = {
		id: 'one',
		pull: null,
		name: 'Ada',
		branch: 'rooms',
		title: 'Rooms',
		files: 2,
		added: 5,
		removed: 1,
		uncommitted: 0,
		unpushed: 0
	};
	const pull: Pull = { number: '1', title: 'Rooms', state: 'open' };
	it('returns to chat from linked diffs and respects a saved tab on a normal visit', () => {
		expect(workStep('?changes=one&resume', tree, false)).toEqual({ tree, resume: true });
		expect(workStep('', undefined, true)).toBe('chat');
		expect(workStep('', undefined, false)).toBeUndefined();
		expect(workStep('?tab=chat', undefined, false)).toBe('chat');
		expect(workStep('?changes=one', tree, false)).toEqual({ tree, resume: false });
	});
	it('distinguishes a PR row from its checks and handles a late PR', () => {
		expect(workStep('?work=1', 'all', false)).toMatchObject({ pull: undefined });
		expect(workStep('?work=1', pull, false)).toEqual({ pull, section: 'checks' });
		expect(workStep('?work=1&section=pull', pull, false)).toEqual({ pull, section: undefined });
	});
});
