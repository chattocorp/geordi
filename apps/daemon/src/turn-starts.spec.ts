import { expect, it, vi } from 'vitest';
import { turnStarts } from './turn-starts.ts';
import { ensureWorktree, fetchUpstream, hasWorktree } from './worktree.ts';
import type { Session } from './session.ts';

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
				working: () => false,
				close: entered.resolve,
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
it.each([
	['a role that leads', { lead: true, preset: 'boss' }, [role], true],
	['a model picked instead of the team', { lead: true }, [role], false],
	['a lead where no agents are set up', { lead: true }, [], true],
	['a teammate', { preset: 'boss' }, [role], false]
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
	'legacy',
	'changed',
	'unchanged',
	'steering',
	'background',
	'redelivery',
	'older forge'
] as const)('refreshes Geordi tools on the next idle turn (%s)', async (scenario) => {
	const begin = vi.fn();
	const say = vi.fn();
	const sessions = new Map<string, Session>();
	const close = vi.fn(() => sessions.delete('w'));
	const settings = { permissionMode: 'full-access' as const };
	sessions.set('w', {
		agent: 'codex',
		options: {
			settings,
			api: {
				url: 'http://forge/mcp',
				toolCatalog:
					scenario === 'legacy' ? undefined : scenario === 'unchanged' ? 'current' : 'old'
			}
		},
		received: () => scenario === 'redelivery',
		live: () => (scenario === 'background' ? { background: [{ id: 'job' }] } : {}),
		working: () => scenario === 'steering',
		over: () => false,
		close,
		done: Promise.resolve([]),
		say
	} as unknown as Session);
	const emit = vi.fn();
	const { startMessage } = turnStarts({
		worktreesDir: '/trees',
		sessions,
		setups: new Map(),
		apiUrl: 'http://forge/mcp',
		prepared: vi.fn(),
		configFor: async () => ({ config: {}, env: {} }),
		begin,
		emitFor: () => emit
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
	});
	await startMessage({
		type: 'agent.message',
		workspaceId: 'w',
		worktreeId: 'w',
		repoPath: '/repo',
		agent: 'codex',
		settings,
		apiToken: 'token',
		resumeId: 'existing',
		prompt: 'Continue',
		deliveryId: 'input',
		toolCatalog: scenario === 'older forge' ? undefined : 'current'
	});
	expect(emit).not.toHaveBeenCalled();
	if (scenario === 'changed' || scenario === 'legacy') {
		expect(close).toHaveBeenCalledOnce();
		expect(say).not.toHaveBeenCalled();
		expect(begin).toHaveBeenCalledExactlyOnceWith(
			'w',
			expect.objectContaining({
				options: expect.objectContaining({
					resumeId: 'existing',
					api: { url: 'http://forge/mcp', toolCatalog: 'current' }
				})
			}),
			[{ prompt: 'Continue', deliveryId: 'input' }]
		);
	} else {
		expect(close).not.toHaveBeenCalled();
		expect(begin).not.toHaveBeenCalled();
		expect(say).toHaveBeenCalledTimes(scenario === 'redelivery' ? 0 : 1);
	}
});
