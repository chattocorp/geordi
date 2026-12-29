import type { DaemonMessage, ForgeMessage, RepoConfig, TerminalSize } from '@geordi/protocol';
import type { ConfigFor } from './task-config.ts';
import { inWorktree } from './worktree-queue.ts';
import { locateWorktree, worktreePath, verifyLinks, type Worktree } from './worktree.ts';
import { ownPortEnv, portTaken } from './ports.ts';
import {
	closeTerminal,
	openTerminal,
	resizeTerminal,
	endedTerminals,
	runningTerminals,
	scrollbackOf,
	writeTerminal
} from './terminals.ts';

/** What a job's terminal runs when its command is not one that was seen and agreed to. */
const RUN_CHANGED = `echo 'This is not the command you agreed to run: the repository'"'"'s Geordi configuration has changed. Start it again to see and run what it says now.'; exit 1`;

/** What a job's terminal runs when another program has its port: says so (in `GEORDI_PORT_TAKEN`). */
const PORT_TAKEN = `echo "$GEORDI_PORT_TAKEN"; exit 1`;

type Open = Extract<ForgeMessage, { type: 'terminal.open' }>;

/** Recheck the command and its approval at launch. The repository file can change after review (FDR-006). */
async function jobOptions(
	{ run, terminalId }: Open,
	config: RepoConfig,
	env: Record<string, string>
) {
	if (!run) return { env, command: undefined, closeOnSuccess: false };
	const closeOnSuccess = run.job === 'setup';
	const job = closeOnSuccess
		? config.setup && { ...config.setup, ports: [] }
		: config.tasks.find((task) => task.name === run.job);
	if (!job?.command || job.command !== run.command || !job.approved)
		return { env, command: RUN_CHANGED, closeOnSuccess };

	const taskEnv = { ...env, ...ownPortEnv(job) };
	// A running task may already own its ports. Check only when starting a new process.
	if (!runningTerminals().includes(terminalId) || terminalId in endedTerminals()) {
		for (const { port } of job.ports) {
			const taken = await portTaken(port);
			if (taken)
				return {
					env: { ...taskEnv, GEORDI_PORT_TAKEN: taken },
					command: PORT_TAKEN,
					closeOnSuccess
				};
		}
	}
	return { env: taskEnv, command: job.command, closeOnSuccess };
}

export function createTerminalCommands(
	worktreesDir: string,
	configFor: ConfigFor,
	sendLive: (message: DaemonMessage) => void
) {
	/** What a terminal's output and its end are sent as. */
	function relay(terminalId: string) {
		return {
			output: (data: string, offset = 0) =>
				sendLive({ type: 'terminal.output', terminalId, data, offset }),
			exit: () => sendLive({ type: 'terminal.exit', terminalId })
		};
	}

	/**
	 * Runs a command of the repository's in a terminal of its own, for whoever looks to see,
	 * and resolves once the command has ended: with its status (`null` if the terminal was
	 * closed first, or it ran out of `timeoutMs`) and what it put out.
	 */
	function runScript(
		worktree: Worktree,
		terminalId: string,
		command: string,
		env: Record<string, string>,
		{
			timeoutMs,
			setup,
			skippedSetup
		}: { timeoutMs?: number; setup?: string; skippedSetup?: boolean } = {}
	): Promise<{ status: number | null; output: string }> {
		const { output, exit } = relay(terminalId);
		return new Promise((resolve) => {
			if (runningTerminals().includes(terminalId)) return resolve({ status: null, output: '' });
			verifyLinks(worktree);
			const timer = timeoutMs ? setTimeout(() => closeTerminal(terminalId), timeoutMs) : undefined;
			openTerminal(
				terminalId,
				worktree.path,
				{
					cols: 120,
					rows: 30,
					closeOnSuccess: setup !== undefined,
					skippedSetup,
					command,
					env,
					onEnded: (status) => {
						clearTimeout(timer);
						if (status !== null) sendLive({ type: 'terminal.ended', terminalId, status });
						resolve({ status, output: scrollbackOf(terminalId)?.data ?? '' });
					}
				},
				() => verifyLinks(worktree),
				output,
				exit
			);
			// a setup's terminal, started again, runs the setup script again
			sendLive({
				type: 'terminal.opened',
				skippedSetup,
				terminalId,
				...(setup && { run: { job: 'setup', command: setup } })
			});
		});
	}

	// Terminal preparation can still be queued or checking ports when a close arrives.
	const openingTerminals = new Map<string, TerminalSize>();

	function handle(message: Extract<ForgeMessage, { type: `terminal.${string}` }>) {
		switch (message.type) {
			case 'terminal.open': {
				const { terminalId } = message;
				const opening = { cols: message.cols, rows: message.rows };
				openingTerminals.set(terminalId, opening);
				const { output, exit } = relay(terminalId);
				return inWorktree(worktreePath(worktreesDir, message), async () => {
					try {
						const worktree = await locateWorktree(worktreesDir, message);
						const guard = () => verifyLinks(worktree);
						const { config, env } = await configFor(worktree, message, { running: true });
						const options = await jobOptions(message, config, env);
						if (openingTerminals.get(terminalId) !== opening) return;
						guard();
						openTerminal(
							terminalId,
							worktree.path,
							{
								...message,
								...opening,
								...options,
								// a job that has ended is no longer running, though its terminal is still there
								onEnded: (status) =>
									status !== null && sendLive({ type: 'terminal.ended', terminalId, status })
							},
							guard,
							output,
							exit
						);
					} catch (error) {
						if (openingTerminals.get(terminalId) !== opening) return;
						output(`${error instanceof Error ? error.message : String(error)}\r\n`);
						exit();
					} finally {
						if (openingTerminals.get(terminalId) === opening) openingTerminals.delete(terminalId);
					}
				});
			}

			case 'terminal.input':
				writeTerminal(message.terminalId, message.data);
				break;

			case 'terminal.resize': {
				const opening = openingTerminals.get(message.terminalId);
				if (opening) Object.assign(opening, { cols: message.cols, rows: message.rows });
				resizeTerminal(message.terminalId, message);
				break;
			}

			case 'terminal.close':
				openingTerminals.delete(message.terminalId);
				closeTerminal(message.terminalId);
				break;
		}
	}
	return { handle, runScript };
}
