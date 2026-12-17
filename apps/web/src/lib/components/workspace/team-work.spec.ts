import { expect, it } from 'vitest';
import {
	groupWork,
	participates,
	repeatsTotals,
	resolveReference,
	type Chat,
	type Tree
} from './team-work.ts';

const tree: Tree = {
	id: 'one',
	name: 'Ada',
	branch: 'rooms',
	title: 'Rooms',
	pull: '1',
	files: 2,
	added: 5,
	removed: 1,
	uncommitted: 0,
	unpushed: 0
};
const chat: Chat = {
	posts: [],
	pullDetails: {},
	members: ['one', 'two', 'reviewer', 'unused'].map((id) => ({
		id,
		name: id,
		worktreeId: id === 'reviewer' || id === 'unused' ? 'two' : id,
		title: 'Rooms',
		status: 'idle',
		agent: 'codex',
		archived: false,
		lastTurn: id === 'reviewer' ? 'completed' : null,
		asking: false,
		silent: false,
		branch: 'rooms'
	})),
	pulls: [
		{ number: '1', title: 'Rooms', state: 'open', recipientId: 'two' },
		{ number: '2', title: 'Roles', state: 'linked', recipientId: 'one' },
		{ number: '3', title: 'Setup', state: 'merged' }
	],
	work: [tree, { ...tree, id: 'two', name: 'Linus', unpushed: 1 }]
};

it('shows only the lead and sessions that received work, including past turns', () => {
	const [lead, , , unused] = chat.members;
	const visible = (s: typeof lead) => participates(s, lead.id);
	expect(visible(lead)).toBe(true);
	expect(visible({ ...lead, sessionId: 'new-session' })).toBe(false);
	expect(visible(unused)).toBe(false);
	expect(visible({ ...unused, status: 'running' })).toBe(true);
	expect(visible({ ...unused, asking: true })).toBe(true);
	expect(visible({ ...unused, backgroundCount: 1 })).toBe(true);
	for (const lastTurn of ['completed', 'stopped', 'failed'] as const) {
		expect(visible({ ...unused, lastTurn })).toBe(true);
		expect(visible({ ...unused, lastTurn, archived: true })).toBe(false);
	}
});

it('uses one card for both checkouts and lists the PR owner first, including teammates only on current checkouts', () => {
	const work = groupWork(chat);
	expect(work.active.map((g) => g.key)).toEqual(['#1', '#2']);
	expect(work.history.map((g) => g.key)).toEqual(['#3']);
	const card = work.active[0];
	for (const item of [...chat.work, chat.pulls[0]]) expect(work.forItem(item)).toBe(card);
	expect(card.trees).toEqual(chat.work);
	expect(card.agents.map((m) => m.id)).toEqual(['two', 'one', 'reviewer']);
	expect(work.active[1].agents.map((m) => m.id)).toEqual(['one']);
	expect(work.active[1].trees).toEqual([]);
});

it('keeps an expanded pull from a saved draft in view until it is closed', () => {
	const saved = { number: '4', title: 'Archived work', state: 'merged' as const };
	expect(groupWork(chat, saved).history.map((entry) => entry.key)).toEqual(['#3', '#4']);
	expect(groupWork(chat).history.map((entry) => entry.key)).toEqual(['#3']);
	expect(groupWork(chat, chat.pulls[0]).entries).toHaveLength(groupWork(chat).entries.length);
});

it('does not link a review to a different branch or to changes already pushed', () => {
	const ref = { worktree: 'two', branch: 'rooms', scope: 'unpushed' as const };
	expect(resolveReference(chat, ref)).toBe(chat.work[1]);
	expect(resolveReference(chat, { ...ref, branch: 'other' })).toBeUndefined();
	expect(resolveReference(chat, { ...ref, worktree: 'one' })).toBeUndefined();
});

it('only suppresses matching totals when the checkout has no known pending work', () => {
	const stats = { files: 2, additions: 5, deletions: 1 };
	expect(repeatsTotals(tree, stats)).toBe(true);
	expect(repeatsTotals({ ...tree, unpushed: 1 }, stats)).toBe(false);
	expect(repeatsTotals({ ...tree, uncommitted: 1 }, stats)).toBe(false);
	expect(repeatsTotals({ ...tree, unpushed: null }, stats)).toBe(false);
	expect(repeatsTotals(tree, { ...stats, files: 1 })).toBe(false);
	expect(repeatsTotals(tree, { files: 2 })).toBe(false);
});
