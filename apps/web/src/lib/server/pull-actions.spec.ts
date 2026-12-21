import type { MergeCandidate, Upstream, UpstreamBranch } from '@geordi/protocol';
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, expect, it, vi } from 'vitest';
import { continueWorkspace, hub, repos, standings, workspaces } from './app.ts';
import { markReady, mergePull, setAutoMerge } from './pull-actions.ts';

type Review = (candidate: MergeCandidate) => Promise<unknown>;
const { request, upstream } = vi.hoisted(() => ({
	request: vi.fn<(request: { kind: string }, timeout?: number) => Promise<unknown>>(),
	upstream: {
		branchStanding: vi.fn(async (): Promise<Upstream | null> => null),
		mergePull: vi.fn<(branch: unknown, number: string, review: Review) => Promise<unknown>>(),
		setAutoMerge: vi.fn<(branch: unknown, change: unknown, review: Review) => Promise<unknown>>(),
		markReady: vi.fn<(branch: unknown, number: string) => Promise<void>>(),
		settledPull: vi.fn<(branch: unknown, expected?: string) => Promise<unknown>>()
	}
}));

vi.mock('@geordi/upstream', async (original) => ({
	...(await original<typeof import('@geordi/upstream')>()),
	...upstream
}));
vi.mock('./daemons.ts', async (original) => ({
	...(await original<typeof import('./daemons.ts')>()),
	createHub: () => ({
		send: () => true,
		request,
		during: vi.fn((_tree: string, _action: string, work: () => Promise<unknown>) => work()),
		background: () => [],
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

const branch: UpstreamBranch = {
	remote: 'git@github.com:acme/widgets.git',
	local: 'feat/one',
	branch: 'feat/one',
	sha: 'head',
	tracked: true,
	defaultBranch: 'main'
};
const candidate = { number: '42', head: 'head', branch: 'main', base: 'base' };
const asked = (kind: string) =>
	request.mock.calls.map(([asked]) => asked).filter((asked) => asked.kind === kind);

let id: string;
beforeEach(() => {
	vi.clearAllMocks();
	request.mockImplementation(async ({ kind }) => {
		if (kind === 'upstreamBranch') return branch;
		if (kind === 'continueWorktree') return { branch: 'next', baseRef: 'main', baseSha: 'base' };
		if (kind === 'changes') return { files: [], branch: 'feat/one' };
		if (kind === 'origin') return { url: null };
		return null;
	});
	const checkout = mkdtempSync(join(tmpdir(), 'geordi-pull-actions-'));
	execFileSync('git', ['init', '-q', checkout]);
	id = workspaces().create({
		repoId: repos().register(checkout).id,
		agent: 'codex',
		prompt: ''
	});
	workspaces().record(id, { kind: 'worktree', path: '/workspace', branch: 'feat/one' });
});

it('has the daemon review a merge, shows it, and fetches what was merged', async () => {
	upstream.mergePull.mockImplementation(async (_branch, _number, review) => {
		await review(candidate);
		return 'merged';
	});
	const merged = vi.spyOn(standings(), 'merged');
	expect(await mergePull(id, '42', 'token')).toBe('merged');
	expect(upstream.mergePull).toHaveBeenCalledWith(branch, '42', expect.any(Function));
	expect(asked('reviewMerge')).toEqual([
		expect.objectContaining({
			candidate,
			worktreeId: id,
			auto: false,
			confirmation: 'token'
		})
	]);
	expect(hub().during).toHaveBeenCalledWith(id, 'merge-pull', expect.any(Function));
	expect(merged).toHaveBeenCalledWith(id, '42');
	expect(asked('fetchUpstream')).toHaveLength(1);
});

it('neither fetches nor shows a merge that has to be confirmed first or failed', async () => {
	const merged = vi.spyOn(standings(), 'merged').mockClear();
	const review = { token: 'token', problem: null, increases: [] };
	upstream.mergePull.mockResolvedValueOnce(review);
	expect(await mergePull(id, '42')).toBe(review);
	upstream.mergePull.mockRejectedValueOnce(new Error('push first'));
	await expect(mergePull(id, '42')).rejects.toThrow('push first');
	expect(merged).not.toHaveBeenCalled();
	expect(asked('fetchUpstream')).toEqual([]);
});

it('says so when the forge does not answer', async () => {
	vi.useFakeTimers();
	try {
		upstream.mergePull.mockReturnValueOnce(new Promise(() => {}));
		const refused = expect(mergePull(id, '42')).rejects.toThrow('did not answer');
		await vi.advanceTimersByTimeAsync(60_000);
		await refused;
	} finally {
		vi.useRealTimers();
	}
});

it('reviews auto-merge as such, and marks drafts ready', async () => {
	upstream.setAutoMerge.mockImplementation((_branch, _change, review) => review(candidate));
	expect(await setAutoMerge(id, '42', true)).toBeNull();
	expect(asked('reviewMerge')).toEqual([expect.objectContaining({ auto: true })]);
	await markReady(id, '42');
	expect(upstream.markReady).toHaveBeenCalledWith(branch, '42');
	expect(hub().during).toHaveBeenLastCalledWith(id, 'ready-for-review', expect.any(Function));
});

it('continues after the pull request the person saw, on the branch it was for', async () => {
	const pull = { number: '42', state: 'merged', base: 'main' };
	upstream.settledPull.mockResolvedValue(pull);
	await expect(
		continueWorkspace(id, null, { branch: 'elsewhere', pullNumber: '42' })
	).rejects.toMatchObject({ status: 422 });
	expect(asked('continueWorktree')).toEqual([]);

	await continueWorkspace(id, null, { branch: 'feat/one', pullNumber: '42' });
	expect(upstream.settledPull).toHaveBeenCalledWith(branch, '42');
	expect(asked('continueWorktree')).toEqual([
		expect.objectContaining({ byAgent: false, settled: { branch: 'feat/one', pull } })
	]);
});

it('lets a person continue without asking upstream, but not an agent', async () => {
	await continueWorkspace(id);
	expect(upstream.settledPull).not.toHaveBeenCalled();
	upstream.settledPull.mockRejectedValueOnce(new Error('still open'));
	await expect(continueWorkspace(id, id)).rejects.toMatchObject({ status: 422 });
	expect(asked('continueWorktree')).toHaveLength(1);
});
