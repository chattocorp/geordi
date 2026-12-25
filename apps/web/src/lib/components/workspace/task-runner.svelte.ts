import {
	JOB_TERMINAL,
	dependentsOf,
	startOrder,
	type PortConflict,
	type Script,
	type RepoConfig
} from '@geordi/protocol';
import { untrack } from 'svelte';
import { SvelteMap, SvelteSet } from 'svelte/reactivity';
import type { JobState } from '@geordi/ui/JobMark.svelte';
import type { Outcome } from '#lib/server/jobs.ts';
import type { WorkspaceLive } from '#lib/server/views.ts';
import { problemOf } from '#lib/problem.ts';

export type TaskCommands = {
	runSetup: (args: { workspaceId: string; command: string }) => Promise<unknown>;
	approveRun: (args: { workspaceId: string; commands: string[] }) => Promise<unknown>;
	runTasks: (args: {
		workspaceId: string;
		tasks: string[];
		seen: Record<string, string>;
		confirmation?: string;
	}) => Promise<(Outcome & { name: string })[]>;
	stopJob: (args: { workspaceId: string; job: string }) => Promise<unknown>;
};

type TaskConfig = Pick<RepoConfig, 'setup' | 'tasks' | 'teardown' | 'file' | 'problem'>;
type State = Pick<WorkspaceLive, 'terminals' | 'startingJobs' | 'finished'> & {
	config: TaskConfig | null;
	skippedSetup?: boolean;
};

export const jobOf = (terminal?: string) =>
	terminal?.startsWith(JOB_TERMINAL) ? terminal.slice(JOB_TERMINAL.length) : undefined;

/** One runner per checkout, independent of which pane displays its tasks. */
export function taskRunner(
	id: string,
	read: () => State,
	{ approveRun, runSetup, runTasks, stopJob }: TaskCommands,
	{
		show,
		reveal,
		report
	}: { show: (job: string) => void; reveal: () => void; report: (message: string | null) => void }
) {
	const workspace = $derived(read());
	const config = $derived(workspace.config);
	const tasks = $derived(config?.tasks ?? []);
	function runLive(task: string) {
		const state = jobState(task);
		return state === 'running' || state === 'starting';
	}
	function runDefault() {
		const selected = tasks.filter((task) => task.default).map((task) => task.name);
		return selected.length ? launchTasks(selected) : reveal();
	}
	/** A task runs while its terminal is there and its command has not ended in it. */
	const isUp = (job: string) =>
		workspace.terminals.includes(JOB_TERMINAL + job) && !(JOB_TERMINAL + job in workspace.finished);
	/** How a task is: up once it listens on its ports; over, and how it went, once it ended. */
	function jobState(job: string): JobState {
		const terminal = JOB_TERMINAL + job;
		const ended = workspace.finished[terminal];
		if (workspace.terminals.includes(terminal) && ended !== undefined) return { ended };
		if (workspace.startingJobs.includes(job) || openingLinks.has(job)) return 'starting';
		return isUp(job) ? 'running' : 'stopped';
	}
	const setupState = $derived.by(() => {
		const setup = config?.setup;
		if (!setup) return;
		const state = jobState('setup');
		if (!workspace.skippedSetup && state === 'running') return 'running';
		if (!setup.approved) return 'review';
		if (workspace.skippedSetup) return 'skipped';
		if (typeof state === 'object' && state.ended !== 0) return 'failed';
	});
	function setUp() {
		const setup = config?.setup;
		if (!setup) return;
		agreedTo([{ name: 'setup', ...setup }], async () => {
			report(null);
			showWhenThere.add('setup');
			try {
				await runSetup({ workspaceId: id, command: setup.command });
			} catch (error) {
				showWhenThere.delete('setup');
				report(problemOf(error, 'Could not set up'));
			}
		});
	}
	const labelOf = (task: string) => tasks.find((other) => other.name === task)?.label ?? task;

	// The commands are in a file the agent can write, and run as the user, outside any
	// sandbox the agent is in. So they are shown, and agreed to, before they first run: once
	// per command and repository. The daemon keeps what was agreed to, and runs nothing else.
	type Seen = Record<string, string>;
	type Command = Script & { name: string; label?: string };
	let asking = $state<{ jobs: Command[]; then: () => void } | null>(null);

	/**
	 * Does `then` once the person has agreed to `commands`, and to the teardown script that is
	 * to clean up after what they run (it has no moment of its own to be asked in).
	 */
	function agreedTo(commands: Command[], then: () => void) {
		const teardown: Command[] = config?.teardown ? [{ name: 'teardown', ...config.teardown }] : [];
		const unseen = [...commands, ...teardown].filter((command) => !command.approved);
		if (unseen.length === 0) return then();
		asking = { jobs: unseen, then };
	}

	/** The tasks with a command that running `names` starts, in the order they start. */
	const commandsFor = (names: string[]) =>
		startOrder(tasks, names).flatMap((name) => {
			const task = tasks.find((task) => task.name === name);
			return task?.command
				? [{ name, label: task.label, command: task.command, approved: task.approved }]
				: [];
		});

	async function agree() {
		if (!asking) return;
		const { jobs: unseen, then } = asking;
		asking = null;
		report(null);
		try {
			await approveRun({ workspaceId: id, commands: unseen.map((job) => job.command) });
		} catch (error) {
			return report(problemOf(error, 'Could not run that'));
		}
		then();
	}

	/** Requested links without a command stay busy until their URL answers. */
	const openingLinks = new SvelteMap<string, symbol>();

	let blocked = $state<{
		conflict: PortConflict & { job: string };
		retry: () => void;
	} | null>(null);

	async function stop(job: string) {
		const affected = [job, ...dependentsOf(tasks, job)];
		const pending = affected.map((name) => [name, openingLinks.get(name)] as const);
		try {
			await stopJob({ workspaceId: id, job });
			for (const [name, launch] of pending) {
				if (openingLinks.get(name) !== launch) continue;
				openingLinks.delete(name);
				showWhenThere.delete(name);
			}
		} catch (error) {
			report(problemOf(error, 'Could not stop the task'));
		}
	}

	/** Links that were ready when no tab could be opened for them: offered in the Tasks tab. */
	const readyLinks = new SvelteMap<string, string>();

	/** Tasks whose terminal is to come to the front as soon as it is there. */
	const showWhenThere = new SvelteSet<string>();
	$effect(() => {
		for (const name of showWhenThere)
			if (workspace.terminals.includes(JOB_TERMINAL + name)) {
				showWhenThere.delete(name);
				untrack(() => show(name));
			}
	});

	/**
	 * Runs tasks and what they need, once the person has agreed to every command that would
	 * run; then opens each one's URL. `showTerminal`: bring the terminal of the (first) task
	 * to the front once it starts.
	 */
	function launchTasks(names: string[], confirmation?: string, showTerminal = false) {
		const commands = commandsFor(names);
		const seen: Seen = Object.fromEntries(commands.map((job) => [job.name, job.command]));
		agreedTo(commands, async () => {
			if (showTerminal) showWhenThere.add(names[0]);
			// a new tab has to be opened while the click still counts; where to comes later
			const tabs = new SvelteMap<string, Window | null>();
			for (const name of names) {
				readyLinks.delete(name);
				const leads = tasks.find((task) => task.name === name)?.href;
				if (leads && !('geordiDesktop' in globalThis))
					tabs.set(name, globalThis.open('about:blank', '_blank'));
			}
			const links = names.filter(
				(name) => tasks.find((task) => task.name === name)?.command === null
			);
			const launch = Symbol();
			for (const name of links) openingLinks.set(name, launch);
			report(null);
			try {
				const results = await runTasks({ workspaceId: id, tasks: names, seen, confirmation });
				// its terminal may be reported after this: it stays asked for, unless it did not start
				if (results.some((result) => result.stopped || result.problem || result.conflict))
					showWhenThere.delete(names[0]);
				const problems = new SvelteSet<string>();
				for (const { name, href, problem } of results) {
					if (problem) problems.add(problem);
					if (!href) continue;
					const tab = tabs.get(name);
					if (tab && !tab.closed) {
						tab.opener = null; // what is served there has no business with this page
						tab.location.href = href;
						tabs.delete(name);
					} else if ('geordiDesktop' in globalThis) globalThis.open(href, '_blank', 'noopener');
					else {
						readyLinks.set(name, href);
						reveal();
					}
				}
				report([...problems].join(' · ') || null);
				const conflict = results.find((result) => result.conflict)?.conflict;
				if (conflict)
					blocked = {
						conflict,
						retry: () =>
							launchTasks(
								results.filter((result) => result.conflict).map((result) => result.name),
								conflict.confirmation,
								showTerminal
							)
					};
			} catch (error) {
				report(problemOf(error, 'Could not run that'));
				showWhenThere.delete(names[0]);
			} finally {
				for (const tab of tabs.values()) tab?.close();
				for (const name of links) if (openingLinks.get(name) === launch) openingLinks.delete(name);
			}
		});
	}

	return {
		get tasks() {
			return tasks;
		},
		/** Whether there is a list to show: tasks, or what is wrong with the file that names them. */
		get listed() {
			return !!(tasks.length || config?.problem);
		},
		get config() {
			return config;
		},
		get asking() {
			return asking;
		},
		get blocked() {
			return blocked;
		},
		get readyLinks() {
			return readyLinks;
		},
		cancelApproval() {
			asking = null;
		},
		cancelConflict() {
			blocked = null;
		},
		agree,
		setUp,
		get setupState() {
			return setupState;
		},
		runLive,
		runDefault,
		launchTasks,
		labelOf,
		jobState,
		stop,
		show,
		hasTerminal: (name: string) => workspace.terminals.includes(JOB_TERMINAL + name)
	};
}
export type TaskRunner = ReturnType<typeof taskRunner>;
