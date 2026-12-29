import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, onTestFinished, vi } from 'vitest';
import { createRequests, requestChannel } from './requests.ts';
import { createWorktreeRequests } from './worktree-requests.ts';
import { inWorktree } from './worktree-queue.ts';
import { worktreePath } from './worktree.ts';

function fixture() {
	const root = realpathSync(mkdtempSync(join(tmpdir(), 'geordi-requests-')));
	onTestFinished(() => rmSync(root, { recursive: true, force: true }));
	const repoPath = join(root, 'repo');
	execFileSync('git', ['init', '-q', '-b', 'main', repoPath]);
	execFileSync('git', [
		'-C',
		repoPath,
		'-c',
		'user.name=t',
		'-c',
		'user.email=t@t',
		'commit',
		'-q',
		'--allow-empty',
		'-m',
		'init'
	]);
	const ref = { repoPath, worktreeId: '12345678' };
	const path = worktreePath(root, ref);
	const setUp = vi.fn(),
		changed = vi.fn(),
		removed = vi.fn(async () => {}),
		stopSessions = vi.fn(async () => {}),
		tearDown = vi.fn(async () => {});
	const workingIn = vi.fn<(path: string, except?: string) => boolean>(() => false);
	const configFor = vi.fn();
	const answerWorktree = createWorktreeRequests(root, {
		workingIn,
		stopSessions,
		setUp,
		tearDown,
		removed,
		changed,
		restart: vi.fn(),
		configFor,
		approvals: { has: () => false }
	});
	const answer = createRequests(root, {
		answerWorktree,
		configFor,
		closeAgentSession: vi.fn(),
		codexLogin: { start: vi.fn(), cancel: vi.fn() },
		codexExecutable: () => undefined,
		fileSearch: { search: vi.fn() },
		watches: { hold: vi.fn(), approvalsChanged: vi.fn() },
		approvals: { add: vi.fn() }
	});
	const prepare = () => answer({ ...ref, kind: 'prepareWorktree' });
	const removal = {
		type: 'request',
		id: 'archive',
		request: { ...ref, kind: 'removeWorktree', teardown: true }
	} as const;
	const send = vi.fn();
	const channel = requestChannel(answer, send);
	return {
		answer,
		ref,
		path,
		prepare,
		removal,
		channel,
		send,
		setUp,
		changed,
		workingIn,
		removed,
		stopSessions,
		tearDown
	};
}

it('queues writes and archive snapshots together, without blocking reads or another checkout', async () => {
	const t = fixture();
	await t.prepare();
	const gate = Promise.withResolvers<void>();
	void inWorktree(t.path, () => gate.promise);
	const write = t.answer({ ...t.ref, kind: 'writeScratchpad', expected: null, text: 'first' });
	const snapshot = t.answer({ ...t.ref, kind: 'archiveScratchpad' });
	try {
		expect(await t.answer({ ...t.ref, kind: 'scratchpad' })).toEqual({ text: null });
		await t.answer({ ...t.ref, kind: 'prepareWorktree', worktreeId: '87654321' });
		expect(t.changed.mock.calls).toEqual([['12345678'], ['87654321']]);
	} finally {
		gate.resolve();
	}
	expect(await write).toBeNull();
	expect(await snapshot).toEqual({ text: 'first' });
});

it('looks up the checkout only after preparation and runs setup once on retries', async () => {
	const t = fixture();
	const first = t.prepare();
	const retry = t.prepare();
	const write = t.answer({ ...t.ref, kind: 'writeScratchpad', expected: null, text: 'ready' });
	expect(await first).toEqual({ path: t.path, branch: 'geordi/12345678' });
	expect(await retry).toEqual(await first);
	expect(await write).toBeNull();
	expect(t.setUp).toHaveBeenCalledTimes(1);
});

it('checks the settled branch and rechecks activity after fetching before continuing', async () => {
	const t = fixture();
	await t.prepare();
	t.changed.mockClear();
	const request = { ...t.ref, kind: 'continueWorktree', byAgent: true } as const;
	await expect(
		t.answer({
			...request,
			settled: { branch: 'stale', pull: { number: '1', state: 'merged', base: 'main' } }
		})
	).rejects.toThrow('changed branches');
	t.workingIn.mockReturnValueOnce(false).mockReturnValueOnce(true);
	await expect(t.answer(request)).rejects.toThrow('still at work');
	expect(t.changed).not.toHaveBeenCalled();
	expect(t.workingIn).toHaveBeenCalledWith(t.path, t.ref.worktreeId);
	expect(await t.answer(request)).toMatchObject({ branch: 'geordi/12345678-2' });
	expect(t.changed).toHaveBeenCalledExactlyOnceWith(t.ref.worktreeId);
});

it('cancels a queued removal before teardown and lets the next request proceed', async () => {
	const t = fixture();
	await t.prepare();
	const gate = Promise.withResolvers<void>();
	void inWorktree(t.path, () => gate.promise);
	const pending = t.channel.handle(t.removal);
	await t.channel.handle({ type: 'cancelRemoval', id: t.removal.id });
	gate.resolve();
	await pending;
	expect(t.send).toHaveBeenCalledExactlyOnceWith({
		type: 'response',
		id: 'archive',
		error: expect.stringMatching(/abort/i)
	});
	expect(t.tearDown).not.toHaveBeenCalled();
	expect(t.stopSessions).not.toHaveBeenCalled();
	expect(t.removed).not.toHaveBeenCalled();
	expect(await t.answer({ ...t.ref, kind: 'archiveState' })).toBeNull();
});

it('aborts on disconnect during teardown without cancelling the next connection’s retry', async () => {
	const t = fixture();
	await t.prepare();
	const started = Promise.withResolvers<void>(),
		finish = Promise.withResolvers<void>();
	t.tearDown.mockImplementationOnce(() => {
		started.resolve();
		return finish.promise;
	});
	const pending = t.channel.handle(t.removal);
	await started.promise;
	const send = vi.fn();
	const retry = requestChannel(t.answer, send).handle(t.removal);
	t.channel.disconnect();
	finish.resolve();
	await pending;
	await retry;
	expect(t.send).toHaveBeenCalledWith(
		expect.objectContaining({ error: expect.stringMatching(/abort/i) })
	);
	expect(t.stopSessions).toHaveBeenCalledExactlyOnceWith(t.path);
	expect(t.removed).toHaveBeenCalledExactlyOnceWith(t.ref.worktreeId, t.path);
	expect(existsSync(t.path)).toBe(false);
	expect(send).toHaveBeenCalledExactlyOnceWith({
		type: 'response',
		id: 'archive',
		result: { branch: 'geordi/12345678' }
	});
});

it('refuses removal after a queued scratchpad edit and retains the checkout and its resources', async () => {
	const t = fixture();
	await t.prepare();
	const write = t.answer({ ...t.ref, kind: 'writeScratchpad', expected: null, text: 'new notes' });
	const pending = t.channel.handle({
		...t.removal,
		request: { ...t.removal.request, savedScratchpad: null }
	});
	await Promise.all([write, pending]);
	expect(t.send).toHaveBeenCalledWith(
		expect.objectContaining({ error: expect.stringMatching(/scratchpad changed/i) })
	);
	expect(t.removed).not.toHaveBeenCalled();
	expect(await t.answer({ ...t.ref, kind: 'scratchpad' })).toEqual({ text: 'new notes' });
});
