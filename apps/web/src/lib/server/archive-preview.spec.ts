import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
	JOB_TERMINAL,
	type ForgeMessage,
	type PullRequest,
	type Upstream,
	type UpstreamBranch
} from '@geordi/protocol';
import { navigation, workspace } from './views.ts';
import { expect, it, vi } from 'vitest';
import {
	archiveWorkspace,
	concernsAboutArchiving,
	removeRepository,
	repos,
	standings,
	terminals,
	workspaces
} from './app.ts';

const { send, request, branchStanding } = vi.hoisted(() => ({
	branchStanding: vi.fn<(worktreeId: string) => Promise<Upstream | null>>(),
	send: vi.fn<(message: ForgeMessage) => boolean>(() => true),
	request: vi.fn<
		(request: { kind: string; worktreeId?: string; workspaceId?: string }) => Promise<unknown>
	>(async () => true)
}));

vi.mock('@geordi/upstream', async (original) => ({
	...(await original<typeof import('@geordi/upstream')>()),
	archiveStanding: async ({ local }: UpstreamBranch) => {
		const full = await branchStanding(local);
		if (!full?.pull) return full;
		return { ...full, pull: { ...full.pull, checks: null, review: null } };
	},
	branchStanding
}));
vi.mock('./daemons.ts', async (original) => ({
	...(await original<typeof import('./daemons.ts')>()),
	createHub: () => ({
		send,
		request,
		background: () => [],
		sessionModel: () => undefined,
		operations: () => [],
		harnesses: () => [],
		connected: () => []
	})
}));
vi.mock('./secret.ts', () => ({ loadSecret: () => 'test' }));
vi.mock('./events/index.ts', async (original) => {
	const events = await original<typeof import('./events/index.ts')>();
	const store = new events.EventStore(':memory:');
	return { ...events, store: () => store };
});

/** A repository registered from a fresh checkout. */
function repository() {
	const checkout = mkdtempSync(join(tmpdir(), 'geordi-archive-preview-'));
	execFileSync('git', ['init', '-q', checkout]);
	return repos().register(checkout);
}

it('archives an idle shell and a finished task without confirmation', async () => {
	const id = workspaces().create({ repoId: repository().id, agent: 'codex', prompt: '' });
	const shell = id + ':shell';
	const task = id + ':' + JOB_TERMINAL + 'web';
	terminals().opened(shell);
	terminals().opened(task, { job: 'web', command: 'pnpm dev' });

	terminals().ended(task, 0);
	request.mockResolvedValueOnce(false).mockResolvedValueOnce(false);
	const preview = await concernsAboutArchiving(id);
	expect(preview).toEqual({ concerns: [], discard: {}, stopAgents: false });
	expect(request).toHaveBeenCalledExactlyOnceWith({ kind: 'terminalActivity', workspaceId: id });
	await archiveWorkspace(id, preview.discard, null, preview.stopAgents, preview.stopProcesses);
	expect(send).toHaveBeenCalledWith({ type: 'terminal.close', terminalId: shell });
	expect(send).toHaveBeenCalledWith({ type: 'terminal.close', terminalId: task });
	expect(workspaces().summary(id).archivedAt).not.toBeNull();
});

it('does not inspect processes when there are no terminals', async () => {
	const id = workspaces().create({ repoId: repository().id, agent: 'codex', prompt: '' });
	request.mockClear();
	expect((await concernsAboutArchiving(id)).concerns).toEqual([]);
	expect(request).not.toHaveBeenCalled();
});

it('warns about a running task in a clean, idle workspace before closing anything', async () => {
	const id = workspaces().create({ repoId: repository().id, agent: 'codex', prompt: '' });
	const task = id + ':' + JOB_TERMINAL + 'web';
	terminals().opened(task, { job: 'web', command: 'pnpm dev' });
	request.mockResolvedValueOnce(true);
	const preview = await concernsAboutArchiving(id);
	expect(preview).toEqual({
		concerns: ['Running processes will be stopped.'],
		stopProcesses: [id],
		discard: {},
		stopAgents: false
	});
	expect(send).not.toHaveBeenCalledWith({ type: 'terminal.close', terminalId: task });
	expect(workspaces().summary(id).archivedAt).toBeNull();
	await archiveWorkspace(id, preview.discard, null, preview.stopAgents, preview.stopProcesses);
	expect(send).toHaveBeenCalledWith({ type: 'terminal.close', terminalId: task });
});

it('leaves a command started after the preview running until confirmed', async () => {
	const id = workspaces().create({ repoId: repository().id, agent: 'codex', prompt: '' });
	const shell = id + ':shell';
	terminals().opened(shell);
	request.mockResolvedValueOnce(false);
	const preview = await concernsAboutArchiving(id);
	expect(preview.concerns).toEqual([]);
	request.mockResolvedValueOnce(true);
	await expect(
		archiveWorkspace(id, preview.discard, null, preview.stopAgents, preview.stopProcesses)
	).rejects.toMatchObject({ status: 428 });
	expect(terminals().running(id)).toEqual(['shell']);
	expect(workspaces().summary(id).archivedAt).toBeNull();
	const fresh = await concernsAboutArchiving(id);
	expect(fresh.stopProcesses).toEqual([id]);
	await archiveWorkspace(id, fresh.discard, null, fresh.stopAgents, fresh.stopProcesses);
	expect(send).toHaveBeenCalledWith({ type: 'terminal.close', terminalId: shell });
});

it('refuses an agent archive that would stop a running command', async () => {
	const id = workspaces().create({ repoId: repository().id, agent: 'codex', prompt: '' });
	terminals().opened(id + ':shell');
	request.mockResolvedValueOnce(true);
	await expect(archiveWorkspace(id, {}, 'agent')).rejects.toMatchObject({ status: 409 });
	expect(terminals().running(id)).toEqual(['shell']);
	expect(workspaces().summary(id).archivedAt).toBeNull();
});

it('warns when the daemon cannot check an open shell', async () => {
	const id = workspaces().create({ repoId: repository().id, agent: 'codex', prompt: '' });
	terminals().opened(id + ':shell');
	request.mockRejectedValueOnce(new Error('Cannot inspect processes'));
	expect((await concernsAboutArchiving(id)).concerns).toEqual([
		'Any running terminal processes will be stopped.'
	]);
});

it('mentions running processes when a busy agent needs confirmation', async () => {
	const id = workspaces().create({ repoId: repository().id, agent: 'codex', prompt: 'Build' });
	terminals().opened(id + ':shell');
	expect(await concernsAboutArchiving(id)).toEqual({
		concerns: ['Busy agents will be stopped.', 'Running processes will be stopped.'],
		stopProcesses: [id],
		discard: {},
		stopAgents: true
	});
});

it('removes a repository with a shared worktree, preserving its conversations', async () => {
	const repo = repository();
	rmSync(repo.path, { recursive: true });
	const domain = workspaces();
	const id = domain.create({ repoId: repo.id, agent: 'codex', prompt: 'Review' });
	const helper = domain.agents.start(id, { worktree: 'shared', prompt: 'Read' }).id;
	domain.record(id, { kind: 'worktree', path: '/workspace', branch: 'review' });
	domain.record(helper, { kind: 'turn.completed' });
	// what the helper reported steers the agent, which reads it before its turn ends
	for (const [message] of [...send.mock.calls])
		if (message.type === 'agent.message' && message.workspaceId === id && message.deliveryId)
			domain.record(id, { kind: 'message.received', id: message.deliveryId });
	domain.record(id, { kind: 'turn.completed' });
	const job = id + ':' + JOB_TERMINAL + 'web';
	terminals().opened(job, { job: 'web', command: 'pnpm dev' });
	domain.lock(id, true);
	await expect(removeRepository(repo.id)).rejects.toMatchObject({ status: 409 });
	domain.lock(id, false);
	request.mockRejectedValueOnce(new Error('No daemon connected'));
	await expect(removeRepository(repo.id)).rejects.toMatchObject({
		body: { message: 'No daemon connected' }
	});
	expect(repos().get(repo.id)).toBeDefined();
	expect(domain.summary(id).archivedAt).toBeNull();
	domain.send(helper, 'Start another turn');
	domain.send(helper, 'Queued until later');
	domain.record(helper, { kind: 'turn.failed', error: 'Stopped' });
	const cleanup = Promise.withResolvers<{ branch: null }>();
	request.mockResolvedValueOnce({ text: 'Shared notes' }).mockImplementationOnce(async () => {
		// A background result starts and finishes a turn after the initial stop check.
		domain.record(helper, { kind: 'turn.started' });
		domain.record(helper, { kind: 'turn.completed' });
		expect(domain.get(helper)).toMatchObject({ status: 'idle', queue: ['Queued until later'] });
		return cleanup.promise;
	});
	const removal = removeRepository(repo.id);
	expect(() => domain.create({ repoId: repo.id, agent: 'codex', prompt: '' })).toThrow();
	cleanup.resolve({ branch: null });
	await removal;
	expect(request).toHaveBeenLastCalledWith(
		expect.objectContaining({
			kind: 'removeWorktree',
			worktreeId: id,
			removingRepository: true
		}),
		expect.any(Number)
	);
	expect(() => repos().get(repo.id)).toThrow();
	expect(send).toHaveBeenCalledWith({ type: 'terminal.close', terminalId: job });
	expect(domain.list(repo.id)).toEqual([]);
	expect(domain.summary(helper).archivedAt).toBeTruthy();
	expect(domain.archivedScratchpad(helper)).toBe('Shared notes');
});

it('keeps the team together when a second checkout has an open PR, even after a clean preview', async () => {
	const domain = workspaces();
	const lead = domain.create({
		repoId: repository().id,
		teamChat: true,
		prompt: '',
		agent: 'codex',
		roster: ['Coordinator', 'Developer', 'Reviewer'].map((label) => ({
			name: label.toLowerCase(),
			label,
			agent: 'codex',
			description: label
		}))
	});
	const [, dev, reviewer] = domain.teamChat(lead)!.members;
	const tree = domain.agents.postMessage(lead, 'Split up the timeline', [dev.id], {
		worktree: 'own'
	}).worktreeId!;
	const review = domain.agents.postMessage(lead, 'Review it', [reviewer.id], { worktree: tree })
		.sessions![0];
	for (const id of [lead, tree])
		domain.record(id, { kind: 'worktree', path: '/wt/' + id, branch: id });
	for (const id of [tree, review]) domain.record(id, { kind: 'turn.completed' });
	let state: PullRequest['state'] = 'merged';
	const removed: string[] = [];
	branchStanding.mockImplementation(async (worktreeId) => ({
		repo: 'acme/demo',
		repoUrl: null,
		branch: worktreeId!,
		forge: 'github',
		pushed: true,
		createUrl: null,
		pull: {
			number: worktreeId === tree ? '4065' : '4064',
			state: worktreeId === tree ? state : 'merged',
			title: 'Cleanup',
			base: 'main',
			url: null,
			draft: false,
			review: null,
			body: 'private details',
			checks: { state: 'pending', total: 4, failed: 0, url: null }
		}
	}));
	request.mockImplementation(async ({ kind, worktreeId, workspaceId }) => {
		if (kind === 'terminalActivity') return workspaceId === review;
		if (kind === 'archiveState') return null;
		if (kind === 'archiveScratchpad') {
			expect(worktreeId).toBe(lead);
			return { text: 'Lead notes' };
		}
		if (kind === 'changes')
			return { branch: worktreeId, files: [], uncommitted: 0, unpushed: 0, landed: false };
		if (kind === 'upstreamBranch')
			return {
				remote: 'git@github.com:acme/demo.git',
				local: worktreeId!,
				branch: worktreeId!,
				sha: 'abc',
				tracked: true,
				defaultBranch: 'main'
			} satisfies UpstreamBranch;
		if (kind === 'removeWorktree') {
			removed.push(worktreeId!);
			return { branch: worktreeId };
		}
		throw new Error(kind);
	});
	const row = () =>
		navigation()
			.read()
			.workspaces.find((w) => w.id === lead);
	const preview = await concernsAboutArchiving(lead);
	expect(preview.concerns).toEqual([]);
	expect(row()?.actions).toMatchObject([{ id: 'archive' }]);
	terminals().opened(review + ':shell');
	expect((await concernsAboutArchiving(lead)).concerns).toEqual([
		'Running processes will be stopped.'
	]);
	terminals().exit(review + ':shell');
	state = 'open';
	// noticed since the preview, whose answer then no longer counts
	await standings().look(tree, { fresh: true });
	const blocked = { status: 409, body: { message: expect.stringMatching(/#4065/) } };
	await expect(archiveWorkspace(lead, preview.discard)).rejects.toMatchObject(blocked);
	await expect(concernsAboutArchiving(lead)).rejects.toMatchObject(blocked);
	expect(row()).toMatchObject({
		teamOpenPulls: 1,
		pull: { number: '4065', branch: tree },
		actions: [],
		standing: { label: 'Checks running' }
	});
	expect(JSON.stringify(row())).not.toContain('private details');
	domain.send(lead, 'Another task');
	send.mockClear();
	await expect(archiveWorkspace(lead, {}, null, true)).rejects.toMatchObject(blocked);
	expect(send).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'agent.stop' }));
	expect(removed).toEqual([]);
	for (const id of [lead, tree, dev.id, reviewer.id, review])
		expect(domain.summary(id).archivedAt).toBeNull();
	domain.record(lead, { kind: 'turn.completed' });
	state = 'merged';
	await standings().look(tree, { fresh: true });
	expect(row()?.actions).toMatchObject([{ id: 'archive' }]);
	await archiveWorkspace(lead, {});
	expect(removed).toEqual([tree, lead]);
	for (const id of [lead, tree, review]) expect(domain.archivedScratchpad(id)).toBe('Lead notes');
	expect(workspace(lead).read().archivedScratchpad).toBe('Lead notes');
});

it('only sends the reviewed version to the worktree that supplied it', async () => {
	const domain = workspaces();
	const lead = domain.create({ repoId: repository().id, agent: 'codex', prompt: 'Build' });
	const child = domain.agents.start(lead, { worktree: 'own', prompt: 'Test' }).id;
	for (const id of [child, lead]) {
		domain.record(id, { kind: 'worktree', path: '/wt/' + id, branch: id });
		for (const [message] of [...send.mock.calls])
			if (message.type === 'agent.message' && message.workspaceId === id && message.deliveryId)
				domain.record(id, { kind: 'message.received', id: message.deliveryId });
		domain.record(id, { kind: 'turn.completed' });
	}
	const versions = new Map([[child, 'first']]);
	const removals: unknown[] = [];
	request.mockImplementation(async (request) => {
		const { kind, worktreeId } = request;
		if (kind === 'changes')
			return {
				branch: worktreeId,
				files: [],
				uncommitted: versions.has(worktreeId!) ? 1 : 0,
				unpushed: 0,
				landed: false
			};
		if (kind === 'archiveState') return versions.get(worktreeId!) ?? null;
		if (kind === 'removeWorktree') {
			removals.push(request);
			return { branch: worktreeId };
		}
		return null;
	});
	const preview = await concernsAboutArchiving(lead);
	expect(preview.discard).toEqual({ [child]: 'first' });
	expect(preview.concerns).toContain('Uncommitted changes will be discarded.');
	versions.set(lead, 'later');
	await expect(archiveWorkspace(lead, preview.discard)).rejects.toMatchObject({ status: 412 });
	expect(removals).toEqual([]);
	const fresh = await concernsAboutArchiving(lead);
	await archiveWorkspace(lead, fresh.discard);
	expect(removals).toMatchObject([
		{ worktreeId: child, reviewed: 'first' },
		{ worktreeId: lead, reviewed: 'later' }
	]);
});

it('keeps the final scratchpad of a clean workspace even after a lost removal reply', async () => {
	const domain = workspaces();
	const id = domain.create({ repoId: repository().id, agent: 'codex', prompt: '' });
	domain.record(id, { kind: 'worktree', path: '/wt/' + id, branch: id });
	let gone = false;
	const notes = '## Decisions\n\nKeep the original branch.\n';
	request.mockImplementation(async ({ kind }) => {
		if (kind === 'changes')
			return { branch: id, files: [], uncommitted: 0, unpushed: 0, landed: false };
		if (kind === 'archiveScratchpad') return gone ? null : { text: notes };
		if (kind === 'removeWorktree') {
			if (!gone) {
				gone = true;
				throw new Error('Lost reply');
			}
			return { branch: id };
		}
		return null;
	});
	const preview = await concernsAboutArchiving(id);
	expect(preview.concerns).toEqual([]);
	await expect(archiveWorkspace(id, preview.discard)).rejects.toMatchObject({ status: 422 });
	expect(domain.archivedScratchpad(id)).toBeUndefined();
	await archiveWorkspace(id, preview.discard);
	expect(workspace(id).read().archivedScratchpad).toBe(notes);
	expect(domain.summary(id)).not.toHaveProperty('savedScratchpad');
	domain.restore(id);
	domain.archive(id);
	expect(domain.archivedScratchpad(id)).toBeUndefined();
});

it('lists a clean cross-repository subtree once per session and excludes unrelated work', async () => {
	const domain = workspaces();
	const source = repository();
	const target = repository();
	const lead = domain.create({ repoId: source.id, agent: 'codex', prompt: 'Update API' });
	const child = domain.agents.start(lead, {
		repository: target.id,
		worktree: 'own',
		prompt: 'Update client'
	}).id;
	const review = domain.agents.start(child, { worktree: 'shared', prompt: 'Review client' }).id;
	const unrelated = domain.create({ repoId: target.id, agent: 'codex', prompt: '' });
	for (const id of [review, child, lead]) {
		for (const [message] of [...send.mock.calls])
			if (message.type === 'agent.message' && message.workspaceId === id && message.deliveryId)
				domain.record(id, { kind: 'message.received', id: message.deliveryId });
		domain.record(id, { kind: 'turn.completed' });
	}
	expect((await concernsAboutArchiving(child)).scope).toBeUndefined();
	const preview = await concernsAboutArchiving(lead);
	expect(preview.concerns).toEqual([]);
	expect(preview.scope).toEqual([
		{ name: source.name, members: [{ id: lead, title: 'Update API', shared: false }] },
		{
			name: target.name,
			members: [
				{ id: child, title: 'Update client', shared: false },
				{ id: review, title: 'Review client', shared: true }
			]
		}
	]);
	await expect(archiveWorkspace(lead, {})).rejects.toMatchObject({ status: 428 });
	await archiveWorkspace(lead, {}, null, false, [], [lead, child, review]);
	for (const id of [lead, child, review]) expect(domain.summary(id).archivedAt).not.toBeNull();
	expect(domain.summary(unrelated).archivedAt).toBeNull();
});
