import { describe, expect, it } from 'vitest';
import type { Changes, Upstream, WorkflowStep } from '@geordi/protocol';
import { checkStates } from '#lib/workflow.ts';
import { EventStore, type GeordiEvent } from './events/index.ts';
import { createWorkflows, outputTail } from './workflows.ts';

const STEPS: WorkflowStep[] = [
	{ title: 'Build', prompt: 'Build it.', checks: [{ run: 'pnpm test' }, { builtin: 'clean' }] },
	{ title: 'Ship', prompt: 'Ship it.', checks: [{ builtin: 'merged' }] }
];

function setup(steps = STEPS) {
	const store = new EventStore<GeordiEvent>(':memory:');
	const said: string[] = [];
	const started: string[] = [];
	const running = new Set<string>();
	const closed: string[] = [];
	const scrollback = new Map<string, string>();
	const workflows = createWorkflows(store, {
		terminals: {
			start: (at) => {
				started.push(at.terminal);
				running.add(`${at.workspaceId}:${at.terminal}`);
			},
			isRunning: (at) => running.has(`${at.workspaceId}:${at.terminal}`),
			close: (at) => closed.push(at.terminal)
		},
		scrollback: async (id) => ({ data: scrollback.get(id) ?? '' }),
		send: (_id, text) => said.push(text),
		config: async () => steps
	});
	/** A command ended in its terminal, as the daemon says. */
	const end = (terminal: string, status: number) => {
		running.delete(`ws:${terminal}`);
		return workflows.ended(`ws:${terminal}`, status);
	};
	return { store, workflows, said, started, closed, scrollback, end };
}

describe('workflows', () => {
	it('starts with the first step’s prompt, and moves on with the next one’s', async () => {
		const { workflows, said } = setup();
		await workflows.start('ws');
		expect(said).toEqual(['Build it.']);
		expect(workflows.of('ws')).toMatchObject({ step: 0, steps: STEPS });
		expect(workflows.brief('ws')).toEqual({ step: 1, steps: 2, title: 'Build', checked: true });

		workflows.advance('ws', 0, true);
		expect(said).toEqual(['Build it.', 'Ship it.']);
		expect(workflows.of('ws')).toMatchObject({ step: 1, overruled: [0] });
		// asked again by a page that had not heard yet: nothing more
		workflows.advance('ws', 0, false);
		expect(workflows.of('ws')?.step).toBe(1);

		workflows.advance('ws', 1, false);
		expect(workflows.of('ws')?.step).toBe(2);
		expect(workflows.brief('ws')).toBeNull();
		expect(said).toHaveLength(2);
	});

	it('runs the current step’s commands when a turn ends, and records how each ended, once', async () => {
		const { workflows, started, scrollback, end } = setup();
		await workflows.start('ws');
		workflows.turnEnded('ws');
		expect(started).toEqual(['run-workflow.0.0']);
		// not again while it is still at it
		workflows.turnEnded('ws');
		expect(started).toHaveLength(1);

		scrollback.set('ws:run-workflow.0.0', '\x1b[31mFAIL\x1b[0m one test\r\n');
		await end('run-workflow.0.0', 1);
		await workflows.ended('ws:run-workflow.0.0', 1); // a reconnecting daemon says it again
		expect(workflows.of('ws')?.results['0.0']).toMatchObject({
			run: 1,
			status: 1,
			output: 'FAIL one test'
		});

		workflows.check('ws');
		await end('run-workflow.0.0', 0);
		expect(workflows.of('ws')?.results['0.0']).toMatchObject({ run: 2, status: 0 });
		expect(workflows.of('ws')?.results['0.0'].output).toBeUndefined();
	});

	it('ignores what ended for a step it has left, and what is no check', async () => {
		const { workflows, end } = setup();
		await workflows.start('ws');
		workflows.turnEnded('ws');
		workflows.advance('ws', 0, true);
		await end('run-workflow.0.0', 0);
		await end('run-web', 1);
		expect(workflows.of('ws')?.results).toEqual({});
	});

	it('runs nothing for a step that only has built-in checks', async () => {
		const { workflows, started } = setup();
		await workflows.start('ws');
		workflows.advance('ws', 0, false);
		workflows.turnEnded('ws');
		expect(started).toEqual([]);
	});

	it('stops, closing its commands’ terminals, and starts over from the first step', async () => {
		const { workflows, said, closed } = setup();
		await workflows.start('ws');
		workflows.stop('ws');
		expect(workflows.of('ws')).toBeNull();
		expect(closed).toEqual(['run-workflow.0.0']);
		await workflows.start('ws');
		expect(workflows.of('ws')?.step).toBe(0);
		expect(said).toEqual(['Build it.', 'Build it.']);
	});

	it('refuses to start where the repository has no workflow', async () => {
		const { workflows } = setup([]);
		await expect(workflows.start('ws')).rejects.toMatchObject({ status: 409 });
	});

	it('comes back as it was after a restart', async () => {
		const { store, workflows, end } = setup();
		await workflows.start('ws');
		workflows.turnEnded('ws');
		await end('run-workflow.0.0', 2);
		const again = createWorkflows(store, {
			terminals: { start() {}, isRunning: () => false, close() {} },
			scrollback: async () => null,
			send() {},
			config: async () => []
		});
		expect(again.of('ws')).toEqual(workflows.of('ws'));
	});
});

describe('how checks stand', () => {
	const changes = (fields: Partial<Changes> = {}) =>
		({ uncommitted: 0, unpushed: 0, landed: false, branch: 'b', files: [], ...fields }) as Changes;
	const pull = (fields: Partial<NonNullable<Upstream['pull']>> = {}) =>
		({
			pull: {
				number: '1',
				title: 't',
				url: null,
				state: 'open',
				draft: false,
				base: 'main',
				checks: { state: 'success', total: 1, failed: 0, url: null },
				review: null,
				...fields
			}
		}) as Pick<Upstream, 'pull'>;
	const stateOf = (
		builtin: 'clean' | 'pushed' | 'pr-open' | 'checks-green' | 'mergeable' | 'merged',
		standing: Parameters<typeof checkStates>[3]
	) =>
		checkStates(
			{
				steps: [{ title: 'a', prompt: 'a', checks: [{ builtin }] }],
				step: 0,
				run: 0,
				results: {},
				overruled: []
			},
			0,
			() => false,
			standing
		)[0];

	it('knows nothing before the work’s standing is known', () => {
		expect(stateOf('clean', null)).toBe('unknown');
		expect(stateOf('mergeable', { changes: changes() })).toBe('unknown');
	});

	it('reads the worktree', () => {
		expect(stateOf('clean', { changes: changes({ uncommitted: 2 }) })).toBe('failed');
		expect(stateOf('clean', { changes: changes() })).toBe('passed');
		expect(stateOf('pushed', { changes: changes({ unpushed: null }) })).toBe('failed');
		expect(stateOf('pushed', { changes: changes(), upstream: null })).toBe('passed');
	});

	it('reads the pull request, and waits for what is not the agent’s to do', () => {
		expect(stateOf('pr-open', { changes: changes(), upstream: { pull: null } })).toBe('failed');
		expect(stateOf('pr-open', { changes: changes(), upstream: pull() })).toBe('passed');
		const pending = pull({ checks: { state: 'pending', total: 1, failed: 0, url: null } });
		expect(stateOf('checks-green', { changes: changes(), upstream: pending })).toBe('waiting');
		expect(stateOf('mergeable', { changes: changes(), upstream: pending })).toBe('waiting');
		expect(stateOf('mergeable', { changes: changes(), upstream: pull({ conflicts: true }) })).toBe(
			'failed'
		);
		expect(stateOf('mergeable', { changes: changes(), upstream: pull() })).toBe('passed');
		expect(stateOf('merged', { changes: changes(), upstream: pull() })).toBe('waiting');
		expect(stateOf('merged', { changes: changes(), upstream: pull({ state: 'merged' }) })).toBe(
			'passed'
		);
	});

	it('shows a command running while its terminal is', () => {
		const workflow = { steps: STEPS, step: 0, run: 1, results: {}, overruled: [] };
		expect(checkStates(workflow, 0, (job) => job === 'workflow.0.0', null)).toEqual([
			'running',
			'unknown'
		]);
	});
});

describe('a check’s output', () => {
	it('is the end of what it put out, without escapes or our own last line', () => {
		expect(
			outputTail(
				'\x1b[1mok\x1b[0m\r\nFAIL x\r\n\x1b[2m\n[ended with status 1; press Enter to close]\x1b[0m'
			)
		).toBe('ok\nFAIL x');
		expect(outputTail('x'.repeat(5000))).toHaveLength(4001);
	});
});
