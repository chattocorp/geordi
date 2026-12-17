import { error } from '@sveltejs/kit';
import { problemOf } from '#lib/problem.ts';
import {
	dependentsOf,
	JOB_TERMINAL,
	terminalText,
	type DaemonRequest,
	type DaemonResults,
	type RepoConfig,
	type PortConflict,
	type WorktreeRef
} from '@geordi/protocol';
import { terminalIdOf, type createTerminals } from './terminals.ts';

/** How long a task gets to be up before what needs it goes ahead regardless. */
const READY_MS = 30_000;
/** Allow room for terminal controls, then bound the text sent to the agent. */
const OUTPUT_CHARS = 4_000;
const OUTPUT_LINES = 40;
/** A terminal nobody is looking at yet has to have some size. */
const SIZE = { cols: 120, rows: 30 };
/** Host names on this machine, whose ports the daemon can ask about. */
const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\]|[a-z0-9-]+\.localhost)$/;

type Ask = <K extends DaemonRequest['kind']>(
	request: Extract<DaemonRequest, { kind: K }>,
	timeoutMs?: number
) => Promise<DaemonResults[K]>;

type Task = RepoConfig['tasks'][number];
type TaskReport = { name: string } & (
	| { status: 'running' | 'stopped' }
	| { status: 'finished'; exitCode: number; output: string | null }
);
/** How running one of the tasks asked for went: where to look at it, or what kept it. */
export type Outcome = {
	href?: string;
	problem?: string;
	stopped?: true;
	conflict?: PortConflict & { job: string };
};

/**
 * Runs and stops the tasks a repository has for a workspace (FDR-006), in the order they
 * need each other. Their commands are terminals, which live in the daemon: this only says
 * which to start when, and tracks launches until they settle.
 */
export function createJobs(
	terminals: ReturnType<typeof createTerminals>,
	ask: Ask,
	ref: (workspaceId: string) => WorktreeRef
) {
	const terminalOf = (workspaceId: string, job: string) => ({
		workspaceId,
		terminal: JOB_TERMINAL + job
	});

	/** Closing the terminal can cost us its output, but we still know the exit code. */
	async function finished(
		workspaceId: string,
		name: string,
		exitCode: number
	): Promise<TaskReport> {
		const terminalId = terminalIdOf(terminalOf(workspaceId, name));
		const replay = await ask(
			{ kind: 'scrollback', terminalId, tailChars: OUTPUT_CHARS * 4 },
			3_000
		).catch(() => null);
		const output = replay
			? terminalText(replay.data)
					.trim()
					.slice(-OUTPUT_CHARS)
					.split('\n')
					.slice(-OUTPUT_LINES)
					.join('\n')
			: null;
		return { name, status: 'finished', exitCode, output };
	}

	/** Stop also wakes launches waiting for prerequisites, port checks, or a URL. */
	const launches = new Set<{
		workspaceId: string;
		starting: Set<string>;
		stop: (name: string) => void;
	}>();
	const listeners = new Set<(workspaceId: string) => void>();
	const changed = (workspaceId: string) => listeners.forEach((listener) => listener(workspaceId));

	/** The workspace's configuration as the daemon reads it now. */
	async function configOf(workspaceId: string): Promise<RepoConfig> {
		try {
			return await ask({ kind: 'config', ...ref(workspaceId) });
		} catch (cause) {
			error(502, cause instanceof Error ? cause.message : String(cause));
		}
	}

	/** Whether something listens on `port`, within the time a task gets. */
	const answers = (port: number, family?: 4 | 6) =>
		ask({ kind: 'portReady', port, family, timeoutMs: READY_MS }, READY_MS + 10_000);

	/**
	 * Waits for a task to be up: for something to listen on each of its ports (at once,
	 * without any). One that never does (a desktop app, a game) is taken to be up once it
	 * has had its time, if it still runs.
	 */
	async function up(workspaceId: string, task: Task) {
		const listens = await Promise.all(task.ports.map(({ port }) => answers(port)));
		if (!listens.every(Boolean) && !terminals.isRunning(terminalOf(workspaceId, task.name)))
			throw new Error(`${task.label ?? task.name} ended before it was up: look at its terminal`);
	}

	/**
	 * Where a task's URL leads, once something answers there. Only this machine is asked:
	 * elsewhere (a cluster's ingress, a hosted page) is opened as it is.
	 */
	async function reach(task: Task, href: string): Promise<Outcome> {
		const url = new URL(href);
		if (!LOCAL.test(url.hostname)) return { href };
		const port = Number(url.port || (url.protocol === 'https:' ? 443 : 80));
		const family = url.hostname === '127.0.0.1' ? 4 : url.hostname === '[::1]' ? 6 : undefined;
		if (!(await answers(port, family)))
			return { problem: `${task.label ?? task.name}: port ${port} did not become reachable` };
		return { href };
	}

	return {
		starting(workspaceId: string) {
			return [
				...new Set(
					[...launches]
						.filter((launch) => launch.workspaceId === workspaceId)
						.flatMap((launch) => [...launch.starting])
				)
			];
		},

		subscribe(listener: (workspaceId: string) => void) {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},

		async list(workspaceId: string) {
			const { tasks, problem } = await configOf(workspaceId);
			return {
				tasks: tasks.map((task) => ({
					...task,
					running: terminals.isRunning(terminalOf(workspaceId, task.name))
				})),
				problem
			};
		},

		/** Follow one command, including a run that ended before the caller could wait. */
		async wait(workspaceId: string, name: string, timeoutMs: number): Promise<TaskReport> {
			const deadline = Date.now() + timeoutMs;
			const { tasks, problem } = await configOf(workspaceId);
			if (problem) error(400, problem);
			const task = tasks.find((task) => task.name === name);
			if (!task) error(404, 'Unknown task');
			if (task.command === null)
				error(400, 'This task only opens a link and has no command to wait for');

			const at = terminalOf(workspaceId, name);
			// While waiting for prerequisites, the terminal can still show the last run.
			const starting = () =>
				[...launches].some(
					(launch) => launch.workspaceId === workspaceId && launch.starting.has(name)
				);
			let pending = starting() && !terminals.isRunning(at);
			return new Promise<TaskReport>((resolve) => {
				function check(changedId?: string) {
					if (changedId && changedId !== workspaceId) return;
					const state = terminals.commandStatus(at);
					if (state === 'running') pending = false;
					if (state === 'running' || (pending && starting())) {
						if (deadline <= Date.now()) timeout();
						return;
					}
					dispose();
					if (pending || state === 'stopped') return resolve({ name, status: 'stopped' });
					// Request the tail as soon as the command ends, before a rerun can replace it.
					resolve(finished(workspaceId, name, state));
				}
				function timeout() {
					dispose();
					resolve({ name, status: 'running' });
				}
				function dispose() {
					clearTimeout(timer);
					unsubscribe();
					listeners.delete(check);
				}
				const unsubscribe = terminals.subscribe(check);
				if (pending) listeners.add(check);
				const timer = setTimeout(timeout, Math.max(0, deadline - Date.now()));
				check();
			});
		},

		/**
		 * Runs the tasks `names` and what they need, each once what it needs is up, sharing
		 * what they have in common; then says where each one's URL leads once it answers.
		 * `seen` has each command as the person asking saw it: the daemon runs no other.
		 */
		async run(
			workspaceId: string,
			names: string[],
			seen: Record<string, string>,
			confirmation?: string
		): Promise<Array<Outcome & { name: string }>> {
			const pending = new Map<string, Promise<Outcome>>();
			const waits = new Map<string, ReturnType<typeof Promise.withResolvers<Outcome>>>();
			const stopped = new Set<string>();
			const starting = new Set<string>();
			const launchRequest = {
				starting,
				workspaceId,
				stop(name: string) {
					stopped.add(name);
					waits.get(name)?.resolve({ stopped: true });
				}
			};
			launches.add(launchRequest);
			try {
				const { tasks } = await configOf(workspaceId);
				const byName = new Map(tasks.map((task) => [task.name, task]));
				function launch(name: string): Promise<Outcome> {
					const running = pending.get(name);
					if (running) return running;
					if (!terminals.isRunning(terminalOf(workspaceId, name))) {
						starting.add(name);
						changed(workspaceId);
					}
					const wait = Promise.withResolvers<Outcome>();
					waits.set(name, wait);
					const result = Promise.race([wait.promise, execute(name)]).catch((cause) => ({
						problem: problemOf(cause, `Could not run ${name}`)
					}));
					void result.then(() => {
						if (starting.delete(name)) changed(workspaceId);
					});
					pending.set(name, result);
					return result;
				}
				async function execute(name: string): Promise<Outcome> {
					const task = byName.get(name);
					if (stopped.has(name)) return { stopped: true };
					if (!task) return { problem: `There is no task "${name}" any more` };
					const dependencies = await Promise.all(task.needs.map(launch));
					if (stopped.has(name)) return { stopped: true };
					const failed = dependencies.find(
						(result) => result.stopped || result.problem || result.conflict
					);
					if (failed) return failed;
					if (task.command === null) return {};
					if (task.command !== seen[name] || !task.approved)
						return { problem: `Review the command for ${task.label ?? name} and run it again` };
					const at = terminalOf(workspaceId, name);
					if (!terminals.isRunning(at)) {
						const taken = await ask({
							kind: 'jobPort',
							...ref(workspaceId),
							job: name,
							confirmation
						});
						if (stopped.has(name)) return { stopped: true };
						if (taken) return { conflict: { ...taken, job: task.label ?? name } };
						terminals.start(at, SIZE, { job: name, command: task.command });
					}
					await up(workspaceId, task);
					return {};
				}
				const results = await Promise.all(
					[...new Set(names)].map(async (name) => {
						const outcome = await launch(name);
						const task = byName.get(name);
						if (stopped.has(name) || outcome.stopped) return { name, stopped: true as const };
						if (outcome.problem || outcome.conflict || !task?.href) return { name, ...outcome };
						return {
							name,
							...(await Promise.race([waits.get(name)!.promise, reach(task, task.href)]))
						};
					})
				);
				return results.map((result) =>
					stopped.has(result.name) ? { name: result.name, stopped: true as const } : result
				);
			} finally {
				// A stopped task can still have prerequisites starting independently.
				void Promise.allSettled(pending.values()).then(() => launches.delete(launchRequest));
			}
		},

		/** Runs the setup script again, as `command`: the one the person asking saw. */
		setUp(workspaceId: string, command: string) {
			const at = terminalOf(workspaceId, 'setup');
			if (!terminals.isRunning(at)) terminals.start(at, SIZE, { job: 'setup', command });
		},

		/** Stops a task, and the tasks that can't go on without it. */
		async stop(workspaceId: string, name: string) {
			const { tasks } = await configOf(workspaceId);
			for (const task of [name, ...dependentsOf(tasks, name)]) {
				for (const launch of launches) if (launch.workspaceId === workspaceId) launch.stop(task);
				terminals.close(terminalOf(workspaceId, task));
			}
		}
	};
}
