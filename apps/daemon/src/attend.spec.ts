import { expect, it, vi } from 'vitest';
import { attendant } from './attend.ts';
import type { Said, Session } from './session.ts';
import { turnStarts } from './turn-starts.ts';
import { inWorktree } from './worktree-queue.ts';
import { ensureWorktree, hasWorktree, verifyLinks } from './worktree.ts';

vi.mock('./worktree.ts', () => ({
	CONTEXT_DIR: '.context',
	ensureContext: vi.fn(),
	worktreePath: () => process.cwd(),
	verifyLinks: vi.fn(),
	hasWorktree: vi.fn(),
	fetchUpstream: vi.fn(),
	ensureWorktree: vi.fn()
}));

/** A session that died, with a daemon that is to follow it. */
function setup() {
	const over = Promise.withResolvers<Said[]>();
	let finished = false;
	const old = {
		agent: 'claude',
		options: { cwd: process.cwd(), worktree: tree, settings: { permissionMode: 'full-access' } },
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
	const starts = turnStarts({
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
		starts: () => starts,
		begin,
		sendLive: vi.fn()
	})('w', old);
	vi.mocked(hasWorktree).mockReturnValue(true);
	return {
		old,
		begin,
		emit,
		beginning: starts.beginning,
		/** Ends the session, which leaves a message unread. */
		finish() {
			finished = true;
			over.resolve([{ deliveryId: 'late', prompt: 'Late' }]);
		},
		next: () =>
			starts.startMessage({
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
			})
	};
}
const tree = {
	path: process.cwd(),
	adminDir: '',
	commonDir: '',
	writableRoots: [],
	branch: 'main',
	created: false,
	restored: false
} as Awaited<ReturnType<typeof ensureWorktree>>;
const STOPPED = [[{ kind: 'turn.failed', error: 'Stopped' }]];
/** Whatever still waits for the worktree has its turn. */
const drained = () => inWorktree(process.cwd(), async () => {});

function expectBothInAuto(begin: ReturnType<typeof setup>['begin']) {
	expect(begin).toHaveBeenCalledOnce();
	expect(begin.mock.calls[0][1].options.settings.permissionMode).toBe('auto');
	expect(begin.mock.calls[0][2].map(({ prompt }: Said) => prompt)).toEqual(['Late', 'Next']);
}

it.each([
	['starts with it', false],
	['leaves it when stopped', true]
])(
	'hands what a dead session did not read to the start that replaces it, which %s',
	async (_, stops) => {
		const { old, begin, emit, beginning, finish, next } = setup();
		const entered = Promise.withResolvers<void>();
		const worktree = Promise.withResolvers<typeof tree>();
		vi.mocked(ensureWorktree).mockImplementationOnce(() => {
			entered.resolve();
			return worktree.promise;
		});
		const start = next();
		await vi.waitFor(() => expect(old.close).toHaveBeenCalled());
		finish();
		await entered.promise;
		if (stops) {
			beginning.get('w')!.stop();
			await start;
		}
		worktree.resolve(tree);
		await start;
		await drained();

		if (stops) {
			expect(begin).not.toHaveBeenCalled();
			expect(emit.mock.calls).toEqual(STOPPED);
		} else expectBothInAuto(begin);
	}
);

it.each([
	['starts with the settings of a message that comes meanwhile', true, false],
	['is stopped with a message that comes meanwhile', true, true],
	['is stopped', false, true]
])(
	'what a dead session did not read, while it waits for the worktree, %s',
	async (_, comes, stops) => {
		const { begin, emit, beginning, finish, next } = setup();
		vi.mocked(ensureWorktree).mockResolvedValueOnce(tree);
		const lock = Promise.withResolvers<void>();
		void inWorktree(process.cwd(), () => lock.promise);
		finish();
		await vi.waitFor(() => expect(beginning.has('w')).toBe(true));
		const start = comes ? next() : undefined;
		if (stops) beginning.get('w')!.stop();
		lock.resolve();
		await start;
		await drained();

		if (stops) {
			expect(begin).not.toHaveBeenCalled();
			expect(emit.mock.calls).toEqual(STOPPED);
		} else {
			expectBothInAuto(begin);
			expect(emit).not.toHaveBeenCalled();
		}
		expect(beginning.size).toBe(0);
	}
);

it.each([
	['starts a session where the links of the worktree are sound', false],
	['fails the turn where they were changed', true]
])('what a dead session did not read %s', async (_, changed) => {
	const { begin, emit, finish } = setup();
	const problem = 'The Git metadata was modified';
	vi.mocked(verifyLinks)
		.mockClear()
		.mockImplementationOnce(() => {
			if (changed) throw new Error(problem);
		});
	finish();
	await vi.waitFor(() => expect(begin.mock.calls.length + emit.mock.calls.length).toBe(1));

	expect(begin).toHaveBeenCalledTimes(changed ? 0 : 1);
	expect(emit.mock.calls).toEqual(changed ? [[{ kind: 'turn.failed', error: problem }]] : []);
	expect(verifyLinks).toHaveBeenCalledExactlyOnceWith(tree);
});
