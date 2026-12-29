import { beforeEach, expect, it, vi } from 'vitest';
import type { ForgeMessage } from '@geordi/protocol';
import { RESUME } from '@geordi/ui/actions';
import { EventStore, type GeordiEvent } from './events/index.ts';
import { createRepos } from './repos.ts';
import { createWorkspaces } from './workspaces.ts';
import { views } from './views.ts';
import type { WorktreeStanding } from './standings.ts';
import {
	restoreMissingWorktree,
	continueTeamWork,
	dismissTeamPull,
	requestWorkspaceAction
} from './workspace-actions.ts';
import { continueWorkspace, archiveWorkspace, tryUpdateWorkspace } from './app.ts';

vi.mock('./app.ts', () => ({
	workspaces: () => domain,
	standings: () => ({
		get: state,
		sidebar: state,
		state,
		look,
		address: () => undefined,
		reported
	}),
	hub: () => ({ request, background }),
	tryUpdateWorkspace: vi.fn(),
	continueWorkspace: vi.fn(),
	archiveWorkspace: vi.fn()
}));

let domain: ReturnType<typeof createWorkspaces>;
const request = vi.fn();
const background = vi.fn();
const look = vi.fn();
const reported = vi.fn();
const trees = new Map<string, WorktreeStanding>();
const state = (key: string) => trees.get(key) ?? null;

beforeEach(() => {
	trees.clear();
	vi.resetAllMocks();
	background.mockReturnValue([]);
});

function setup(refreshAction?: (tree: string) => Promise<WorktreeStanding | undefined>) {
	const store = new EventStore<GeordiEvent>(':memory:');
	const repos = createRepos(store);
	store.append({
		type: 'repo.registered',
		stream: 'repo:r',
		data: { id: 'r', name: 'Rooms', path: '/repo' }
	});
	const sent: ForgeMessage[] = [];
	const dispatch = (message: ForgeMessage) => (sent.push(message), true);
	domain = createWorkspaces(store, repos, dispatch, { refreshAction });
	const lead = domain.create({
		repoId: 'r',
		agent: 'claude',
		teamChat: true,
		prompt: '',
		roster: ['Lead', 'Developer'].map((label) => ({
			name: label.toLowerCase(),
			label,
			agent: 'claude',
			description: label
		}))
	});
	const dev = domain.teamChat(lead)!.members[1].id;
	function checkout(id: string) {
		domain.record(id, { kind: 'worktree', path: '/wt/' + id, branch: 'rooms' });
		const standing: WorktreeStanding = {
			changes: {
				branch: 'rooms',
				files: [],
				uncommitted: 0,
				unpushed: 0,
				landed: false,
				incoming: { branch: 'main', commits: 1 }
			},
			unavailable: null,
			missing: false,
			checking: false,
			upstreamProblem: null,
			version: 1,
			upstream: {
				repo: 'acme/demo',
				repoUrl: 'https://github.com/acme/demo',
				forge: 'github',
				branch: 'rooms',
				pushed: true,
				createUrl: null,
				pull: {
					number: '42',
					title: 'Rooms',
					state: 'open',
					url: null,
					draft: false,
					base: 'main',
					checks: { state: 'failure', total: 3, failed: 1, url: null },
					review: null
				}
			}
		};
		trees.set(id, standing);
		const ribbon = views.pullActions(id).read()!;
		const { number, branch, revision } = ribbon;
		return { standing, pull: { number, branch, revision } };
	}
	return {
		lead,
		dev,
		sent,
		checkout,
		replay: () => createWorkspaces(store, repos, dispatch, { refreshAction })
	};
}

it('addresses the PR creator on a shared checkout and stores one user post across replay', async () => {
	const { lead, dev, sent, checkout, replay } = setup();
	const { pull } = checkout(lead);
	domain.agents.postMessage(dev, 'Opened', [], {
		createdPulls: ['https://github.com/acme/demo/pull/42']
	});
	await requestWorkspaceAction(lead, 'Fix #42', 'fix-checks', pull);
	await requestWorkspaceAction(lead, 'Fix #42', 'fix-checks', pull);
	expect(sent.filter((m) => m.type === 'agent.message')).toMatchObject([
		{ workspaceId: dev, worktreeId: lead, prompt: 'Fix #42' }
	]);
	expect(views.pullActions(lead).read()?.pending).toEqual(['fix-checks']);
	const chat = replay().teamChat(lead)!;
	expect(chat.posts).toHaveLength(2);
	expect(chat.posts.at(-1)).toMatchObject({
		author: null,
		text: 'Fix #42',
		mentions: [dev],
		reference: { pull: '42', worktreeId: lead }
	});
});

it('posts immediately and queues only on the busy session that owns this checkout', async () => {
	const { lead, dev, sent, checkout, replay } = setup();
	const tree = domain.agents.postMessage(lead, 'Build', [dev], { worktree: 'own' }).worktreeId!;
	const { pull } = checkout(tree);
	await requestWorkspaceAction(tree, 'Address review', 'address-review', pull);
	expect(domain.summary(tree).queue).toEqual(['Address review']);
	expect(domain.summary(dev).queue).toEqual([]);
	const post = domain.teamChat(lead)!.posts.at(-1);
	expect(post).toMatchObject({
		author: null,
		mentions: [dev],
		recipientSessions: [tree],
		reference: { pull: '42', worktreeId: tree }
	});
	domain.record(tree, { kind: 'turn.completed' });
	expect(sent.at(-1)).toMatchObject({
		workspaceId: tree,
		worktreeId: tree,
		prompt: 'Address review'
	});
	expect(domain.summary(tree).activeAction).toBe('address-review');
	expect(
		replay()
			.teamChat(lead)!
			.posts.map((p) => p.text)
	).toEqual(['Build', 'Address review']);
});

it.each(['pending', 'success', 'closed', 'other PR', 'other branch'] as const)(
	'skips a queued repair after %s and delivers the following message',
	async (change) => {
		const refresh = vi.fn(async (tree: string) => trees.get(tree));
		const { lead, sent, checkout, replay } = setup(refresh);
		const { pull, standing } = checkout(lead);
		domain.send(lead, 'Already working');
		await requestWorkspaceAction(lead, 'Fix errors', 'fix-checks', pull);
		await requestWorkspaceAction(lead, 'Fix errors', 'fix-checks', pull);
		expect(views.pullActions(lead).read()?.queued).toEqual(['fix-checks']);
		domain.send(lead, 'Next');
		expect(domain.summary(lead).queue).toEqual(['Fix errors', 'Next']);
		expect(refresh).not.toHaveBeenCalled();
		const pr = standing.upstream!.pull!;
		if (change === 'other PR') pr.number = '43';
		else if (change === 'other branch') standing.changes!.branch = 'other';
		else if (change === 'closed') pr.state = 'closed';
		else pr.checks!.state = change;
		domain = replay();
		domain.record(lead, { kind: 'turn.completed' });
		await vi.waitFor(() => expect(sent.at(-1)).toMatchObject({ prompt: 'Next' }));
		expect(refresh).toHaveBeenCalledWith(lead);
		expect(sent.filter((m) => m.type === 'agent.message')).toHaveLength(2);
		expect(domain.summary(lead).queue).toEqual([]);
		expect(replay().teamChat(lead)!.posts.at(-1)).toMatchObject({
			skipped: true,
			text: 'Fix errors'
		});
	}
);

it('delivers a repair once if checks still fail on the same PR', async () => {
	const { lead, sent, checkout } = setup(async (tree) => trees.get(tree));
	const { pull } = checkout(lead);
	domain.send(lead, 'Build');
	await requestWorkspaceAction(lead, 'Fix errors', 'fix-checks', pull);
	domain.record(lead, { kind: 'turn.completed' });
	await vi.waitFor(() => expect(sent.at(-1)).toMatchObject({ prompt: 'Fix errors' }));
	expect(domain.summary(lead).activeAction).toEqual('fix-checks');
	expect(views.pullActions(lead).read()?.queued).toBeUndefined();
	expect(views.pullActions(lead).read()?.pending).toEqual(['fix-checks']);
});

it('keeps an unverifiable request until a fresh answer arrives', async () => {
	vi.useFakeTimers();
	try {
		const refresh = vi.fn(async (tree: string) => trees.get(tree)).mockResolvedValueOnce(undefined);
		const { lead, sent, checkout } = setup(refresh);
		const { pull } = checkout(lead);
		domain.send(lead, 'Build');
		await requestWorkspaceAction(lead, 'Fix errors', 'fix-checks', pull);
		domain.record(lead, { kind: 'turn.completed' });
		await vi.advanceTimersByTimeAsync(1);
		expect(domain.summary(lead).queue).toEqual(['Fix errors']);
		expect(sent.at(-1)).toMatchObject({ prompt: 'Build' });
		await vi.advanceTimersByTimeAsync(30_000);
		expect(sent.at(-1)).toMatchObject({ prompt: 'Fix errors' });
	} finally {
		vi.useRealTimers();
	}
});

it('does not deliver an action withdrawn during its refresh', async () => {
	const read = Promise.withResolvers<WorktreeStanding>();
	const { lead, sent, checkout } = setup(() => read.promise);
	const { pull, standing } = checkout(lead);
	domain.send(lead, 'Build');
	await requestWorkspaceAction(lead, 'Fix errors', 'fix-checks', pull);
	domain.send(lead, 'Next');
	domain.record(lead, { kind: 'turn.completed' });
	domain.dequeue(lead, 0, 'Fix errors');
	read.resolve(standing);
	await vi.waitFor(() => expect(sent.at(-1)).toMatchObject({ prompt: 'Next' }));
	expect(sent.filter((m) => m.type === 'agent.message')).toHaveLength(2);
});

it('retries only the failed session before the first Git report, even across checkouts', async () => {
	const { lead, dev, sent, replay } = setup();
	const tree = domain.agents.postMessage(lead, 'Build', [dev], { worktree: 'own' }).worktreeId!;
	domain.postToTeam(lead, 'Review', [dev], { worktree: lead });
	domain.postToTeam(lead, 'Plan', []);
	for (const id of [lead, dev, tree])
		domain.record(id, { kind: 'turn.failed', error: 'Lost connection' });
	for (const id of [tree, dev, lead]) {
		await requestWorkspaceAction(id, 'Resume', 'retry');
		expect(sent.at(-1)).toMatchObject({
			workspaceId: id,
			worktreeId: id === dev ? lead : id,
			prompt: 'Resume'
		});
		await expect(requestWorkspaceAction(id, 'Resume', 'retry')).rejects.toMatchObject({
			status: 409
		});
	}
	expect(
		replay()
			.teamChat(lead)!
			.posts.filter((p) => p.text === 'Resume')
	).toMatchObject([
		{ mentions: [dev], recipientSessions: [tree] },
		{ mentions: [dev] },
		{ mentions: [lead] }
	]);
	domain.record(lead, { kind: 'turn.failed', error: 'Stopped' });
	await expect(requestWorkspaceAction(lead, 'Resume', 'retry')).rejects.toMatchObject({
		status: 409
	});
});

it('retries for want of a login only once nothing runs in the background', async () => {
	const { sent } = setup();
	const error = 'This session was not authenticated with one of your authorized hardware keys.';
	const id = domain.create({ repoId: 'r', agent: 'codex', prompt: 'Go' });
	domain.record(id, { kind: 'resume', id: 'thread' });
	domain.record(id, { kind: 'text', text: 'On it' });
	domain.record(id, { kind: 'turn.failed', error });
	background.mockReturnValue([{ id: 'server' }]);
	const before = sent.length;
	await expect(requestWorkspaceAction(id, 'Carry on', 'retry')).rejects.toMatchObject({
		status: 409
	});
	expect(sent).toHaveLength(before);
	background.mockReturnValue([]);
	await requestWorkspaceAction(id, 'Carry on', 'retry');
	expect(sent.at(-1)).toMatchObject({ workspaceId: id, resumeId: 'thread', prompt: 'Carry on' });
});

it('syncs an otherwise clean checkout and rejects a click after it catches up', async () => {
	const { lead, checkout } = setup();
	const { standing } = checkout(lead);
	standing.upstream!.pull = null;
	const ribbon = views.pullActions(lead).read()!;
	expect(ribbon.actions).toMatchObject([{ id: 'merge-upstream', incomingCommits: 1 }]);
	expect(ribbon.standing?.label).toBe('Behind base branch');
	vi.mocked(tryUpdateWorkspace).mockResolvedValueOnce(true);
	const sync = () => requestWorkspaceAction(lead, 'Sync', 'merge-upstream', ribbon);
	await sync();
	expect(domain.teamChat(lead)!.posts).toEqual([]);
	standing.changes!.incoming = null;
	await expect(sync()).rejects.toMatchObject({ status: 409 });
	expect(tryUpdateWorkspace).toHaveBeenCalledTimes(1);
});

it('takes up a failed turn only once, however often it is clicked, without a team too', async () => {
	const { sent } = setup();
	const id = domain.create({ repoId: 'r', agent: 'claude', prompt: 'Build' });
	expect(domain.teamRoot(id)).toBeFalsy();
	domain.record(id, { kind: 'turn.failed', error: 'Gone', interrupted: true });
	await requestWorkspaceAction(id, RESUME.prompt, RESUME.id);
	const count = sent.length;
	await expect(requestWorkspaceAction(id, RESUME.prompt, RESUME.id)).rejects.toMatchObject({
		status: 409
	});
	expect(sent).toHaveLength(count);
	expect(domain.summary(id).queue).toEqual([]);
});

it('retries the failed turn even when another teammate opened the PR', async () => {
	const { lead, dev, sent, checkout } = setup();
	const { pull } = checkout(lead);
	domain.agents.postMessage(dev, 'Opened', [], {
		createdPulls: ['https://github.com/acme/demo/pull/42']
	});
	domain.postToTeam(lead, 'Check the result', []);
	domain.record(lead, { kind: 'turn.failed', error: 'Lost connection' });
	const retry = views.pullActions(lead).read()!.actions[0];
	expect(retry.id).toBe('retry');
	await requestWorkspaceAction(lead, retry.prompt!, retry.id, pull);
	expect(sent.at(-1)).toMatchObject({ workspaceId: lead, prompt: retry.prompt });
	expect(domain.teamChat(lead)!.posts.at(-1)).toMatchObject({
		mentions: [lead],
		reference: { pull: '42', worktreeId: lead }
	});
});

it('keeps a local action on its worktree before a PR exists', async () => {
	const { lead, checkout } = setup();
	const { standing } = checkout(lead);
	standing.upstream!.pull = null;
	await requestWorkspaceAction(lead, 'Open a PR', 'create-pull');
	expect(domain.teamChat(lead)!.posts).toMatchObject([
		{ mentions: [lead], text: 'Open a PR', reference: { worktree: lead, branch: 'rooms' } }
	]);
});

it('posts Sync only when Git needs an agent and rechecks the PR after Git returns', async () => {
	const { lead, checkout } = setup();
	const { pull, standing } = checkout(lead);
	vi.mocked(tryUpdateWorkspace)
		.mockResolvedValueOnce(true)
		.mockImplementationOnce(async () => {
			standing.changes!.branch = 'other';
			return false;
		})
		.mockResolvedValueOnce(false);
	const sync = () => requestWorkspaceAction(lead, 'Sync', 'merge-upstream', pull);
	await sync();
	await expect(sync()).rejects.toMatchObject({ status: 409 });
	expect(domain.teamChat(lead)!.posts).toEqual([]);
	standing.changes!.branch = 'rooms';
	await sync();
	expect(domain.teamChat(lead)!.posts).toMatchObject([
		{ mentions: [lead], text: 'Sync', reference: { pull: '42', worktreeId: lead } }
	]);
	expect(domain.summary(lead).activeAction).toBe('merge-upstream');
});

it('rejects stale ribbon clicks before posting or starting Git', async () => {
	const { lead, checkout, sent } = setup();
	const { pull } = checkout(lead);
	for (const change of [{ number: '43' }, { branch: 'other' }, { revision: 'older' }])
		await expect(
			requestWorkspaceAction(lead, 'Sync', 'merge-upstream', { ...pull, ...change })
		).rejects.toMatchObject({ status: 409 });
	expect(tryUpdateWorkspace).not.toHaveBeenCalled();
	expect(domain.teamChat(lead)!.posts).toEqual([]);
	expect(sent).toEqual([]);
});

it('keeps classic workspace requests in the agent conversation', async () => {
	const { sent } = setup();
	const id = domain.create({ repoId: 'r', agent: 'claude', prompt: '' });
	await requestWorkspaceAction(id, 'Fix', 'fix-checks');
	expect(sent.at(-1)).toMatchObject({ workspaceId: id, prompt: 'Fix' });
	expect(domain.summary(id).activeAction).toBe('fix-checks');
});

it('offers Create PR on a branch and rejects the old action once a PR opens', async () => {
	const { lead, checkout, replay } = setup();
	const { standing } = checkout(lead);
	const upstream = standing.upstream!;
	const pull = upstream.pull;
	upstream.pull = null;
	const view = views.pullActions(lead);
	standing.changes!.incoming = null;
	expect(view.read()).toBeNull();
	standing.changes!.unpushed = 1;
	const branch = view.read()!;
	expect(branch.actions.map((a) => a.id)).toContain('create-pull');
	expect(branch.number).toBeNull();
	upstream.pull = pull;
	await expect(
		requestWorkspaceAction(lead, 'Publish', 'create-pull', branch)
	).rejects.toMatchObject({ status: 409 });
	upstream.pull = null;
	await requestWorkspaceAction(lead, 'Publish', 'create-pull', branch);
	expect(replay().teamChat(lead)!.posts.at(-1)).toMatchObject({
		mentions: [lead],
		reference: { worktree: lead, branch: 'rooms' }
	});
});

it('dismisses only a finished PR of the team, and never its worktree', async () => {
	const { lead, dev, checkout } = setup();
	const tree = domain.agents.postMessage(lead, 'Rooms', [dev], { worktree: 'own' }).worktreeId!;
	const pull = checkout(tree).standing.upstream!.pull!;
	const archived = () => domain.teamChat(lead)!.archivedPulls ?? [];
	await expect(dismissTeamPull(lead, '42')).rejects.toMatchObject({ status: 409 });
	await expect(dismissTeamPull(lead, '7')).rejects.toMatchObject({ status: 409 });
	expect(archived()).toEqual([]);

	pull.state = 'closed';
	await dismissTeamPull(lead, '42');
	pull.number = '43';
	pull.state = 'merged';
	await dismissTeamPull(lead, '43');
	expect(archived()).toEqual(['42', '43']);
	expect(archiveWorkspace).not.toHaveBeenCalled();
});

it('dismisses only confirmed finished reports from the matching repository', async () => {
	const { lead, checkout } = setup();
	checkout(lead);
	domain.agents.postMessage(lead, 'Opened', [], {
		createdPulls: ['https://github.com/acme/demo/pull/7', 'https://github.com/other/demo/pull/8']
	});
	const dismiss = (number: string) => dismissTeamPull(lead, number);
	await expect(dismiss('8')).rejects.toMatchObject({ status: 409 });
	// Not looked up yet, then open.
	await expect(dismiss('7')).rejects.toMatchObject({ status: 409 });
	reported.mockReturnValue({ number: '7', state: 'open' });
	await expect(dismiss('7')).rejects.toMatchObject({ status: 409 });
	expect(domain.teamChat(lead)!.archivedPulls).toBeUndefined();
	reported.mockReturnValue({ number: '7', state: 'merged' });
	await dismiss('7');
	expect(reported.mock.calls.every(([, number]) => number === '7')).toBe(true);
	expect(domain.teamChat(lead)!.archivedPulls).toEqual(['7']);
	expect(archiveWorkspace).not.toHaveBeenCalled();
});

it('dismisses a merged PR and still lets the team continue in its checkout', async () => {
	const { lead, dev, checkout } = setup();
	const tree = domain.agents.postMessage(lead, 'Rooms', [dev], { worktree: 'own' }).worktreeId!;
	checkout(tree).standing.upstream!.pull!.state = 'merged';
	await dismissTeamPull(lead, '42');
	expect(archiveWorkspace).not.toHaveBeenCalled();
	expect(domain.teamChat(lead)!.archivedPulls).toEqual(['42']);
	await continueTeamWork({
		workspaceId: lead,
		worktreeId: tree,
		branch: 'rooms',
		pullNumber: '42'
	});
	expect(continueWorkspace).toHaveBeenCalledWith(tree, null, { branch: 'rooms', pullNumber: '42' });
});

it('continues only the exact current checkout of a finished team PR', async () => {
	const { lead, dev, checkout } = setup();
	const tree = domain.agents.postMessage(lead, 'Rooms', [dev], { worktree: 'own' }).worktreeId!;
	const { standing } = checkout(tree);
	const pull = standing.upstream!.pull!;
	const target = { workspaceId: lead, worktreeId: tree, branch: 'rooms', pullNumber: '42' };
	const refused = async (args: typeof target & { repoId?: string }) =>
		expect(continueTeamWork(args)).rejects.toMatchObject({ status: 409 });
	await refused(target);
	pull.state = 'merged';
	await refused({ ...target, repoId: 'other' });
	await refused({ ...target, worktreeId: lead });
	await refused({ ...target, branch: 'old' });
	await refused({ ...target, pullNumber: '43' });
	standing.missing = true;
	await refused(target);
	standing.missing = false;
	expect(continueWorkspace).not.toHaveBeenCalled();
	await continueTeamWork(target);
	expect(continueWorkspace).toHaveBeenCalledWith(tree, null, { branch: 'rooms', pullNumber: '42' });
	pull.state = 'closed';
	standing.changes!.uncommitted = 2;
	await continueTeamWork(target);
	expect(continueWorkspace).toHaveBeenCalledTimes(2);
	domain.continued(tree, 'next');
	await refused(target);
	expect(continueWorkspace).toHaveBeenCalledTimes(2);
});

it('routes an action of a classic workspace to its session and rejects a stale checkout', async () => {
	const { sent, checkout, replay } = setup();
	const id = domain.create({ repoId: 'r', agent: 'claude', prompt: '' });
	const { pull } = checkout(id);
	await expect(
		requestWorkspaceAction(id, 'Fix #42', 'fix-checks', { ...pull, branch: 'old' })
	).rejects.toMatchObject({ status: 409 });
	await requestWorkspaceAction(id, 'Fix #42', 'fix-checks', pull);
	expect(sent.filter((m) => m.type === 'agent.message')).toMatchObject([
		{ workspaceId: id, worktreeId: id, prompt: 'Fix #42' }
	]);
	expect(replay().workspaceChat(id)).toMatchObject({ legacy: true, posts: [] });
	expect(domain.teamRoot(id)).toBeUndefined();
});

it('restores a missing checkout from its branch and releases the hold after a failed attempt', async () => {
	const { lead, dev, checkout } = setup();
	const { standing } = checkout(lead);
	await expect(restoreMissingWorktree(lead)).rejects.toMatchObject({ status: 409 });
	standing.missing = true;
	await expect(restoreMissingWorktree(dev)).rejects.toMatchObject({ status: 409 });
	expect(request).not.toHaveBeenCalled();
	request.mockRejectedValueOnce(new Error('The local branch rooms is missing.'));
	await expect(restoreMissingWorktree(lead)).rejects.toThrow('branch rooms is missing');
	expect(look).not.toHaveBeenCalled();
	request.mockResolvedValueOnce({ path: '/restored', branch: 'rooms' });
	const pending = restoreMissingWorktree(lead);
	await expect(restoreMissingWorktree(lead)).rejects.toThrow();
	await pending;
	expect(request).toHaveBeenCalledTimes(2);
	expect(request).toHaveBeenCalledWith(
		expect.objectContaining({
			kind: 'prepareWorktree',
			worktreeId: lead,
			branch: 'rooms',
			requireBranch: true
		}),
		90000
	);
	expect(domain.summary(lead).worktree).toMatchObject({ path: '/restored', branch: 'rooms' });
	expect(look).toHaveBeenCalledWith(lead);
});

it('refuses recovery while another agent in the checkout is working', async () => {
	const { lead, dev, checkout } = setup();
	checkout(lead).standing.missing = true;
	domain.record(dev, { kind: 'turn.started' });
	await expect(restoreMissingWorktree(lead)).rejects.toMatchObject({ status: 409 });
	expect(request).not.toHaveBeenCalled();
});
