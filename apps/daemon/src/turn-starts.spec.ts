import { expect, it, vi } from 'vitest';
import { turnStarts } from './turn-starts.ts';
import { ensureWorktree, fetchUpstream, hasWorktree } from './worktree.ts';
import type { Session } from './session.ts';
import { permissionModeOf } from '@geordi/protocol';
import { canSandbox } from './sandbox.ts';

vi.mock('./worktree.ts', () => ({
	CONTEXT_DIR: '.context',
	ensureContext: vi.fn(),
	worktreePath: () => '/worktree',
	verifyLinks: vi.fn(),
	hasWorktree: vi.fn(),
	fetchUpstream: vi.fn(),
	ensureWorktree: vi.fn()
}));

it.each(['close', 'fetch', 'worktree', 'setup', 'config'])(
	'honors Stop during %s and starts the next turn',
	async (stage) => {
		const gate = Promise.withResolvers<null>();
		const entered = Promise.withResolvers<void>();
		const sessions = new Map<string, Session>();
		const setups = new Map<string, Promise<string | null>>();
		const begin = vi.fn();
		const stopped = vi.fn();
		const emit = vi.fn();
		const { beginning, startMessage } = turnStarts({
			worktreesDir: '/trees',
			sessions,
			setups,
			apiUrl: '',
			prepared: vi.fn(),
			emitFor: () => emit,
			begin,
			configFor: async () => {
				if (stage === 'config') {
					entered.resolve();
					await gate.promise;
				}
				return { config: {}, env: {} };
			}
		});
		const message = {
			type: 'agent.message',
			agent: 'codex',
			settings: {},
			repoPath: '/repo',
			worktreeId: 'tree',
			workspaceId: 'w',
			apiToken: '',
			resumeId: null,
			prompt: 'first'
		} as const;
		if (stage === 'close')
			sessions.set('w', {
				options: { settings: { model: 'old' } },
				over: () => false,
				busy: () => false,
				ending: () => false,
				close: entered.resolve,
				stop: stopped,
				done: gate.promise
			} as unknown as Session);
		if (stage === 'setup') {
			setups.set('tree', gate.promise);
			vi.spyOn(setups, 'get').mockImplementation(() => {
				entered.resolve();
				return gate.promise;
			});
		}
		vi.mocked(hasWorktree).mockReturnValue(stage !== 'fetch');
		vi.mocked(fetchUpstream).mockImplementation(() => {
			entered.resolve();
			return gate.promise;
		});
		vi.mocked(ensureWorktree).mockImplementation(async () => ({
			path: '/worktree',
			adminDir: '',
			commonDir: '',
			writableRoots: [],
			branch: 'main',
			created: false,
			restored: false
		}));
		const stop = () => {
			void startMessage({ ...message, prompt: 'steer' });
			beginning.get('w')?.stop();
			beginning.get('w')?.stop();
		};
		if (stage === 'worktree') {
			const ensure = vi.mocked(ensureWorktree).getMockImplementation()!;
			vi.mocked(ensureWorktree).mockImplementationOnce(async (...args) => {
				entered.resolve();
				await gate.promise;
				return ensure(...args);
			});
		}
		const first = startMessage(message);
		await entered.promise;
		stop();
		expect(stopped.mock.calls.length > 0).toBe(stage === 'close');
		sessions.clear();
		await first;
		gate.resolve(null);
		expect(emit.mock.calls).toEqual([[{ kind: 'turn.failed', error: 'Stopped' }]]);
		expect(begin).not.toHaveBeenCalled();
		expect(beginning.size).toBe(0);
		await startMessage({ ...message, prompt: 'next' });
		expect(begin).toHaveBeenCalledExactlyOnceWith('w', expect.anything(), [
			{ prompt: 'next', deliveryId: undefined }
		]);
	}
);

it('tells the forge of a worktree restored from a branch a cut-short attempt left behind', async () => {
	const emit = vi.fn();
	const prepared = vi.fn();
	const { startMessage } = turnStarts({
		worktreesDir: '/trees',
		sessions: new Map(),
		setups: new Map(),
		apiUrl: '',
		prepared,
		emitFor: () => emit,
		begin: vi.fn(),
		configFor: async () => ({ config: {}, env: {} })
	});
	vi.mocked(hasWorktree).mockReturnValue(false);
	vi.mocked(ensureWorktree).mockResolvedValueOnce({
		path: '/worktree',
		adminDir: '',
		commonDir: '',
		writableRoots: [],
		branch: 'geordi/w',
		created: false,
		restored: true
	} as Awaited<ReturnType<typeof ensureWorktree>>);
	await startMessage({
		type: 'agent.message',
		agent: 'claude',
		settings: {},
		repoPath: '/repo',
		base: 'geordi/parent',
		worktreeId: 'w',
		workspaceId: 'w',
		apiToken: '',
		resumeId: null,
		prompt: 'first'
	});
	expect(emit).toHaveBeenCalledWith({ kind: 'worktree', path: '/worktree', branch: 'geordi/w' });
	expect(prepared).toHaveBeenCalledOnce();
});

it.each([
	['resolves', undefined, 'resolved'],
	['leaves unresolved where the daemon restricts the agent', 'workspace-write', undefined]
] as const)(
	'%s the permission mode of a workspace that never chose one',
	async (_, sandbox, expected) => {
		vi.stubEnv('GEORDI_CODEX_SANDBOX', sandbox);
		const begin = vi.fn();
		const { startMessage } = turnStarts({
			worktreesDir: '/trees',
			sessions: new Map(),
			setups: new Map(),
			apiUrl: '',
			prepared: vi.fn(),
			emitFor: () => vi.fn(),
			begin,
			configFor: async () => ({ config: {}, env: {} })
		});
		vi.mocked(hasWorktree).mockReturnValue(true);
		vi.mocked(ensureWorktree).mockImplementation(async () => ({
			path: '/worktree',
			adminDir: '',
			commonDir: '',
			writableRoots: [],
			branch: 'main',
			created: false,
			restored: false
		}));
		await startMessage({
			type: 'agent.message',
			agent: 'codex',
			settings: {},
			repoPath: '/repo',
			worktreeId: 'tree',
			workspaceId: 'w',
			apiToken: '',
			resumeId: null,
			prompt: 'go'
		});
		const mode = begin.mock.calls[0][1].options.settings.permissionMode;
		if (expected === 'resolved') expect(['sandboxed', 'full-access']).toContain(mode);
		else expect(mode).toBeUndefined();
		vi.unstubAllEnvs();
	}
);

const role = {
	name: 'boss',
	label: 'Boss',
	description: 'Leads',
	agent: 'claude' as const,
	instructions: 'Be bold.'
};
const reviewer = { ...role, name: 'reviewer', label: 'Reviewer' };
it.each([
	['a role that leads', { lead: true, preset: 'boss' }, [role], true],
	['a model picked instead of the team', { lead: true }, [role], false],
	['a lead where no agents are set up', { lead: true }, [], true],
	['a teammate', { preset: 'boss' }, [role], false],
	['a delegated lead', { preset: 'boss', offerPresets: true }, [role, reviewer], true],
	['a delegated reviewer', { preset: 'reviewer', offerPresets: true }, [role, reviewer], false],
	['a delegated model without a role', { offerPresets: true }, [role], false],
	['a delegated agent where none are set up', { offerPresets: true }, [], false]
])('decides whether to tell the workflow to %s', async (_, who, presets, told) => {
	const begin = vi.fn();
	const { startMessage } = turnStarts({
		worktreesDir: '/trees',
		sessions: new Map(),
		setups: new Map(),
		apiUrl: '',
		prepared: vi.fn(),
		emitFor: () => vi.fn(),
		begin,
		configFor: async () => ({ config: { presets, workflow: 'Plan first.' }, env: {} })
	});
	vi.mocked(hasWorktree).mockReturnValue(true);
	vi.mocked(ensureWorktree).mockResolvedValueOnce({
		path: '/worktree',
		adminDir: '',
		commonDir: '',
		writableRoots: [],
		branch: 'main',
		created: false,
		restored: false
	} as Awaited<ReturnType<typeof ensureWorktree>>);
	await startMessage({
		type: 'agent.message',
		agent: 'claude',
		settings: {},
		repoPath: '/repo',
		worktreeId: 'w',
		workspaceId: 'w',
		apiToken: '',
		resumeId: null,
		prompt: 'go',
		...who
	});
	const { instructions } = begin.mock.calls[0][1].options;
	expect(!!instructions?.includes('Plan first.')).toBe(told);
});

it('tells a resumed lead the workflow, but no role, once its role is gone from the file', async () => {
	const begin = vi.fn();
	const { startMessage } = turnStarts({
		worktreesDir: '/trees',
		sessions: new Map(),
		setups: new Map(),
		apiUrl: '',
		prepared: vi.fn(),
		emitFor: () => vi.fn(),
		begin,
		configFor: async () => ({ config: { presets: [role], workflow: 'Plan first.' }, env: {} })
	});
	vi.mocked(hasWorktree).mockReturnValue(true);
	vi.mocked(ensureWorktree).mockResolvedValueOnce({
		path: '/worktree',
		adminDir: '',
		commonDir: '',
		writableRoots: [],
		branch: 'main',
		created: false,
		restored: false
	} as Awaited<ReturnType<typeof ensureWorktree>>);
	await startMessage({
		type: 'agent.message',
		agent: 'claude',
		settings: {},
		repoPath: '/repo',
		worktreeId: 'w',
		workspaceId: 'w',
		apiToken: '',
		resumeId: 'before',
		prompt: 'go',
		lead: true,
		preset: 'gone'
	});
	expect(begin.mock.calls[0][1].options.instructions).toBe(
		'# This repository’s workflow\n\nPlan first.'
	);
});

it.each([
	['starts anew, where it left off,', [], true],
	['goes on, for what it runs in the background,', [{ type: 'terminal' }], false]
])('a session whose login was refused %s', async (_, background, anew) => {
	const begin = vi.fn();
	const say = vi.fn();
	const closed = Promise.withResolvers<never[]>();
	const sessions = new Map<string, Session>();
	sessions.set('w', {
		agent: 'codex',
		options: { settings: { permissionMode: permissionModeOf({}, canSandbox()) } },
		over: () => false,
		busy: () => false,
		ending: () => false,
		outdated: () => true,
		live: () => ({ background }),
		say,
		close: () => {
			sessions.delete('w');
			closed.resolve([]);
		},
		done: closed.promise
	} as unknown as Session);
	const { startMessage } = turnStarts({
		worktreesDir: '/trees',
		sessions,
		setups: new Map(),
		apiUrl: '',
		prepared: vi.fn(),
		emitFor: () => vi.fn(),
		begin,
		configFor: async () => ({ config: {}, env: {} })
	});
	vi.mocked(hasWorktree).mockReturnValue(true);
	vi.mocked(ensureWorktree).mockResolvedValue({
		path: '/worktree',
		adminDir: '',
		commonDir: '',
		writableRoots: [],
		branch: 'main',
		created: false,
		restored: false
	} as Awaited<ReturnType<typeof ensureWorktree>>);
	await startMessage({
		type: 'agent.message',
		agent: 'codex',
		settings: {},
		repoPath: '/repo',
		worktreeId: 'w',
		workspaceId: 'w',
		apiToken: '',
		resumeId: 'thread',
		prompt: 'Carry on'
	});
	expect(begin).toHaveBeenCalledTimes(anew ? 1 : 0);
	expect(say).toHaveBeenCalledTimes(anew ? 0 : 1);
	if (anew)
		expect(begin).toHaveBeenCalledWith(
			'w',
			expect.objectContaining({ options: expect.objectContaining({ resumeId: 'thread' }) }),
			[expect.objectContaining({ prompt: 'Carry on' })]
		);
});

it('ignores a message its session was told already, whatever is chosen since', async () => {
	const begin = vi.fn();
	const session = {
		agent: 'claude',
		options: { settings: { permissionMode: 'full-access' } },
		over: () => false,
		busy: () => false,
		ending: () => false,
		heard: (id: string) => id === 'steered',
		say: vi.fn(),
		close: vi.fn()
	};
	const { startMessage } = turnStarts({
		worktreesDir: '/trees',
		sessions: new Map([['w', session as unknown as Session]]),
		setups: new Map(),
		apiUrl: '',
		prepared: vi.fn(),
		emitFor: () => vi.fn(),
		begin,
		configFor: async () => ({ config: {}, env: {} })
	});
	await startMessage({
		type: 'agent.message',
		agent: 'claude',
		settings: { permissionMode: 'auto' },
		repoPath: '/repo',
		worktreeId: 'w',
		workspaceId: 'w',
		apiToken: '',
		resumeId: 'thread',
		deliveryId: 'steered',
		prompt: 'Mind the tests'
	});
	expect(session.close).not.toHaveBeenCalled();
	expect(begin).not.toHaveBeenCalled();
});
