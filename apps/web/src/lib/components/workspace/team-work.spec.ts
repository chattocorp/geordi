import { expect, it } from 'vitest';
import {
	groupWork,
	workDestination,
	referenceFor,
	isBusy,
	isActive,
	isWorking,
	pullOverview,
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

it('counts turns and subagents as work, but not commands in the background or questions', () => {
	const idle = chat.members[0];
	const running = { ...idle, status: 'running' as const };
	const asking = { ...running, asking: true };
	expect(isBusy(running)).toBe(true);
	expect(isBusy(asking)).toBe(true);
	expect(isWorking(asking)).toBe(false);
	const command = { ...idle, backgroundCount: 1 };
	expect(isBusy(command)).toBe(true);
	expect(isActive(command)).toBe(false);
	expect(isWorking(command)).toBe(false);
	expect(isWorking({ ...command, subagentCount: 1 })).toBe(true);
	expect(isWorking({ ...command, subagentCount: 1, archived: true })).toBe(false);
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

it('keeps the same PR number in two repositories apart, also in saved references', () => {
	const local = { ...chat.pulls[0], recipientId: 'one' };
	const other = { ...chat.pulls[0], repoId: 'client' };
	const tree = { ...chat.work[1], repoId: 'client' };
	const multi = { ...chat, pulls: [local, other], work: [chat.work[0], tree] };
	const roster = teamRoster(multi);
	expect(roster.checkouts.map((c) => c.linked)).toEqual([local, other]);
	expect(roster.checkoutsFor.get('client#1')?.map((c) => c.tree)).toEqual(['two']);
	const work = groupWork(multi, undefined, roster);
	expect(work.entries.map((entry) => entry.key)).toEqual(['#1', 'client#1']);
	expect(work.forItem(tree)).toBe(work.entries[1]);
	expect(resolveReference(multi, referenceFor(other))).toBe(other);
	expect(resolveReference(multi, { pull: '1' })).toBe(local);
});

it('compares both checkouts of a pull request with it, and a finished one with none', () => {
	const work = groupWork(chat);
	expect(work.entries.map((entry) => entry.key)).toEqual(['#1', '#2', '#3']);
	for (const item of [...chat.work, chat.pulls[0]])
		expect(work.forItem(item)).toBe(work.entries[0]);
	expect(work.forItem(chat.pulls[0]).trees).toEqual(chat.work);
	expect(work.forItem(chat.pulls[1]).trees).toEqual([]);
});

it('reviews a reported PR without making it one of the team', () => {
	const pull = {
		number: '4',
		title: 'Reported work',
		state: 'merged' as const,
		reported: true as const
	};
	const work = groupWork({ ...chat, pulls: [...chat.pulls, pull] }, pull);
	expect(work.selected).toBe(pull);
	expect(work.entries.map((c) => c.key)).toEqual(['#1', '#2', '#3']);
	expect(work.pullsByBase.get(undefined)).toContain(pull);
	// Nor does a saved one that is yet to be looked up again.
	expect(groupWork(chat, pull).entries.map((c) => c.key)).toEqual(['#1', '#2', '#3']);
});

it('stacks a reported PR on the one whose branch it is based on', () => {
	const details = { title: '', url: null, draft: false, checks: null, review: null };
	const base = { ...chat.pulls[0], state: 'open' as const };
	const pull = { number: '4', title: 'Next', state: 'open' as const, reported: true as const };
	const { pullsByBase } = groupWork({
		...chat,
		pulls: [base, pull],
		pullDetails: {
			'1': { ...details, number: '1', state: 'open', base: 'main', branch: 'rooms' },
			'4': { ...details, number: '4', state: 'open', base: 'rooms', branch: 'topics' }
		}
	});
	expect(pullsByBase.get('#1')).toEqual([pull]);
	expect(pullsByBase.get(undefined)).toEqual([base]);
});

it('keeps an open pull from a saved draft in view until it is closed', () => {
	const saved = { number: '4', title: 'Archived work', state: 'merged' as const };
	expect(groupWork(chat, saved).entries.map((entry) => entry.key)).toEqual([
		'#1',
		'#2',
		'#3',
		'#4'
	]);
	expect(groupWork(chat).entries.map((entry) => entry.key)).toEqual(['#1', '#2', '#3']);
	expect(groupWork(chat, chat.pulls[0]).entries).toHaveLength(groupWork(chat).entries.length);
});

it('keeps checkouts in the order they were made, whether anyone works there or not', () => {
	const busy = { ...chat.members[0], id: 'busy', worktreeId: 'busy', status: 'running' as const };
	const idle = { ...busy, id: 'idle', worktreeId: 'idle', status: 'idle' as const };
	const roster = teamRoster({ ...chat, members: [...chat.members, idle, busy] });
	expect(roster.checkouts.map((c) => c.tree)).toEqual(['one', 'two', 'idle', 'busy']);
	expect(roster.checkouts[1].agents.map((m) => m.id)).toEqual(['two', 'reviewer', 'unused']);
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
	const extra = { owner: 'one', path: 'other', branch: 'rooms', pull: '1' };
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

it('keeps finished PRs without a checkout in the order they were shared until dismissed', () => {
	const pulls = [chat.pulls[2], chat.pulls[0], chat.pulls[1]];
	expect(teamRoster({ ...chat, pulls }).history.map(keyOf)).toEqual(['#1', '#3', '#2']);
	const archived = [{ ...chat.pulls[2], archived: true as const }, chat.pulls[0], chat.pulls[1]];
	expect(teamRoster({ ...chat, pulls: archived }).history.map(keyOf)).toEqual(['#1', '#2']);
	expect(groupWork({ ...chat, pulls: archived }).entries.map((e) => e.key)).toEqual(['#1', '#2']);
});

it('keeps a checkout in its place from its first turn to a merged PR', () => {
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
		expect(teamRoster(step).checkouts.map((c) => c.tree)).toEqual([lead.id, dev.id]);
	// Local work of its own again is compared beside the merged PR.
	const again = groupWork({ ...team, work: [local], pulls: [{ ...pull, state: 'merged' }] });
	expect(again.entries.map((entry) => entry.key)).toEqual([dev.id, '#1']);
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

it('shows a checkout before Git reports a branch, without adding an empty comparison', () => {
	const [lead, , reviewer] = chat.members;
	const busy = { ...reviewer, worktreeId: lead.id, branch: undefined, backgroundCount: 1 };
	const members = [{ ...lead, branch: undefined }, busy];
	const research = { ...chat, members, work: [], pulls: [] };
	expect(groupWork(research).entries).toEqual([]);
	expect(teamRoster(research).checkouts).toMatchObject([{ tree: lead.id, agents: members }]);
});

it('keeps the sessions of one teammate with their own checkouts as a PR and a diff arrive', () => {
	const [lead, dev] = chat.members;
	const first = { ...dev, status: 'running' as const };
	const second = { ...first, worktreeId: 'new', sessionId: 'new' };
	const members = [lead, { ...second, sessions: [first, second] }];
	const pulls = [{ ...chat.pulls[0], worktreeId: 'new' }];
	for (const step of [
		{ work: [], pulls: [] },
		{ work: [], pulls },
		{ work: [{ ...tree, id: 'new' }], pulls }
	]) {
		const { checkouts } = teamRoster({ ...chat, members, ...step });
		expect(checkouts.map((c) => c.agents)).toEqual([[lead], [first], [second]]);
		expect(checkouts.map((c) => c.linked)).toEqual([undefined, undefined, step.pulls[0]]);
	}
});

it('a saved PR cannot claim the same checkout on a different branch', () => {
	const saved = { ...chat.pulls[2], worktreeId: 'one', recipientId: 'one' };
	const work = groupWork({ ...chat, work: [], pulls: [] }, saved);
	expect(work.entries).toEqual([
		{ key: '#3', item: { ...saved, worktreeId: undefined }, trees: [] }
	]);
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
	expect(work.pullsByBase.get(undefined)?.map(keyOf)).toEqual(['#2', '#3', 'other#3']);
	expect(work.pullsByBase.get('#3')?.map(keyOf)).toEqual(['#1', '#5']);
	expect(work.pullsByBase.get('#1')?.map(keyOf)).toEqual(['#4']);
	pullDetails['1'].base = 'main';
	expect(groupWork(team).pullsByBase.get(undefined)?.map(keyOf)).toContain('#1');
	pullDetails['1'].base = 'render';
	expect(groupWork(team).pullsByBase.get(undefined)?.map(keyOf)).toContain('#4');
	pullDetails['2'].branch = 'design';
	expect([...groupWork(team).pullsByBase.keys()]).toEqual([undefined]);
});
