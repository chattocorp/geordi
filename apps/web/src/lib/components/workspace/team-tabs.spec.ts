import { describe, expect, it } from 'vitest';
import { close, groupsOf, singleGroup, splitOf, tabsOf } from '#lib/layout.ts';
import { arrangementFor, conversationFor, fileDiff, revealTab } from './team-tabs.ts';

const main = singleGroup(['chat']);
const side = singleGroup(['outline']);
const review = { worktree: 'a', branch: 'main', scope: 'unpushed' } as const;
const selection = { review, diff: { path: 'index.ts' } };

describe('Team Chat tabs', () => {
	it('opens new files and diffs in the main area and returns to chat without closing either', () => {
		const file = revealTab({ main, side }, 'source:a:index.ts');
		const diff = revealTab(file.areas, 'diff');
		expect(groupsOf(diff.areas.main)[0].active).toBe('diff');
		const chat = revealTab(diff.areas, 'chat');
		expect(chat.inSide).toBe(false);
		expect(chat.areas.main).toMatchObject({
			active: 'chat',
			tabs: ['chat', 'source:a:index.ts', 'diff']
		});
		expect(arrangementFor(chat.areas, selection)).toMatchObject(selection);
	});

	it.each(['changes', 'scratchpad', 'artifacts'])('opens %s beside Outline unless moved', (tab) => {
		const split = splitOf('column', 0.5, singleGroup(['turn']), side);
		const opened = revealTab({ main, side: split }, tab);
		expect(opened.inSide).toBe(true);
		expect(groupsOf(opened.areas.side).map((g) => g.active)).toEqual(['turn', tab]);
		const moved = revealTab({ main: singleGroup(['chat', tab]), side }, tab);
		expect(moved.inSide).toBe(false);
		expect(moved.areas.side).toBe(side);
		expect(moved.areas.main).toMatchObject({ active: tab });
	});

	it('reuses a moved diff and drops the review only after the diff closes', () => {
		const split = splitOf('row', 0.5, side, singleGroup(['turn', 'diff']));
		const { areas, inSide } = revealTab({ main, side: split }, 'diff');
		expect(inSide).toBe(true);
		expect(areas.main).toBe(main);
		expect(tabsOf(areas.side)).toEqual(['outline', 'turn', 'diff']);
		expect(groupsOf(areas.side)[1].active).toBe('diff');
		expect(arrangementFor(areas, selection)).toMatchObject(selection);
		const closed = { main, side: close(areas.side, 'diff') };
		expect(arrangementFor(closed, selection)).toEqual(closed);
	});

	it('opens a diff only for a changed path in the requested worktree', () => {
		const work = [{ id: 'a' }, { id: 'b' }];
		expect(fileDiff(work, 'b', 'index.ts', ['index.ts'])).toBe(work[1]);
		expect(fileDiff(work, 'a', 'index.ts', ['other.ts'])).toBeUndefined();
		expect(fileDiff(work, 'a', 'index.ts', undefined)).toBeUndefined();
		expect(fileDiff(work, 'gone', 'index.ts', ['index.ts'])).toBeUndefined();
	});

	it('returns to lead chat, pins the latest delivery, or opens the full agent conversation', () => {
		const threads = [
			{ session: 'a', input: 1 },
			{ session: 'a', input: 3 },
			{ session: 'lead', input: 4 }
		];
		expect(conversationFor('lead', 'lead', threads)).toBe('chat');
		const target = conversationFor('lead', 'a', threads);
		threads.push({ session: 'a', input: 5 });
		expect(target).toEqual({ input: 3 });
		expect(conversationFor('lead', 'b', threads)).toEqual({ session: 'b' });
	});
});
