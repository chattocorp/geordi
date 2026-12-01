import { stripVTControlCharacters } from 'node:util';
import { error } from '@sveltejs/kit';
import { JOB_TERMINAL, checkJob, checkOfJob, type WorkflowStep } from '@geordi/protocol';
import { resultKey, type Workflow } from '#lib/workflow.ts';
import type { EventStore, GeordiEvent } from './events/index.ts';

/*
 * Workflows (FDR-022): a repository's steps, copied into a workspace when a person starts
 * them, with what each step's checks said. The person moves the workflow on; Geordi runs
 * the current step's commands when the agent's turn ends, in terminals of their own, which
 * live in the daemon (ADR-003) and say how their command ended.
 */

type Stream = `workspace:${string}`;

export type WorkflowEvent =
	/** A person started the workflow: `steps` is the repository's, as it was then. */
	| { type: 'workflow.started'; stream: Stream; data: { id: string; steps: WorkflowStep[] } }
	/**
	 * The workflow moved on to `step` (`steps.length`: it is done). `overruled`: past a step
	 * whose checks did not all pass.
	 */
	| {
			type: 'workflow.advanced';
			stream: Stream;
			data: { id: string; step: number; overruled?: true };
	  }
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
		config
	}: {
		terminals: Terminals;
		/** A terminal's recent output, from the daemon. */
		scrollback: (terminalId: string) => Promise<{ data: string } | null>;
		/** Says something to the workspace's agent, as the person. */
		send: (workspaceId: string, text: string, actor: string | null) => void;
		/** The workspace's repository's workflow, as the daemon reads it now. */
		config: (workspaceId: string) => Promise<WorkflowStep[]>;
	}
) {
	const projection = store.project(
		'workflows',
		() => new Map<string, Workflow>(),
		(all, event) => {
			if (event.type === 'workspace.purged') {
				for (const { id } of event.data.workspaces) all.delete(id);
				return all;
			}
			if (!event.type.startsWith('workflow.')) return all;
			const { id } = event.data as { id: string };
			if (event.type === 'workflow.started') {
				all.set(id, { steps: event.data.steps, step: 0, run: 0, results: {}, overruled: [] });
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
				workflow.step = event.data.step;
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
		['workflow', 'workspace']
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

	/** Closes the terminals of a step's commands: their output is no longer what counts. */
	function closeStep(id: string, workflow: Workflow, step: number) {
		for (const { index } of commandsOf(workflow, step))
			terminals.close(terminalOf(id, step, index));
	}

	function check(id: string, actor: string | null = null) {
		const workflow = of(id);
		if (!workflow || workflow.step >= workflow.steps.length) return;
		const { step } = workflow;
		const commands = commandsOf(workflow, step);
		if (!commands.length) return;
		// a command still at it from before would be counted for this run
		if (commands.some(({ index }) => terminals.isRunning(terminalOf(id, step, index)))) return;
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
				checked: commandsOf(workflow, workflow.step).length > 0
			};
		},

		/** Starts the repository's workflow, over if there was one: its first step's prompt goes to the agent. */
		async start(id: string, actor: string | null = null) {
			let steps: WorkflowStep[];
			try {
				steps = await config(id);
			} catch (cause) {
				error(502, cause instanceof Error ? cause.message : String(cause));
			}
			if (!steps.length) error(409, 'The repository has no workflow');
			// first, so that a workspace that can't be told anything (archived) starts nothing
			send(id, steps[0].prompt, actor);
			const before = of(id);
			if (before)
				for (let step = 0; step < before.steps.length; step++) closeStep(id, before, step);
			store.append(
				{ type: 'workflow.started', stream: `workspace:${id}`, data: { id, steps } },
				{ actor }
			);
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
			const step = from + 1;
			store.append(
				{
					type: 'workflow.advanced',
					stream: `workspace:${id}`,
					data: { id, step, ...(overruled && { overruled: true as const }) }
				},
				{ actor }
			);
			if (step < workflow.steps.length) send(id, workflow.steps[step].prompt, actor);
		},

		/** Runs the current step's commands (again). */
		check,

		stop(id: string, actor: string | null = null) {
			const workflow = of(id);
			if (!workflow) return;
			for (let step = 0; step < workflow.steps.length; step++) closeStep(id, workflow, step);
			store.append(
				{ type: 'workflow.stopped', stream: `workspace:${id}`, data: { id } },
				{ actor }
			);
		},

		/** The agent's turn ended: the current step's commands say whether it is done. */
		turnEnded(id: string) {
			check(id);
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
	};
}
