/**
 * The host of one agent session (ADR-010): a small process of its own that runs the agent's
 * CLI and talks to it for as long as it runs, in the CLI's own protocol, over its standard
 * input and output. It needs no daemon: what it is to tell the CLI it reads from a file the
 * daemon appends to, and what the CLI does it writes to a file the daemon follows. So a
 * daemon can come and go (ADR-007) while the conversation, which needs both directions and
 * somebody who remembers where it stands, goes on.
 *
 * Started as `node host.ts <directory>`. The directory holds:
 * - `meta.json`: which agent, and what its CLI is started with (written by the daemon)
 * - `in.jsonl`: what to tell the CLI, one `Command` per line (appended to by the daemon)
 * - `out.jsonl`: what happened, one `AgentEvent` per line (written here)
 * - `err.log`: what the CLI wrote to its standard error
 * - `exit`: how it ended (`Exit`), once it has
 * - `stopped`: present if the session was ended on purpose
 *
 * The CLI is ended when it has had nothing to do for a while (it is started again, where it
 * left off, with the next message), but never while it has something running.
 */
import { startTurnDiff } from './turn-diff.ts';
import { signalTree } from './session-process.ts';
import { linesFrom } from './journal.ts';
import { setEntrypoint } from './agents/entrypoint.ts';
import { spawn } from 'node:child_process';
import {
	appendFileSync,
	closeSync,
	existsSync,
	openSync,
	readFileSync,
	renameSync,
	writeFileSync
} from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import type { Readable, Writable } from 'node:stream';
import {
	AGENT_NAMES,
	stoppedUnexpectedly,
	type Agent,
	type AgentCommand,
	type AgentEvent,
	type BackgroundTask,
	type ContextUsage,
	type ForgeMessage,
	type SessionModel,
	type UsageLimit
} from '@geordi/protocol';
import {
	agentExecutableProblem,
	agentProgram,
	programCommand,
	programVariable
} from './agents/program.ts';
import { connectOpenCode } from './agents/opencode.ts';
import { connectAgent } from './agents/acp.ts';
import { sandboxed } from './sandbox.ts';
import { API_SERVER, API_TOKEN_ENV, type SessionOptions } from './agents/adapter.ts';

/** What the host writes down: the agent's events, and what it says that is live (`AgentLive`). */
export type HostEvent = AgentEvent | LiveEvent;
export type LiveEvent =
	| { kind: 'session.model'; value: SessionModel }
	| { kind: 'background'; tasks: BackgroundTask[] }
	| { kind: 'usage'; usage: ContextUsage }
	| { kind: 'commands'; commands: AgentCommand[] }
	| { kind: 'limits'; limits: UsageLimit[]; at: number }
	| { kind: 'suggestion'; text: string | null };

export type Meta = {
	agent: Agent;
	options: SessionOptions;
	/** For Geordi's agent API; only passed on if `options.api` is set. */
	apiToken?: string;
};

export type Said = Pick<
	Extract<ForgeMessage, { type: 'agent.message' }>,
	'deliveryId' | 'prompt' | 'images'
>;

/** What a daemon tells a session. */
export type Command =
	/** Something to say to the agent: it starts a turn, or steers the one under way. */
	| ({ type: 'message' } & Said)
	/** Stops the turn under way; the CLI goes on running. */
	| { type: 'interrupt' }
	| { type: 'stopTask'; stopId: string }
	| { type: 'answer'; id: string; answers: string[] }
	/** Ends the CLI now, whatever it is doing. */
	| { type: 'close' };

/**
 * How a session ended: the CLI's exit code, and how much of `in.jsonl` (in bytes) reached it.
 * `vanished` if the host noted nothing and the daemon worked it out.
 */
export type Exit = { code: number | null; consumed: number; vanished?: true };

/** How often the input file is looked at. */
const POLL_MS = 100;
/** How long a CLI gets to do as it was told (stop a turn, end) before it is made to. */
const KILL_AFTER_MS = 10_000;
/** How soon a CLI that was signalled along with us is gone. */
const LEAVES_WITHIN_MS = 3000;
/** How long a CLI with nothing to do is kept running. */
const IDLE_MS = Number(process.env.GEORDI_SESSION_IDLE_MS) || 5 * 60_000;

const dir = process.argv[2];
const file = (name: string) => join(dir, name);
const { agent, options, apiToken } = JSON.parse(readFileSync(file('meta.json'), 'utf8')) as Meta;
const cmd = { claude: 'claude-agent-acp', codex: 'codex-acp', opencode: 'opencode' }[agent];

// Staged wrappers live next to the host. OpenCode implements ACP in the executable itself.
function wrapperEntry() {
	if (process.argv[3]) return process.argv[3]; // fixture for session tests
	if (agent === 'opencode') return;
	const bundled = join(import.meta.dirname, cmd + '.js');
	if (existsSync(bundled)) return bundled;
	const pkg = createRequire(import.meta.url).resolve(`@agentclientprotocol/${cmd}/package.json`);
	return join(dirname(pkg), 'dist/index.js');
}
const entry = wrapperEntry();

/** Whether a signal nobody in Geordi sent is ending the session: the computer shuts down, say. */
let interrupted = false;
/** Whether we are ending the process group ourselves. */
let killing = false;
// A signal meant to end the session reaches the whole process group, the CLI with it. We
// stay, to note how it ended.
for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP'] as const)
	process.on(signal, () => {
		if (interrupted || killing || ending || existsSync(file('stopped'))) return;
		interrupted = true;
		setTimeout(kill, KILL_AFTER_MS).unref();
	});

const env = { ...process.env, ...options.env };
// Inside the app we run as Electron told to be Node (`session.ts`). The agent's CLI, and
// everything it runs, must not be told so too: an Electron app started there would start
// as Node instead.
delete env.ELECTRON_RUN_AS_NODE;
// The agent's own program is the one the person has installed: the wrappers would otherwise
// look for a copy of their own, which Geordi leaves out (some 300 MB each).
const program = agentProgram(agent, env, options.executable);
if (!program && options.executable)
	throw new Error(
		agentExecutableProblem({ [agent]: options.executable }) ?? 'Executable unavailable'
	);
if (program) env[programVariable[agent]] = program;
const missing = program
	? undefined
	: `Geordi could not find \`${agent}\`. Install it, or put it on your PATH.`;
if (agent === 'claude') setEntrypoint(env, options.identify);
if (agent === 'codex') {
	const config = JSON.parse(env.CODEX_CONFIG || '{}');
	config.features = { ...config.features, default_mode_request_user_input: true };
	if (options.api && apiToken) {
		// Scope MCP tool approval to the server and workspace credential we inject.
		env[API_TOKEN_ENV] = apiToken;
		config.mcp_servers = {
			...config.mcp_servers,
			[API_SERVER]: {
				url: options.api.url,
				bearer_token_env_var: API_TOKEN_ENV,
				default_tools_approval_mode: 'approve'
			}
		};
	}
	env.CODEX_CONFIG = JSON.stringify(config);
}
const err = openSync(file('err.log'), 'a', 0o600);
if (agent === 'opencode' && options.instructions) {
	const path = file('opencode-instructions.md');
	writeFileSync(path, options.instructions, { mode: 0o600 });
	const config = JSON.parse(env.OPENCODE_CONFIG_CONTENT || '{}');
	env.OPENCODE_CONFIG_CONTENT = JSON.stringify({
		...config,
		instructions: [...(config.instructions ?? []), path]
	});
}
// A wrapper we run with our own runtime. In the app that is Electron, which has to be told
// to be Node to start, and forgets it again before the wrapper's code runs (`as-node.cjs`).
const asNode = process.versions.electron
	? ['--require', join(import.meta.dirname, 'as-node.cjs')]
	: [];
const starting: ReturnType<typeof programCommand> = entry
	? { file: process.execPath, args: [...asNode, entry], options: {} }
	: programCommand(program ?? cmd, ['acp']);
// In its sandbox, if the workspace asks for one (FDR-017): everything the CLI runs is in it too.
const command = sandboxed(starting.file, starting.args, options);
const child = spawn(command.file, command.args, {
	cwd: options.cwd,
	env: entry && process.versions.electron ? { ...env, ELECTRON_RUN_AS_NODE: '1' } : env,
	stdio: ['pipe', 'pipe', err],
	...starting.options
});
closeSync(err);
// both are pipes, as asked for
const stdin = child.stdin as Writable;
const stdout = child.stdout as Readable;
stdin.on('error', () => {}); // a CLI that has gone: its exit says so

/** Whether a turn is under way. */
let open = false;
/** Whether the turn under way was asked to stop: however it ends then, it was stopped. */
let stopping = false;
/** Whether the CLI was told that nothing more is coming. Nothing is read for it after that. */
let ending = false;
/** How much of `in.jsonl` has been passed on. */
let consumed = 0;
let idle: NodeJS.Timeout | undefined;
let unstoppable: NodeJS.Timeout | undefined;

const stopped = () => stopping || existsSync(file('stopped'));

let finishDiff: ReturnType<typeof startTurnDiff> | undefined;

function emit(event: HostEvent) {
	if (event.kind === 'turn.started') {
		if (open) return;
		open = true;
		if (options.worktree)
			safely('could not capture turn start', () => {
				finishDiff = startTurnDiff(options.worktree!, dir, options.sessionId);
			});
	} else if (event.kind === 'turn.completed' || event.kind === 'turn.failed') {
		if (!open) return;
		if (event.kind === 'turn.failed') {
			if (stopped())
				event = { ...event, error: 'Stopped', detail: undefined, interrupted: undefined };
			// Nobody here cancelled it: the signal did. Any other reason it gives is its own.
			else if (interrupted && event.error === 'Stopped')
				event = { ...event, error: stoppedUnexpectedly(agent), interrupted: true };
		}
		const capture = finishDiff;
		finishDiff = undefined;
		if (capture) {
			const ending = event;
			safely('could not capture turn changes', () => {
				const diff = capture();
				if (diff) event = { ...ending, diff };
			});
		}
		open = stopping = false;
		clearTimeout(unstoppable);
	}
	appendFileSync(file('out.jsonl'), JSON.stringify(event) + '\n', { mode: 0o600 });
}

const dialogue =
	agent === 'opencode'
		? connectOpenCode(options, apiToken, stdin, stdout, emit)
		: connectAgent(agent, options, apiToken, stdin, stdout, emit);
const ready = dialogue.initialize();
let pendingFailure: string | undefined;
function failed(error: unknown) {
	// The connection closed because the CLI is gone, or going: how it ended says more (`over`).
	if (stdout.readableEnded) return void setTimeout(kill, KILL_AFTER_MS).unref();
	if (pendingFailure !== undefined) return;
	const message = error instanceof Error ? error.message : String(error);
	pendingFailure = message;
	const report = () => {
		emit({ kind: 'turn.failed', error: message });
		end();
	};
	// A CLI that the signal reached too refuses what it was asked before it goes, in words that
	// don't say why. If it stays, the reason is its own.
	// The pipe can deliver the refusal before Node dispatches our copy of the
	// group signal. Give it one polling interval before deciding which applies.
	setTimeout(() => {
		if (interrupted) setTimeout(report, LEAVES_WITHIN_MS);
		else report();
	}, POLL_MS);
}

/** Ends everything in our process group but ourselves: the CLI, and what it started. */
function kill() {
	killing = true;
	try {
		if (process.platform === 'win32') {
			if (child.pid) signalTree(child.pid, 'SIGTERM');
		} else process.kill(0, 'SIGTERM');
	} catch {
		// nobody left
	}
	setTimeout(() => child.kill('SIGKILL'), KILL_AFTER_MS).unref();
}

/** Tells the CLI that nothing more is coming, which ends it. */
function end() {
	if (ending) return;
	ending = true;
	stdin.end();
	setTimeout(kill, KILL_AFTER_MS).unref();
}

function obey(command: Command) {
	switch (command.type) {
		case 'message':
			if (command.deliveryId) emit({ kind: 'message.received', id: command.deliveryId });
			emit({ kind: 'turn.started' }); // told now, rather than when the CLI gets round to it
			if (missing) return failed(missing);
			void ready.then(() => dialogue.message(command)).catch(failed);
			return;
		case 'stopTask':
			void dialogue.stopTask(command.stopId);
			return;
		case 'interrupt':
			if (!open || stopping) return;
			stopping = true;
			void ready.then(() => dialogue.interrupt()).catch(failed);
			unstoppable = setTimeout(kill, KILL_AFTER_MS);
			return;
		case 'answer':
			return dialogue.answer(command.id, command.answers);
		case 'close':
			return end();
	}
}

/** Whatever goes wrong with one line costs that line, never the session. */
function safely(what: string, run: () => void) {
	try {
		run();
	} catch (error) {
		console.error(`[host] ${what}:`, error);
	}
}

/** Passes on what the daemon has written since last time. */
function input() {
	if (ending || pendingFailure !== undefined) return;
	// Signalled, it is on its way out: only the turn under way is still its own to see through.
	if (interrupted && !open) return end();
	for (const { line, end } of linesFrom(file('in.jsonl'), consumed)) {
		consumed = end;
		safely('could not do as told', () => obey(JSON.parse(line)));
		if (ending || pendingFailure !== undefined) break; // commands after close belong to the next session
	}
	rest();
}

/** Ends a CLI that has had nothing to do for a while, and nothing running. */
function rest() {
	if (open || ending || dialogue.busy()) {
		clearTimeout(idle);
		idle = undefined;
		return;
	}
	idle ??= setTimeout(() => {
		idle = undefined;
		input(); // what was said in the meantime comes first
		if (!open && !dialogue.busy()) end();
	}, IDLE_MS);
}

function over(code: number | null, signal: NodeJS.Signals | null = null, problem?: string) {
	const said = readFileSync(file('err.log'), 'utf8').trim().slice(-2000);
	// Only a signal says so: an exit code, whatever it is, is the CLI's own doing.
	const cutOff = !problem && (interrupted || (signal !== null && !killing && !ending));
	// A CLI can exit on its own before the deferred report runs.
	if (!cutOff && pendingFailure !== undefined) emit({ kind: 'turn.failed', error: pendingFailure });
	emit({
		kind: 'turn.failed',
		error: problem ?? stoppedUnexpectedly(agent),
		detail: [signal ? `Ended by ${signal}` : `Exit code ${code}`, said].filter(Boolean).join('\n'),
		...(cutOff && { interrupted: true })
	});
	const exit: Exit = { code, consumed };
	// Renamed into place: the daemon must never read half of it.
	writeFileSync(file('exit.tmp'), JSON.stringify(exit));
	renameSync(file('exit.tmp'), file('exit'));
	process.exit(0);
}

child.on('error', () => over(127, null, `${AGENT_NAMES[agent]} could not be started`));
// `close`, not `exit`: only then has everything it wrote been read
child.on('close', (code, signal) => over(code, signal));

void ready.catch(failed);
input();
setInterval(input, POLL_MS);
