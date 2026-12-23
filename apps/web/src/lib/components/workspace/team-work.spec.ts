import { expect, it } from 'vitest';
import {
	groupWork,
	workDestination,
	referenceFor,
	isBusy,
	isWorking,
	pullOverview,
	repeatsTotals,
	resolveReference,
	teamRoster,
	keyOf,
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
		branch: 'rooms'
	})),
	pulls: [
		{ number: '1', title: 'Rooms', state: 'open', recipientId: 'two' },
		{ number: '2', title: 'Roles', state: 'closed', recipientId: 'one' },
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

it('uses the sending session for links when one member works in two repositories', () => {
	const root = chat.members[0];
	const other = {
		...root,
		sessionId: 'client-session',
		worktreeId: 'client-tree',
		repoId: 'client',
		status: 'running' as const
	};
	const roster = teamRoster({ ...chat, members: [{ ...other, sessions: [root, other] }] });
	const post = { seq: 1, at: '', author: root.id, mentions: [], text: 'See #1' };
	expect(roster.live).toBe(true);
	expect(roster.sessions.get(root.id)).toBe(root);
	expect(roster.postRepo({ ...post, senderSession: root.id })).toBe('');
	expect(roster.postRepo({ ...post, senderSession: other.sessionId })).toBe('client');
	expect(roster.postRepo({ ...post, reference: { pull: '1' } })).toBe('');
	expect(roster.postRepo({ ...post, senderSession: 'unknown' })).toBe('');
});

it('keeps the same PR number in two repositories on distinct cards and in saved references', () => {
	const local = { ...chat.pulls[0], recipientId: 'one' };
	const other = { ...chat.pulls[0], repoId: 'client' };
	const tree = { ...chat.work[1], repoId: 'client' };
	const multi = { ...chat, pulls: [local, other], work: [chat.work[0], tree] };
	const roster = teamRoster(multi);
	expect(roster.checkouts.map((c) => c.linked)).toEqual([local, other]);
	expect(roster.checkoutsFor.get('client#1')?.map((c) => c.tree)).toEqual(['two']);
	const work = groupWork(multi, undefined, roster);
	expect(work.cards).toMatchObject([
		{ key: '#1', agents: [{ id: 'one' }] },
		{ key: 'client#1', agents: [{ id: 'two' }, { id: 'reviewer' }] }
	]);
	expect(work.forItem(tree)).toBe(work.cards[1]);
	expect(resolveReference(multi, referenceFor(other))).toBe(other);
	expect(resolveReference(multi, { pull: '1' })).toBe(local);
});

it('uses one card for both checkouts and lists the PR owner first, including teammates only on current checkouts', () => {
	const work = groupWork(chat);
	expect(work.cards.map((g) => g.key)).toEqual(['#1', '#2', '#3']);
	for (const item of [...chat.work, chat.pulls[0]]) expect(work.forItem(item)).toBe(work.cards[0]);
	expect(work.forItem(chat.pulls[0]).trees).toEqual(chat.work);
	expect(work.forItem(chat.pulls[0]).agents.map((m) => m.id)).toEqual(['two', 'one', 'reviewer']);
	expect(work.forItem(chat.pulls[1]).agents.map((m) => m.id)).toEqual(['one']);
	expect(work.forItem(chat.pulls[1]).trees).toEqual([]);
});

it('reviews a reported PR without adding a Work card', () => {
	const pull = { number: '4', title: 'Reported work', state: 'merged' as const };
	const reportedPulls = [{ number: '4', url: 'https://github.com/acme/demo/pull/4' }];
	const work = groupWork({ ...chat, reportedPulls }, pull);
	expect(work.selected).toBe(pull);
	expect(work.cards.map((c) => c.key)).toEqual(['#1', '#2', '#3']);
});

it('keeps an open pull from a saved draft in view until it is closed', () => {
	const saved = { number: '4', title: 'Archived work', state: 'merged' as const };
	expect(groupWork(chat, saved).cards.map((entry) => entry.key)).toEqual(['#1', '#2', '#3', '#4']);
	expect(groupWork(chat).cards.map((entry) => entry.key)).toEqual(['#1', '#2', '#3']);
	expect(groupWork(chat, chat.pulls[0]).entries).toHaveLength(groupWork(chat).entries.length);
});

it('orders checkouts as they were made, then pull requests without one, then unmanaged checkouts', () => {
	const busy = { ...chat.members[0], id: 'busy', worktreeId: 'busy', status: 'running' as const };
	const idle = {
		...busy,
		id: 'idle',
		worktreeId: 'idle',
		status: 'idle' as const,
		lastTurn: 'completed' as const
	};
	const checkout = { path: '.context/other', branch: 'other' };
	const linked = { ...checkout, path: '.context/rooms', pull: '1' };
	const work = groupWork({
		...chat,
		members: [...chat.members, idle, busy],
		extraWorktrees: [checkout, linked]
	});
	expect(work.cards).toMatchObject([
		{ key: '#1', linked: [linked] },
		{ key: idle.id },
		{ key: busy.id },
		{ key: '#2' },
		{ key: '#3' },
		{ checkout }
	]);
	expect(work.entries.map((g) => g.key)).toEqual(['#1', '#2', '#3']);
});

it('keeps checkout actions but removes a dismissed PR and its shortcuts', () => {
	const pull = { ...chat.pulls[2], worktreeId: 'one', archived: true as const };
	const roster = teamRoster({ ...chat, work: [], pulls: [pull] });
	expect(roster.history).toEqual([]);
	expect(roster.checkouts[0].linked).toBeUndefined();
	expect(roster.checkoutsFor.has('#3')).toBe(false);
	expect(roster.treeFor(pull)).toBe('one');
	expect(roster.finished).toEqual([pull]);
	expect(groupWork({ ...chat, work: [], pulls: [pull] }).entries).toEqual([]);
});

it('links a clean checkout in both directions without restoring dismissed PRs', () => {
	const open = { ...chat.pulls[0], worktreeId: 'one' };
	const past = { ...chat.pulls[2], worktreeId: 'one', archived: true as const };
	const extra = { path: 'other', branch: 'rooms', pull: '1' };
	const roster = teamRoster({ ...chat, work: [], pulls: [past, open], extraWorktrees: [extra] });
	expect(roster.history).toEqual([open]);
	expect(roster.checkouts[0].linked).toBe(open);
	expect(roster.checkoutsFor.get('#1')?.map((c) => c.tree)).toEqual(['one']);
	expect(roster.checkoutsFor.has('#3')).toBe(false);
	expect(roster.treeFor(past)).toBeUndefined();
	expect(roster.treeFor(open)).toBe('one');
	expect(roster.finished).toEqual([]);
	expect(roster.extras[0].linked).toBe(open);
	expect(roster.extrasFor.get('#1')).toEqual([extra]);
});

it('keeps finished PRs without a checkout in the order they were shared until archived', () => {
	const pulls = [chat.pulls[2], chat.pulls[0], chat.pulls[1]];
	expect(groupWork({ ...chat, pulls }).cards.map((g) => g.key)).toEqual(['#1', '#3', '#2']);
	const archived = [{ ...chat.pulls[2], archived: true as const }, chat.pulls[0], chat.pulls[1]];
	expect(groupWork({ ...chat, pulls: archived }).cards.map((g) => g.key)).toEqual(['#1', '#2']);
});

it('keeps a checkout on one card, in its place, from its first turn to a merged PR', () => {
	const [lead, dev] = chat.members;
	const team = { ...chat, members: [lead, dev], work: [], pulls: [] };
	const local = { ...tree, id: dev.id, pull: null };
	const pull = { ...chat.pulls[0], worktreeId: dev.id };
	const steps: Chat[] = [
		// Seated, before anyone worked there.
		team,
		{ ...team, work: [local] },
		{ ...team, work: [{ ...local, pull: '1' }], pulls: [pull] },
		{ ...team, pulls: [{ ...pull, state: 'merged' }] },
		{ ...team, pulls: [{ ...pull, state: 'merged', archived: true }] }
	];
	for (const step of steps)
		expect(groupWork(step).cards.map((card) => card.card)).toEqual([lead.id, dev.id]);
	// With local work of its own again, the checkout has its card and the merged PR another.
	const again = groupWork({ ...team, work: [local], pulls: [{ ...pull, state: 'merged' }] });
	expect(again.cards.map((card) => card.card)).toEqual([lead.id, dev.id, '#1']);
});

it('follows a live comparison by checkout or repository and PR number after selection', () => {
	const selected = { ...tree, branch: 'previous', pull: null };
	expect(groupWork(chat, selected).selected).toBe(tree);
	const pull = { ...chat.pulls[0], repoId: 'client', title: 'New title' };
	expect(
		groupWork({ ...chat, pulls: [...chat.pulls, pull] }, { ...pull, title: 'Old' }).selected
	).toBe(pull);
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
	const otherChecks = [
		{ id: 'release', name: 'Release', state: 'failure' as const, status: 'failure' }
	];
	const linked = {
		summary: { ...summary, otherChecks },
		checks: [{ name: 'Test', state: 'success' as const, url: 'https://example.test/ci' }]
	};
	const pull = pullOverview(undefined, linked);
	expect(pull?.checks).toMatchObject({ counts: { passed: 1, failed: 0 }, items: linked.checks });
	expect(pullOverview(summary, linked)?.otherChecks).toEqual(otherChecks);
	expect(pullOverview(summary, { ...linked, checks: [] })).toMatchObject({
		checks: null,
		otherChecks
	});
	const newer = { ...summary, headSha: 'b' };
	expect(pullOverview(newer, linked)).toBe(newer);
	expect(pullOverview(pull, linked)).toBe(pull);
	const fallback = { summary: { ...summary, commitChecks: otherChecks }, checks: [] };
	expect(pullOverview(summary, fallback)).toMatchObject({
		checks: null,
		commitChecks: otherChecks
	});
	expect(pullOverview(newer, fallback)).toBe(newer);
	expect(pullOverview(pull, fallback)).toBe(pull);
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
	expect(work.cards).toMatchObject([
		{ key: lead.id, item: { branch: '' }, agents: [research.members[0], busy], active: [busy] }
	]);
	busy.backgroundCount = 0;
	expect(groupWork(research).cards).toMatchObject([{ key: lead.id, active: [] }]);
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
	expect(groupWork(research).cards).toMatchObject([
		{ key: lead.id, agents: [lead] },
		{ item: { title: 'Rooms' } },
		{ item: { title: 'Check permissions' } }
	]);
	research.posts = [{ ...assignment, summary: 'Check access' }];
	expect(groupWork(research).cards[2]).toMatchObject({ item: { title: 'Check access' } });
	research.pulls = [{ ...chat.pulls[0], worktreeId: 'new' }];
	expect(groupWork(research).cards).toMatchObject([
		{ key: lead.id },
		{ key: dev.id },
		{ key: '#1', card: 'new', agents: [second] }
	]);
	research.work = [
		{ ...tree, id: 'new', recipientId: dev.id },
		{ ...tree, id: dev.id, pull: null }
	];
	const work = groupWork(research);
	expect(work.cards).toMatchObject([{ key: lead.id }, { agents: [first] }, { agents: [second] }]);
});

it('keeps a clean checkout on the merged card even while its agent is busy', () => {
	const [lead] = chat.members;
	const clean: Chat = {
		...chat,
		members: [{ ...lead, status: 'running' }],
		work: [],
		pulls: [{ ...chat.pulls[2], worktreeId: lead.id }]
	};
	for (const member of [
		clean.members[0],
		{ ...lead, backgroundCount: 1 },
		{ ...lead, lastTurn: 'completed' as const }
	]) {
		const work = groupWork({ ...clean, members: [member] });
		expect(work.cards).toMatchObject([
			{ key: '#3', agents: [member], worktreeIds: [lead.id], trees: [] }
		]);
	}

	for (const change of [{ uncommitted: 1 }, { unpushed: 1 }]) {
		const work = groupWork({ ...clean, work: [{ ...tree, ...change, pull: null }] });
		expect(work.cards).toMatchObject([
			{ key: lead.id, agents: clean.members },
			{ key: '#3', worktreeIds: [] }
		]);
	}
});

it('a saved PR cannot claim the same checkout on a different branch', () => {
	const member = { ...chat.members[0], branch: 'follow-up', status: 'running' as const };
	const saved = { ...chat.pulls[2], worktreeId: member.worktreeId, recipientId: member.id };
	const work = groupWork({ ...chat, members: [member], work: [], pulls: [] }, saved);
	expect(work.cards).toMatchObject([
		{ item: { branch: 'follow-up' }, agents: [member], active: [member] },
		{ key: '#3', worktreeIds: [], agents: [member], active: [] }
	]);
});

it('leaves archived pull requests out of Work', () => {
	const pulls = chat.pulls.map((p) => (p.number === '3' ? { ...p, archived: true as const } : p));
	const keys = groupWork({ ...chat, pulls }).cards.map((card) => card.key);
	expect(keys).not.toContain('#3');
	expect(groupWork(chat).cards.map((card) => card.key)).toContain('#3');
});

it('resolves a PR in its own repository and excludes archived or stale links', () => {
	const local = { ...chat.pulls[0], worktreeId: 'one' };
	const other = { ...local, repoId: 'client', worktreeId: 'two' };
	const view = { ...chat, pulls: [other, local, { ...chat.pulls[1], archived: true as const }] };
	const target = (search: string) => workDestination(view, 'one', 'home', search);
	expect(target('?work=1')).toBe(local);
	expect(target('?work=1&repo=client')).toBe(other);
	expect(target('?tab=pr')).toBe(local);
	expect(target('?tab=pr&tree=two')).toBe(other);
	for (const search of ['?work=2', '?work=all', '?work=1&repo=missing', '?work=99'])
		expect(target(search)).toBe('all');
	expect(target('?agent=two')).toBeUndefined();
});
it('opens combined changes only for managed active checkouts, even when clean', () => {
	const target = (search: string) => workDestination(chat, 'one', 'home', search);
	expect(target('?changes=two')).toBe(chat.work[1]);
	expect(target('?tab=changes')).toBe(tree);
	expect(target('?changes=reviewer')).toBe('all');
	expect(target('?changes=missing')).toBe('all');
	expect(workDestination({ ...chat, work: [] }, 'one', 'home', '?changes=two')).toMatchObject({
		id: 'two',
		files: 0
	});
});

it('orders stacks by upstream branches and keeps forks and repository boundaries distinct', () => {
	const detail = (number: string, branch: string, base: string) => ({
		number,
		branch,
		base,
		title: branch,
		url: null,
		state: 'open' as const,
		draft: false,
		checks: null,
		review: null
	});
	const pullDetails = {
		'1': detail('1', 'images', 'design'),
		'2': detail('2', 'other', 'main'),
		'3': detail('3', 'design', 'main'),
		'4': detail('4', 'render', 'images'),
		'5': detail('5', 'api', 'design'),
		'other#3': detail('3', 'design', 'main')
	};
	const team = {
		...chat,
		members: [],
		work: [],
		pullDetails,
		pulls: Object.entries(pullDetails).map(([key, p]) => ({
			number: p.number,
			title: p.title,
			state: p.state,
			repoId: key.includes('#') ? 'other' : undefined
		}))
	};
	const work = groupWork(team);
	expect(work.cards.map((c) => c.card)).toEqual(['#2', '#3', '#1', '#4', '#5', 'other#3']);
	expect(work.pullsByBase.get(undefined)?.map(keyOf)).toEqual(['#2', '#3', 'other#3']);
	expect(work.pullsByBase.get('#3')?.map(keyOf)).toEqual(['#1', '#5']);
	expect(work.pullsByBase.get('#1')?.map(keyOf)).toEqual(['#4']);
	expect(work.stacks.get('#1')).toMatchObject({ base: { card: '#3' }, fork: true, lanes: 1 });
	expect(work.stacks.get('#4')).toMatchObject({ base: { card: '#1' }, fork: false, lanes: 1 });
	expect(work.stacks.get('#5')).toMatchObject({ base: { card: '#3' }, lanes: 0 });
	pullDetails['1'].base = 'main';
	expect(groupWork(team).stacks.get('#1')?.base).toBeUndefined();
	pullDetails['1'].base = 'render';
	expect(groupWork(team).stacks.has('#4')).toBe(false);
	expect(groupWork(team).pullsByBase.get(undefined)?.map(keyOf)).toContain('#4');
	pullDetails['2'].branch = 'design';
	expect(groupWork(team).stacks.size).toBe(0);
});
