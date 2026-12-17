import { expect, it } from 'vitest';
import {
	groupWork,
	isBusy,
	isWorking,
	pullOverview,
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

it('counts live turns and background tasks, but pauses animation during questions', () => {
	const idle = chat.members[0];
	const running = { ...idle, status: 'running' as const };
	const asking = { ...running, asking: true };
	expect(isBusy(running)).toBe(true);
	expect(isBusy(asking)).toBe(true);
	expect(isWorking(asking)).toBe(false);
	expect(isBusy({ ...idle, backgroundCount: 1 })).toBe(true);
	expect(isBusy({ ...running, archived: true })).toBe(false);
	expect(isBusy({ ...idle, backgroundCount: 1, archived: true })).toBe(false);
	for (const lastTurn of [null, 'completed', 'stopped', 'failed'] as const) {
		expect(isBusy({ ...idle, lastTurn })).toBe(false);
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

it('keeps an open pull from a saved draft in view until it is closed', () => {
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

it('can revisit an empty checkout but never invents a file or a pending comparison', () => {
	const clean = { ...chat, work: [], members: [{ ...chat.members[0], branch: 'rooms' }] };
	const ref = { worktree: 'one', branch: 'rooms' };
	expect(resolveReference(clean, ref)).toMatchObject({ id: 'one', branch: 'rooms', files: 0 });
	expect(resolveReference(clean, { ...ref, branch: 'other' })).toBeUndefined();
	expect(resolveReference(clean, { ...ref, scope: 'uncommitted' })).toBeUndefined();
	expect(resolveReference(clean, { ...ref, path: 'file.ts' })).toBeUndefined();
	clean.members[0].archived = true;
	expect(resolveReference(clean, ref)).toBeUndefined();
});

it('uses linked check runs only for the corresponding PR revision', () => {
	const summary = {
		number: '1',
		title: 'Rooms',
		headSha: 'a',
		url: null,
		state: 'open' as const,
		draft: false,
		base: 'main',
		checks: null,
		review: null
	};
	const linked = {
		summary,
		checks: [{ name: 'Test', state: 'failure' as const, url: 'https://example.test/ci' }]
	};
	const pull = pullOverview(undefined, linked);
	expect(pull?.checks).toMatchObject({ counts: { failed: 1 }, items: linked.checks });
	expect(pullOverview({ ...summary, headSha: 'b' }, linked)?.checks).toBeNull();
	expect(pullOverview(pull, linked)).toBe(pull);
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

it('shows work before Git reports a branch, without adding an empty comparison', () => {
	const [lead, , reviewer, unused] = chat.members;
	const busy = { ...reviewer, worktreeId: lead.id, branch: undefined, backgroundCount: 1 };
	const research = {
		...chat,
		members: [
			{ ...lead, branch: undefined, lastTurn: 'completed' as const },
			busy,
			{ ...unused, worktreeId: lead.id },
			{ ...unused, id: 'old', archived: true, lastTurn: 'completed' as const }
		],
		work: [],
		pulls: []
	};
	const work = groupWork(research);
	expect(work.entries).toEqual([]);
	expect(work.ongoing).toHaveLength(1);
	expect(work.ongoing[0].item.branch).toBe('');
	expect(work.ongoing[0].agents.map((s) => s.id)).toEqual([lead.id, reviewer.id]);
	busy.backgroundCount = 0;
	expect(groupWork(research).ongoing).toEqual([]);
	expect(groupWork(research).finished.map((s) => s.key)).toEqual([lead.id]);
});

it('keeps parallel assignments with the correct session as a PR and a diff arrive separately', () => {
	const [lead, dev] = chat.members;
	const second = {
		...dev,
		worktreeId: 'new',
		sessionId: 'new',
		status: 'running' as const,
		title: 'New workspace'
	};
	const first = { ...dev, status: 'running' as const };
	const assignment = {
		seq: 1,
		at: '',
		author: lead.id,
		mentions: [dev.id],
		recipientSessions: ['new'],
		text: '@Developer, Check permissions\nStart with the tests.'
	};
	const research: Chat = {
		...chat,
		members: [lead, { ...second, sessions: [first, second] }],
		posts: [assignment],
		work: [],
		pulls: []
	};
	expect(groupWork(research).ongoing.map((s) => s.item.title)).toEqual([
		'Rooms',
		'Check permissions'
	]);
	research.posts = [{ ...assignment, summary: 'Check access' }];
	expect(groupWork(research).ongoing[1].item.title).toBe('Check access');
	research.pulls = [{ ...chat.pulls[0], worktreeId: 'new' }];
	expect(groupWork(research).ongoing.map((s) => s.key)).toEqual([dev.id]);
	expect(groupWork(research).active[0].agents).toEqual([second]);
	research.work = [
		{ ...tree, id: 'new', recipientId: dev.id },
		{ ...tree, id: dev.id, pull: null }
	];
	const work = groupWork(research);
	expect(work.ongoing).toEqual([]);
	expect(work.active.map((g) => g.agents)).toEqual([[first], [second]]);
});

it('keeps new work after a merge visible and avoids a second history card when it ends', () => {
	const [lead] = chat.members;
	const clean: Chat = {
		...chat,
		members: [{ ...lead, status: 'running', asking: true }],
		work: [],
		pulls: [{ ...chat.pulls[2], worktreeId: lead.id }]
	};
	expect(groupWork(clean).ongoing.map((s) => s.key)).toEqual([lead.id]);
	clean.members[0] = { ...lead, lastTurn: 'completed' };
	const work = groupWork(clean);
	expect(work.ongoing).toEqual([]);
	expect(work.finished).toEqual([]);
	expect(work.history[0].agents).toEqual(clean.members);
});
