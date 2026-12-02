import { stripVTControlCharacters } from 'node:util';
import { error } from '@sveltejs/kit';
import {
	BUILTIN_CHECKS,
	JOB_TERMINAL,
	checkJob,
	checkOfJob,
	type CheckState,
	type Changes,
	type Upstream,
	type WorkflowStep
} from '@geordi/protocol';
import { checkStates, resultKey, type Workflow, type WorkflowView } from '#lib/workflow.ts';
import type { EventStore, GeordiEvent } from './events/index.ts';

/*
 * Workflows (FDR-022): a repository's steps, copied into a workspace when a person starts
 * them, with what each step's checks said. The person moves the workflow on; Geordi runs
 * the current step's commands when the agent's turn ends, in terminals of their own, which
 * live in the daemon (ADR-003) and say how their command ended. In auto mode, Geordi moves
 * it on itself once they pass, and sends the agent what failed when they don't.
 */

type Stream = `workspace:${string}`;

export type WorkflowEvent =
	/** A person started the workflow: `steps` is the repository's, as it was then. */
	| { type: 'workflow.started'; stream: Stream; data: { id: string; steps: WorkflowStep[] } }
	/**
	 * The workflow moved on to `step` (`steps.length`: it is done). `overruled`: past a step
	 * whose checks did not all pass. `auto`: auto mode moved it on, its checks having passed.
	 * `states`: how each check of the step it left stood then.
	 */
	| {
			type: 'workflow.advanced';
			stream: Stream;
			data: {
				id: string;
				step: number;
				overruled?: true;
				auto?: true;
				states?: CheckState[];
			};
	  }
	/** Auto mode was turned on or off; `reason`: it turned itself off, for this reason. */
	| {
			type: 'workflow.auto';
			stream: Stream;
			data: { id: string; on: boolean; reason?: string };
	  }
	/** A person approved `step`: its human gate (`approved` check) is passed. */
	| { type: 'workflow.approved'; stream: Stream; data: { id: string; step: number } }
	/** Auto mode sent the agent what failed in `step`'s checks. */
	| { type: 'workflow.retried'; stream: Stream; data: { id: string; step: number } }
	/** Auto mode could not get `step` done by itself: it waits for the person. */
	| {
			type: 'workflow.stuck';
			stream: Stream;
			data: { id: string; step: number; reason: string };
	  }
	/** The person had a stuck step tried again: they wrote to the agent, or turned auto mode on. */
	| { type: 'workflow.resumed'; stream: Stream; data: { id: string } }
	/** The current step's commands were started, for the `run`th time in this workflow. */
	| { type: 'workflow.checking'; stream: Stream; data: { id: string; step: number; run: number } }
	/**
	 * A command ended with `status`; `output` is the end of what it put out, where it failed.
	 */
	| {
			type: 'workflow.checked';
			stream: Stream;
			data: {
				id: string;
				step: number;
				check: number;
				run: number;
				status: number;
				output?: string;
			};
	  }
	| { type: 'workflow.stopped'; stream: Stream; data: { id: string } };

/** How much of a failed check's output is kept, from its end. */
const OUTPUT = 4000;
/** How much of it the agent is sent, per check. */
const TOLD = 2000;
/** How often auto mode sends a step's failures back before it asks the person. */
export const MAX_RETRIES = 3;
/** A check's terminal: a job's (FDR-006), so that its output can be opened like a task's. */
const SIZE = { cols: 120, rows: 30 };

/** What a command's terminal put out, readable: without escapes and our own last line. */
export function outputTail(scrollback: string): string {
	const text = stripVTControlCharacters(scrollback)
		.replace(/\r\n?/g, '\n')
		.replace(/\n?\[ended with status \d+; press Enter to close\]\s*$/, '')
		.trimEnd();
	return text.length > OUTPUT ? '…' + text.slice(-OUTPUT) : text;
}

type Terminals = {
	start(
		at: { workspaceId: string; terminal: string },
		size: typeof SIZE,
		run: { job: string; command: string }
	): void;
	isRunning(at: { workspaceId: string; terminal: string }): boolean;
	close(at: { workspaceId: string; terminal: string }): void;
};

export function createWorkflows(
	store: EventStore<GeordiEvent>,
	{
		terminals,
		scrollback,
		send,
		ready,
		config,
		standing,
		idle,
		failedAt
	}: {
		terminals: Terminals;
		/** A terminal's recent output, from the daemon. */
		scrollback: (terminalId: string) => Promise<{ data: string } | null>;
		/** Says something to the workspace's agent, as the person. */
		send: (workspaceId: string, text: string, actor: string | null) => void;
		/** Throws if the workspace can't be told anything now (archived, or held for something). */
		ready: (workspaceId: string) => void;
		/** The workspace's repository's workflow, as the daemon reads it now. */
		config: (workspaceId: string) => Promise<WorkflowStep[]>;
		/**
		 * How the workspace's work stands, as standings know it: `upstream` `undefined` while
		 * the forge has not answered, `settled` unless a look is under way that may change it
		 * (as at the end of a turn). `null` while nothing is known.
		 */
		standing: (workspaceId: string) => {
			changes: Changes | null;
			upstream?: Pick<Upstream, 'pull'> | null;
			settled: boolean;
		} | null;
		/**
		 * Whether the workspace's agent is done with what it was given: its last turn completed,
		 * nothing waits to be sent, it is not archived. Auto mode acts only then.
		 */
		idle: (workspaceId: string) => boolean;
		/**
		 * When the agent's last turn failed by itself (not stopped by a person), while it is not
		 * at work and nothing waits to be sent; `null` otherwise.
		 */
		failedAt: (workspaceId: string) => string | null;
	}
) {
	const projection = store.project(
		'workflows',
		() => new Map<string, Workflow>(),
		(all, event) => {
			// (a purged workspace's workflow stays here until the forge restarts: nobody asks for it)
			const { id } = event.data as { id: string };
			if (event.type === 'workflow.started') {
				all.set(id, {
					actedAt: event.at,
					steps: event.data.steps,
					step: 0,
					run: 0,
					results: {},
					overruled: [],
					approved: [],
					noted: [],
					outcomes: {},
					auto: false,
					retries: 0
				});
				return all;
			}
			if (event.type === 'workflow.stopped') {
				all.delete(id);
				return all;
			}
			const workflow = all.get(id);
			if (!workflow) return all;
			if (event.type === 'workflow.advanced') {
				if (event.data.overruled) workflow.overruled.push(workflow.step);
				if (event.data.states) workflow.outcomes[workflow.step] = event.data.states;
				workflow.step = event.data.step;
				if (workflow.step >= workflow.steps.length) workflow.finishedAt = event.at;
				if (!event.data.auto) workflow.actedAt = event.at;
				workflow.retries = 0;
				delete workflow.stuck;
			} else if (event.type === 'workflow.auto') {
				// (going on by itself again is not moving on past what failed: it carries on)
				workflow.auto = event.data.on;
				workflow.retries = 0;
				if (event.data.reason) workflow.autoStopped = event.data.reason;
				else delete workflow.autoStopped;
			} else if (event.type === 'workflow.retried') workflow.retries++;
			else if (event.type === 'workflow.stuck')
				workflow.stuck = { step: event.data.step, reason: event.data.reason };
			else if (event.type === 'workflow.resumed') {
				delete workflow.stuck;
				workflow.retries = 0;
				workflow.actedAt = event.at;
			} else if (event.type === 'workflow.noted') {
				if (!workflow.noted.includes(event.data.step)) workflow.noted.push(event.data.step);
			} else if (event.type === 'workflow.approved') {
				if (!workflow.approved.includes(event.data.step)) workflow.approved.push(event.data.step);
				workflow.actedAt = event.at;
			} else if (event.type === 'workflow.checking') workflow.run = event.data.run;
			else if (event.type === 'workflow.checked') {
				const { step, check, run, status, output } = event.data;
				workflow.results[resultKey(step, check)] = {
					run,
					status,
					...(output !== undefined && { output }),
					at: event.at
				};
			}
			return all;
		},
		['workflow']
	);

	const of = (id: string) => projection.get().get(id) ?? null;
	const terminalOf = (workspaceId: string, step: number, check: number) => ({
		workspaceId,
		terminal: JOB_TERMINAL + checkJob(step, check)
	});
	const commandsOf = (workflow: Workflow, step: number) =>
		(workflow.steps[step]?.checks ?? []).flatMap((check, index) =>
			'run' in check ? [{ index, command: check.run }] : []
		);
	/** Results being read from a terminal now: each is recorded once. */
	const reading = new Set<string>();
	/**
	 * Workspaces whose checks are due again once the run still going has ended: a turn
	 * ended while it ran, so that what it says may be of code from before.
	 */
	const due = new Set<string>();
	const running = (id: string, workflow: Workflow) =>
		commandsOf(workflow, workflow.step).some(({ index }) =>
			terminals.isRunning(terminalOf(id, workflow.step, index))
		);

	/** Closes the terminals of a step's commands: their output is no longer what counts. */
	function closeStep(id: string, workflow: Workflow, step: number) {
		for (const { index } of commandsOf(workflow, step))
			terminals.close(terminalOf(id, step, index));
	}

	/** How each of the current step's checks stands now. */
	function statesOf(id: string, workflow: Workflow): CheckState[] {
		return checkStates(
			workflow,
			workflow.step,
			(job) => {
				const at = checkOfJob(job);
				return !!at && terminals.isRunning(terminalOf(id, at.step, at.check));
			},
			standing(id)
		);
	}

	/** What auto mode tells the agent when a step's checks fail: each that failed, and why. */
	function failures(workflow: Workflow, states: CheckState[]): string {
		const { step } = workflow;
		const lines = workflow.steps[step].checks.flatMap((check, index) => {
			if (states[index] !== 'failed') return [];
			if ('builtin' in check) return [`- ${BUILTIN_CHECKS[check.builtin]}: not yet.`];
			const name = check.name ? `${check.name} (\`${check.run}\`)` : `\`${check.run}\``;
			const output = workflow.results[resultKey(step, index)]?.output;
			const tail = output && output.length > TOLD ? '…' + output.slice(-TOLD) : output;
			return [`- ${name} failed.`, ...(tail ? ['', '````', tail, '````', ''] : [])];
		});
		return [
			`The checks of step “${workflow.steps[step].title}” did not pass:`,
			'',
			...lines,
			'',
			'Fix what they point to. When your turn ends, Geordi runs them again.'
		].join('\n');
	}

	/**
	 * Auto mode, once the agent is done and the current step's checks have all said how
	 * they stand: on to the next step if they passed, the failures to the agent if not (until
	 * it has had enough tries), nothing while something is still to come (CI, a review).
	 */
	function evaluate(id: string) {
		const workflow = of(id);
		if (!workflow?.auto || workflow.step >= workflow.steps.length || !done(id, workflow)) return;
		if (workflow.stuck) return; // the person's, until they say how to go on
		if (!standing(id)?.settled) return;
		const states = statesOf(id, workflow);
		if (states.includes('running') || states.includes('unknown')) return;
		if (states.includes('failed')) {
			if (workflow.retries >= MAX_RETRIES)
				return stuck(
					id,
					workflow,
					`its checks still failed after ${MAX_RETRIES} tries: ${failedNames(workflow, states)}.`
				);
			ready(id);
			store.append({
				type: 'workflow.retried',
				stream: `workspace:${id}`,
				data: { id, step: workflow.step }
			});
			return send(id, failures(workflow, states), null);
		}
		if (states.includes('waiting')) return;
		moveOn(id, workflow, workflow.step, false, null, true);
	}

	/** The checks that failed, by name, for saying why a step is stuck. */
	function failedNames(workflow: Workflow, states: CheckState[]) {
		return workflow.steps[workflow.step].checks
			.filter((_, index) => states[index] === 'failed')
			.map((check) =>
				'builtin' in check ? BUILTIN_CHECKS[check.builtin] : (check.name ?? check.run)
			)
			.join(', ');
	}

	/** Auto mode gives the step to the person: it waits for them to approve it, or to write. */
	function stuck(id: string, workflow: Workflow, reason: string) {
		store.append({
			type: 'workflow.stuck',
			stream: `workspace:${id}`,
			data: { id, step: workflow.step, reason }
		});
	}

	/**
	 * Whether the agent is done with what it was given, for auto mode to act: its last turn
	 * completed; or it failed, and the person moved the workflow on (or had it go on) since.
	 */
	function done(id: string, workflow: Workflow) {
		if (idle(id)) return true;
		const failed = failedAt(id);
		return !!failed && !!workflow.actedAt && workflow.actedAt > failed;
	}

	/** Safely: what auto mode does must never break what asked it to look. */
	function evaluateSafely(id: string) {
		try {
			evaluate(id);
		} catch (cause) {
			console.warn(`[workflow ${id}] auto mode: ${cause instanceof Error ? cause.message : cause}`);
		}
	}

	function moveOn(
		id: string,
		workflow: Workflow,
		from: number,
		overruled: boolean,
		actor: string | null,
		auto = false
	) {
		const step = from + 1;
		// not a step further for an agent that can't be given it
		if (step < workflow.steps.length) ready(id);
		due.delete(id);
		// a command still running when the person moved on never said how it went
		const states = statesOf(id, workflow).map((state) =>
			state === 'running' ? ('unknown' as const) : state
		);
		store.append(
			{
				type: 'workflow.advanced',
				stream: `workspace:${id}`,
				data: {
					id,
					step,
					...(overruled && { overruled: true as const }),
					...(auto && { auto: true as const }),
					...(states.length && { states })
				}
			},
			{ actor }
		);
		enter(id, step, actor);
	}

	/**
	 * Shows the person the step's `message` in the conversation, once. It is never sent to
	 * the agent: it is the person's, as for a review.
	 */
	function note(id: string, step: number, actor: string | null = null) {
		const workflow = of(id);
		const { title, message } = workflow?.steps[step] ?? {};
		if (!workflow || !message || workflow.noted.includes(step)) return;
		store.append(
			{
				type: 'workflow.noted',
				stream: `workspace:${id}`,
				data: { id, step, title: title!, text: message }
			},
			{ actor }
		);
	}

	/**
	 * The workflow has just come to `step`: its prompt goes to the agent; a step without one
	 * is the person's alone, and shows them its message at once.
	 */
	function enter(id: string, step: number, actor: string | null) {
		const workflow = of(id);
		const prompt = workflow?.steps[step]?.prompt;
		if (!workflow || step >= workflow.steps.length) return;
		if (prompt) return send(id, prompt, actor);
		note(id, step, actor);
		// nothing for the agent to do: auto mode may go on at once, or wait at its gate
		evaluateSafely(id);
	}

	function check(id: string, actor: string | null = null) {
		const workflow = of(id);
		if (!workflow || workflow.step >= workflow.steps.length) return;
		const { step } = workflow;
		const commands = commandsOf(workflow, step);
		if (!commands.length) return;
		// a command still at it from before would be counted for this run: this one follows it
		if (running(id, workflow)) return void due.add(id);
		due.delete(id);
		store.append(
			{
				type: 'workflow.checking',
				stream: `workspace:${id}`,
				data: { id, step, run: workflow.run + 1 }
			},
			{ actor }
		);
		for (const { index, command } of commands)
			terminals.start(terminalOf(id, step, index), SIZE, {
				job: checkJob(step, index),
				command
			});
	}

	return {
		of,

		/** What agents are told of their workspace's workflow; `null` without one. */
		brief(id: string) {
			const workflow = of(id);
			if (!workflow || workflow.step >= workflow.steps.length) return null;
			return {
				step: workflow.step + 1,
				steps: workflow.steps.length,
				title: workflow.steps[workflow.step].title,
				checks: workflow.steps[workflow.step].checks.map((check) =>
					'builtin' in check
						? BUILTIN_CHECKS[check.builtin]
						: check.name
							? `${check.name} (\`${check.run}\`)`
							: `\`${check.run}\` passes`
				),
				auto: workflow.auto
			};
		},

		/** Starts the repository's workflow, over if there was one: its first step's prompt goes to the agent. */
		async start(id: string, actor: string | null = null, auto = false) {
			let steps: WorkflowStep[];
			try {
				steps = await config(id);
			} catch (cause) {
				error(502, cause instanceof Error ? cause.message : String(cause));
			}
			if (!steps.length) error(409, 'The repository has no workflow');
			// a workspace that can't be told anything (archived, being moved) starts nothing
			ready(id);
			const before = of(id);
			if (before)
				for (let step = 0; step < before.steps.length; step++) closeStep(id, before, step);
			due.delete(id);
			// before the prompt, which goes out with the agent's instructions: they name the step
			store.append(
				{ type: 'workflow.started', stream: `workspace:${id}`, data: { id, steps } },
				{ actor }
			);
			if (auto)
				store.append(
					{ type: 'workflow.auto', stream: `workspace:${id}`, data: { id, on: true } },
					{ actor }
				);
			enter(id, 0, actor);
		},

		/**
		 * Moves on from the current step: the next one's prompt goes to the agent. `overruled`
		 * says the current step's checks did not all pass.
		 */
		advance(id: string, from: number, overruled: boolean, actor: string | null = null) {
			const workflow = of(id);
			if (!workflow) error(409, 'This workspace follows no workflow');
			// asked of a step it has already left: from a page that had not heard yet
			if (workflow.step !== from || from >= workflow.steps.length) return;
			moveOn(id, workflow, from, overruled, actor);
		},

		/**
		 * Turns auto mode on or off. Turned on while the agent is done, it looks at once: after
		 * running the step's commands again, so that it acts on what the code says now.
		 */
		setAuto(id: string, on: boolean, actor: string | null = null) {
			const workflow = of(id);
			if (!workflow) error(409, 'This workspace follows no workflow');
			if (workflow.auto === on) return;
			store.append(
				{ type: 'workflow.auto', stream: `workspace:${id}`, data: { id, on } },
				{ actor }
			);
			// turned on again at a stuck step: the person has it tried again
			if (on && workflow.stuck)
				store.append(
					{ type: 'workflow.resumed', stream: `workspace:${id}`, data: { id } },
					{ actor }
				);
			if (!on || !done(id, of(id)!)) return;
			if (commandsOf(workflow, workflow.step).length) check(id, actor);
			else evaluateSafely(id);
		},

		/** The workflow with how each of its current step's checks stands; `null` without one. */
		view(id: string): WorkflowView | null {
			const workflow = of(id);
			return workflow && { ...workflow, states: statesOf(id, workflow) };
		},

		/** How the work stands may have changed: auto mode looks again, where it is on. */
		standingsChanged() {
			for (const [id, workflow] of projection.get()) if (workflow.auto) evaluateSafely(id);
		},

		/**
		 * A person approves the current step (`from`, as they saw it): its human gate opens,
		 * and auto mode may move on.
		 */
		approve(id: string, from: number, actor: string | null = null) {
			const workflow = of(id);
			if (!workflow) error(409, 'This workspace follows no workflow');
			// a stuck step, approved: the person says to go on past it
			if (workflow.step === from && workflow.stuck?.step === from)
				return moveOn(id, workflow, from, statesOf(id, workflow).includes('failed'), actor);
			if (workflow.step !== from || workflow.approved.includes(from)) return;
			const gated = workflow.steps[from]?.checks.some(
				(check) => 'builtin' in check && check.builtin === 'approved'
			);
			if (!gated) error(409, 'This step asks for no approval');
			store.append(
				{ type: 'workflow.approved', stream: `workspace:${id}`, data: { id, step: from } },
				{ actor }
			);
			evaluateSafely(id);
		},

		/** Runs the current step's commands (again). */
		check,

		stop(id: string, actor: string | null = null) {
			const workflow = of(id);
			if (!workflow) return;
			for (let step = 0; step < workflow.steps.length; step++) closeStep(id, workflow, step);
			due.delete(id);
			store.append(
				{ type: 'workflow.stopped', stream: `workspace:${id}`, data: { id } },
				{ actor }
			);
		},

		/**
		 * The agent's turn ended, and no other began: the current step's commands say whether
		 * it is done. The caller makes sure it did (a daemon may report an end twice, or late),
		 * and says whether the person's own message began it (`fromPerson`).
		 */
		turnEnded(id: string, fromPerson = false) {
			// the agent has done the step's part: now the person is told theirs, if it has one
			const workflow = of(id);
			if (workflow) note(id, workflow.step);
			// a stuck step is tried again when the person had the agent go on (not when it began
			// a turn of its own accord)
			if (workflow?.stuck && fromPerson)
				store.append({ type: 'workflow.resumed', stream: `workspace:${id}`, data: { id } });
			check(id);
			// a step with nothing to run is settled by how the work stands, once that is known
			evaluateSafely(id);
		},

		/**
		 * The agent's turn failed, and nobody stopped it (a provider error, a crash; the turn
		 * lost while a daemon was away): in auto mode, the step is the person's. Agent CLIs
		 * retry what is worth retrying themselves; what still fails needs someone to look.
		 */
		turnFailed(id: string, error: string) {
			const workflow = of(id);
			if (!workflow?.auto || workflow.step >= workflow.steps.length || workflow.stuck) return;
			stuck(id, workflow, `the agent's turn failed: ${error}`);
		},

		/**
		 * A terminal's command ended (or a reconnecting daemon says it had): if it is a check of
		 * the current run, its result is recorded, once.
		 */
		async ended(terminalId: string, status: number) {
			const [id, terminal] = [
				terminalId.slice(0, terminalId.indexOf(':')),
				terminalId.slice(terminalId.indexOf(':') + 1)
			];
			if (!terminal.startsWith(JOB_TERMINAL)) return;
			try {
				await record(id, terminalId, terminal, status);
			} finally {
				// a run that was due once this one ended; otherwise, auto mode may act on it
				const workflow = of(id);
				if (due.has(id) && workflow && !running(id, workflow)) check(id);
				else evaluateSafely(id);
			}
		}
	};

	/** Records how a check of the current run ended, once. */
	async function record(id: string, terminalId: string, terminal: string, status: number) {
		const job = checkOfJob(terminal.slice(JOB_TERMINAL.length));
		const workflow = of(id);
		if (!job || !workflow || job.step !== workflow.step || workflow.run === 0) return;
		const key = resultKey(job.step, job.check);
		const { run } = workflow;
		if ((workflow.results[key]?.run ?? 0) >= run || reading.has(key + ':' + id)) return;
		reading.add(key + ':' + id);
		try {
			const output =
				status === 0
					? undefined
					: outputTail((await scrollback(terminalId).catch(() => null))?.data ?? '');
			// what happened while we read: a newer run, another step, a stop
			const now = of(id);
			if (!now || now.step !== job.step || now.run !== run) return;
			if ((now.results[key]?.run ?? 0) >= run) return;
			store.append({
				type: 'workflow.checked',
				stream: `workspace:${id}`,
				data: { id, step: job.step, check: job.check, run, status, ...(output && { output }) }
			});
		} finally {
			reading.delete(key + ':' + id);
		}
	}
}
