import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Changes, Upstream, WorkflowStep } from '@geordi/protocol';
import { checkStates, flowOf } from '#lib/workflow.ts';
import { EventStore, type GeordiEvent } from './events/index.ts';
import { createWorkflows, outputTail } from './workflows.ts';

const STEPS: WorkflowStep[] = [
	{ title: 'Build', prompt: 'Build it.', checks: [{ run: 'pnpm test' }, { builtin: 'clean' }] },
	{ title: 'Ship', prompt: 'Ship it.', checks: [{ builtin: 'merged' }] }
];

// one clock for the events' times and auto mode's, which a test lets pass
beforeEach(() => vi.useFakeTimers({ toFake: ['Date'] }));
afterEach(() => vi.useRealTimers());

function setup(steps = STEPS) {
	const store = new EventStore<GeordiEvent>(':memory:');
	const said: string[] = [];
	const started: string[] = [];
	const running = new Set<string>();
	const closed: string[] = [];
	const scrollback = new Map<string, string>();
	/** What the agent was told of its workflow as each prompt went out. */
	const briefs: unknown[] = [];
	let held = false;
	/** How the work stands, and whether the agent is done: as the forge knows it. */
	const work = {
		changes: { uncommitted: 0, unpushed: 0, landed: false, branch: 'b', files: [] } as Changes,
		upstream: { pull: null } as Pick<Upstream, 'pull'> | undefined,
		settled: true,
		idle: true,
		/** When the agent's last turn failed by itself, while it is not at work; `null` if not. */
		failedAt: null as string | null
	};
	/** `clock.pass(ms)` lets time pass, for what happened when to be told apart. */
	const clock = {
		pass(ms: number) {
			vi.setSystemTime(Date.now() + ms);
		}
	};
	const workflows: ReturnType<typeof createWorkflows> = createWorkflows(store, {
		terminals: {
			start: (at) => {
				started.push(at.terminal);
				running.add(`${at.workspaceId}:${at.terminal}`);
			},
			isRunning: (at) => running.has(`${at.workspaceId}:${at.terminal}`),
			close: (at) => closed.push(at.terminal)
		},
		scrollback: async (id) => ({ data: scrollback.get(id) ?? '' }),
		send: (id, text) => {
			said.push(text);
			briefs.push(workflows.brief(id));
			work.idle = false; // the agent is at work on it
			work.failedAt = null;
		},
		standing: () => work,
		idle: () => work.idle,
		failedAt: () => work.failedAt,
		ready: () => {
			if (held) throw Object.assign(new Error('This workspace is being archived'), { status: 409 });
		},
		config: async () => steps
	});
	/** A command ended in its terminal, as the daemon says. */
	const end = (terminal: string, status: number) => {
		running.delete(`ws:${terminal}`);
		return workflows.ended(`ws:${terminal}`, status);
	};
	return {
		store,
		workflows,
		said,
		briefs,
		started,
		closed,
		scrollback,
		end,
		work,
		/** The agent's turn ended, as the forge heard it. */
		turnEnds: () => {
			work.idle = true;
			workflows.turnEnded('ws');
		},
		/** The agent's turn failed by itself, as the forge heard it. */
		turnFails: (error = 'Overloaded') => {
			work.idle = false;
			work.failedAt = new Date().toISOString();
			workflows.turnFailed('ws', error);
		},
		clock,
		hold: () => (held = true)
	};
}

describe('workflows', () => {
	it('starts with the first step’s prompt, and moves on with the next one’s', async () => {
		const { workflows, said } = setup();
		await workflows.start('ws');
		expect(said).toEqual(['Build it.']);
		expect(workflows.of('ws')).toMatchObject({ step: 0, steps: STEPS });
		expect(workflows.brief('ws')).toEqual({
			step: 1,
			steps: 2,
			title: 'Build',
			checks: ['`pnpm test` passes', 'Nothing uncommitted'],
			auto: false
		});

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

	it('tells the agent the step its prompt is for, also when starting over', async () => {
		const { workflows, briefs } = setup();
		await workflows.start('ws');
		workflows.advance('ws', 0, false);
		await workflows.start('ws');
		expect(briefs.map((brief) => (brief as { step: number }).step)).toEqual([1, 2, 1]);
	});

	it('moves on only where the agent can be given the next step', async () => {
		const { workflows, said, hold } = setup();
		await workflows.start('ws');
		hold();
		expect(() => workflows.advance('ws', 0, false)).toThrow(/archived/);
		expect(workflows.of('ws')?.step).toBe(0);
		expect(said).toHaveLength(1);
		await expect(workflows.start('ws')).rejects.toThrow(/archived/);
	});

	it('runs the checks again once a run that was still going when the turn ended is over', async () => {
		const { workflows, started, end } = setup();
		await workflows.start('ws');
		workflows.check('ws'); // asked for in the middle of a turn
		workflows.turnEnded('ws'); // the turn ends while it still runs
		expect(started).toHaveLength(1);
		await end('run-workflow.0.0', 1);
		// what it said was of the code from before: it runs again, for the turn's end
		expect(started).toHaveLength(2);
		expect(workflows.of('ws')?.run).toBe(2);
		await end('run-workflow.0.0', 0);
		expect(started).toHaveLength(2);
		expect(workflows.of('ws')?.results['0.0']).toMatchObject({ run: 2, status: 0 });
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
			ready() {},
			standing: () => null,
			idle: () => false,
			failedAt: () => null,
			config: async () => []
		});
		expect(again.of('ws')).toEqual(workflows.of('ws'));
	});
});

describe('auto mode', () => {
	it('moves on once the step’s checks pass, and finishes once the work is merged', async () => {
		const { workflows, said, turnEnds, end, work } = setup();
		await workflows.start('ws');
		workflows.setAuto('ws', true); // while the agent works: nothing yet
		expect(said).toEqual(['Build it.']);
		turnEnds();
		await end('run-workflow.0.0', 0);
		expect(said).toEqual(['Build it.', 'Ship it.']);
		expect(workflows.of('ws')).toMatchObject({ step: 1, overruled: [] });
		// how the step it left stood: shown with it from now on
		expect(workflows.of('ws')?.outcomes).toEqual({ 0: ['passed', 'passed'] });
		expect(workflows.brief('ws')).toMatchObject({ step: 2, auto: true });

		// merged is for CI and a review to bring about: it waits for them
		work.upstream = { pull: { state: 'open' } as NonNullable<Upstream['pull']> };
		turnEnds();
		expect(workflows.of('ws')?.step).toBe(1);
		work.upstream = { pull: { state: 'merged' } as NonNullable<Upstream['pull']> };
		workflows.standingsChanged();
		expect(workflows.of('ws')?.step).toBe(2);
		expect(said).toHaveLength(2);
	});

	it('sends the agent what failed, and hands the step to the person after a few tries', async () => {
		const { workflows, said, turnEnds, end, scrollback, work } = setup();
		await workflows.start('ws');
		workflows.setAuto('ws', true);
		work.changes = { ...work.changes, uncommitted: 1 };
		scrollback.set('ws:run-workflow.0.0', 'FAIL one test\r\n');
		for (let attempt = 1; attempt <= 3; attempt++) {
			turnEnds();
			await end('run-workflow.0.0', 1);
			expect(said).toHaveLength(1 + attempt);
		}
		expect(said[1]).toContain('`pnpm test` failed.');
		expect(said[1]).toContain('FAIL one test');
		expect(said[1]).toContain('- Nothing uncommitted: not yet.');
		turnEnds();
		await end('run-workflow.0.0', 1);
		expect(said).toHaveLength(4);
		// stuck: auto mode stays on, and waits for the person
		expect(workflows.of('ws')).toMatchObject({ auto: true, step: 0 });
		expect(workflows.of('ws')?.stuck?.reason).toMatch(
			/still failed after 3 tries: pnpm test, Nothing uncommitted/
		);
		expect(flowOf(workflows.of('ws'))).toMatchObject({ stuck: true, going: false });
		// the person has the agent try again: once its turn is through, auto mode goes on
		workflows.turnEnded('ws', true);
		expect(workflows.of('ws')?.stuck).toBeUndefined();
		expect(workflows.of('ws')?.retries).toBe(0);
	});

	it('goes on past a stuck step that the person approves', async () => {
		const { workflows, said, turnEnds, end } = setup();
		await workflows.start('ws', null, true);
		for (let attempt = 0; attempt <= 3; attempt++) {
			turnEnds();
			await end('run-workflow.0.0', 1);
		}
		expect(workflows.of('ws')?.stuck).toBeDefined();
		workflows.approve('ws', 0);
		expect(workflows.of('ws')).toMatchObject({ step: 1, overruled: [0] });
		expect(said.at(-1)).toBe('Ship it.');
	});

	it('hands the step to the person when the agent’s turn fails, and goes on once they write', async () => {
		const { workflows, said, turnFails, end, work } = setup();
		await workflows.start('ws', null, true);
		turnFails('Overloaded');
		expect(workflows.of('ws')?.stuck?.reason).toBe("the agent's turn failed: Overloaded");
		expect(flowOf(workflows.of('ws'))).toMatchObject({ stuck: true });
		expect(said).toHaveLength(1); // nothing is sent while it is the person's
		// they wrote, and the agent's turn went through
		work.idle = true;
		work.failedAt = null;
		workflows.turnEnded('ws', true);
		expect(workflows.of('ws')?.stuck).toBeUndefined();
		await end('run-workflow.0.0', 0);
		expect(said.at(-1)).toBe('Ship it.');
	});

	it('leaves a failed turn alone where auto mode is paused', async () => {
		const { workflows, turnFails } = setup();
		await workflows.start('ws');
		turnFails();
		expect(workflows.of('ws')?.stuck).toBeUndefined();
	});

	it('is not unstuck by a turn the agent began by itself, only by one the person asked for', async () => {
		const { workflows, turnEnds, end } = setup();
		await workflows.start('ws', null, true);
		for (let attempt = 0; attempt <= 3; attempt++) {
			turnEnds();
			await end('run-workflow.0.0', 1);
		}
		expect(workflows.of('ws')?.stuck).toBeDefined();
		workflows.turnEnded('ws', false); // something it ran in the background finished
		expect(workflows.of('ws')?.stuck).toBeDefined();
		workflows.turnEnded('ws', true);
		expect(workflows.of('ws')?.stuck).toBeUndefined();
	});

	it('goes on at an approval after a stuck step the person approved, though the last turn failed', async () => {
		const { workflows, said, turnFails, clock, work } = setup([
			{ title: 'Build', prompt: 'Build it.', checks: [] },
			{ title: 'Review', message: 'Look at it.', checks: [{ builtin: 'approved' }] },
			{ title: 'Ship', prompt: 'Ship it.', checks: [] }
		]);
		await workflows.start('ws', null, true);
		turnFails();
		expect(workflows.of('ws')?.stuck?.reason).toBe("the agent's turn failed: Overloaded");
		clock.pass(1_000);
		workflows.approve('ws', 0);
		// a step without checks was passed over nothing that failed
		expect(workflows.of('ws')).toMatchObject({ step: 1, overruled: [] });
		expect(work.failedAt).not.toBeNull();
		clock.pass(1_000);
		workflows.approve('ws', 1);
		expect(said.at(-1)).toBe('Ship it.');
	});

	it('waits for a look at how the work stands that is under way, and for the agent', async () => {
		const { workflows, said, turnEnds, work } = setup([
			{ title: 'Push', prompt: 'Push it.', checks: [{ builtin: 'pushed' }] },
			{ title: 'Done', prompt: 'Rest.', checks: [] }
		]);
		await workflows.start('ws');
		workflows.setAuto('ws', true);
		work.settled = false;
		turnEnds();
		expect(said).toEqual(['Push it.']);
		work.settled = true;
		work.idle = false; // someone said something meanwhile
		workflows.standingsChanged();
		expect(said).toEqual(['Push it.']);
		work.idle = true;
		workflows.standingsChanged();
		expect(said).toEqual(['Push it.', 'Rest.']);
	});

	it('waits at a human gate until a person approves it', async () => {
		const { workflows, said, turnEnds } = setup([
			{ title: 'Review', prompt: 'Summarise it.', checks: [{ builtin: 'approved' }] },
			{ title: 'Ship', prompt: 'Ship it.', checks: [] }
		]);
		await workflows.start('ws', null, true);
		turnEnds();
		expect(workflows.view('ws')?.states).toEqual(['waiting']);
		expect(flowOf(workflows.of('ws'))).toEqual({
			going: false,
			gate: true,
			stuck: false,
			finishedAt: null
		});
		expect(said).toEqual(['Summarise it.']);
		workflows.approve('ws', 0);
		expect(said).toEqual(['Summarise it.', 'Ship it.']);
		expect(flowOf(workflows.of('ws'))).toMatchObject({ going: true, gate: false });
		expect(workflows.of('ws')?.outcomes).toEqual({ 0: ['passed'] });
		// a step without a gate has nothing to approve
		let refused: unknown;
		try {
			workflows.approve('ws', 1);
		} catch (cause) {
			refused = cause;
		}
		expect(refused).toMatchObject({ status: 409 });
		turnEnds(); // the last step has no checks: auto mode finishes it
		expect(flowOf(workflows.of('ws'))?.finishedAt).toEqual(expect.any(String));
	});

	it('tells the person a step’s message once the agent has done its part, never the agent', async () => {
		const { workflows, said, turnEnds, store } = setup([
			{
				title: 'Review',
				prompt: 'Summarise it.',
				message: 'Look at the diff.',
				checks: [{ builtin: 'approved' }]
			},
			{ title: 'Ship', prompt: 'Ship it.', checks: [] }
		]);
		const notes = () => store.readStream('workspace:ws').filter((e) => e.type === 'workflow.noted');
		await workflows.start('ws', null, true);
		expect(notes()).toHaveLength(0);
		turnEnds();
		turnEnds(); // once only
		expect(notes().map((e) => e.data)).toEqual([
			{ id: 'ws', step: 0, title: 'Review', text: 'Look at the diff.' }
		]);
		expect(said).toEqual(['Summarise it.']);
	});

	it('shows a step without a prompt its message at once, and sends the agent nothing', async () => {
		const { workflows, said, turnEnds, store } = setup([
			{ title: 'Build', prompt: 'Build it.', checks: [] },
			{ title: 'Review', message: 'Look at it.', checks: [{ builtin: 'approved' }] },
			{ title: 'Ship', prompt: 'Ship it.', checks: [] }
		]);
		await workflows.start('ws', null, true);
		turnEnds();
		expect(workflows.of('ws')?.step).toBe(1);
		expect(said).toEqual(['Build it.']);
		expect(store.readStream('workspace:ws').some((e) => e.type === 'workflow.noted')).toBe(true);
		workflows.approve('ws', 1);
		expect(said).toEqual(['Build it.', 'Ship it.']);
	});

	it('can be on from the start: the agent is told so with its first prompt', async () => {
		const { workflows, briefs } = setup();
		await workflows.start('ws', null, true);
		expect(workflows.of('ws')?.auto).toBe(true);
		expect(briefs[0]).toMatchObject({ step: 1, auto: true });
	});

	it('runs the step’s commands afresh when turned on while the agent is done', async () => {
		const { workflows, started, turnEnds, end, said } = setup();
		await workflows.start('ws');
		turnEnds();
		await end('run-workflow.0.0', 1);
		expect(started).toHaveLength(1);
		workflows.setAuto('ws', true);
		expect(started).toHaveLength(2);
		await end('run-workflow.0.0', 0);
		expect(said).toEqual(['Build it.', 'Ship it.']);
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
				overruled: [],
				outcomes: {},
				approved: [],
				noted: [],
				auto: false,
				retries: 0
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
		const workflow = {
			steps: STEPS,
			step: 0,
			run: 1,
			results: {},
			overruled: [],
			outcomes: {},
			approved: [],
			noted: [],
			auto: false,
			retries: 0
		};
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
