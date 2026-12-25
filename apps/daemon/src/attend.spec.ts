import { expect, it, vi } from 'vitest';
import { attendant } from './attend.ts';
import type { Said, Session } from './session.ts';
import { turnStarts } from './turn-starts.ts';
import { inWorktree } from './worktree-queue.ts';
import { ensureWorktree, hasWorktree } from './worktree.ts';

vi.mock('./worktree.ts', () => ({
	CONTEXT_DIR: '.context',
	ensureContext: vi.fn(),
	worktreePath: () => process.cwd(),
	verifyLinks: vi.fn(),
	hasWorktree: vi.fn(),
	fetchUpstream: vi.fn(),
	ensureWorktree: vi.fn()
}));

it.each([
	['starts with it', false],
	['leaves it when stopped', true]
])(
	'hands what a dead session did not read to the start that replaces it, which %s',
	async (_, stops) => {
		const over = Promise.withResolvers<Said[]>();
		let finished = false;
		const old = {
			agent: 'claude',
			options: { cwd: process.cwd(), settings: { permissionMode: 'full-access' } },
			done: over.promise,
			over: () => finished,
			ending: () => true,
			heard: () => false,
			live: () => ({}),
			resumeId: () => null,
			close: vi.fn(),
			stop: vi.fn()
		} as unknown as Session;
		const sessions = new Map([['w', old]]);
		const begin = vi.fn();
		const emit = vi.fn();
		const { beginning, startMessage } = turnStarts({
			worktreesDir: '/trees',
			sessions,
			setups: new Map(),
			apiUrl: '',
			prepared: vi.fn(),
			emitFor: () => emit,
			begin,
			configFor: async () => ({ config: {}, env: {} })
		});
		attendant({
			sessions,
			retired: new WeakSet(),
			beginning: () => beginning,
			begin,
			emitFor: () => emit,
			sendLive: vi.fn()
		})('w', old);

		const entered = Promise.withResolvers<void>();
		const worktree = Promise.withResolvers<Awaited<ReturnType<typeof ensureWorktree>>>();
		vi.mocked(hasWorktree).mockReturnValue(true);
		vi.mocked(ensureWorktree).mockImplementationOnce(() => {
			entered.resolve();
			return worktree.promise;
		});
		const start = startMessage({
			type: 'agent.message',
			agent: 'claude',
			settings: { permissionMode: 'auto' },
			repoPath: '/repo',
			worktreeId: 'w',
			workspaceId: 'w',
			apiToken: '',
			resumeId: null,
			deliveryId: 'next',
			prompt: 'Next'
		});
		await vi.waitFor(() => expect(old.close).toHaveBeenCalled());
		finished = true;
		over.resolve([{ deliveryId: 'late', prompt: 'Late' }]);
		await entered.promise;
		if (stops) {
			beginning.get('w')!.stop();
			await start;
		}
		worktree.resolve({
			path: process.cwd(),
			adminDir: '',
			commonDir: '',
			writableRoots: [],
			branch: 'main',
			created: false,
			restored: false
		});
		await start;
		// whatever still waited for the worktree has had its turn
		await inWorktree(process.cwd(), async () => {});

		if (stops) {
			expect(begin).not.toHaveBeenCalled();
			expect(emit.mock.calls).toEqual([[{ kind: 'turn.failed', error: 'Stopped' }]]);
		} else {
			expect(begin).toHaveBeenCalledOnce();
			expect(begin.mock.calls[0][1].options.settings.permissionMode).toBe('auto');
			expect(begin.mock.calls[0][2].map(({ prompt }: Said) => prompt)).toEqual(['Late', 'Next']);
		}
	}
);
