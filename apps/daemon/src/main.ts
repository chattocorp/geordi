import { releaseTurnRefs, turnFile } from './turn-blobs.ts';
import { claimDaemon } from './daemon-owner.ts';
import { prepareSessionsDirectory } from './session-process.ts';
import { inWorktree } from './worktree-queue.ts';
import { turnStarts } from './turn-starts.ts';
import { eventDelivery } from './event-delivery.ts';
import { pruneFileCheckpoints } from './file-index-cache.ts';
import { createFileSearch } from './file-search.ts';
import { git, originOf } from './git.ts';
import { repoIcon, withIcons } from './icon.ts';
import {
	entryIn,
	folderIn,
	openFolder,
	openInBrowser,
	openPage,
	revealFile,
	sortPaths,
	composerPaths
} from './folders.ts';
import { pictureFile, readPicture } from './picture.ts';
import { existsSync, readFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import {
	NO_WORKTREE,
	AGENTS,
	JOB_TERMINAL,
	TEARDOWN_TIMEOUT_MS,
	PERMISSION_MODES,
	PROTOCOL_VERSION,
	type Agent,
	type AgentExecutables,
	type DaemonMessage,
	type DaemonRequest,
	type ForgeMessage,
	type Harness,
	type TerminalSize,
	type WorktreeRef
} from '@geordi/protocol';
import { createNonce, prove, verify } from '@geordi/protocol/auth';
import { agentExecutableProblem, agentProgram } from './agents/program.ts';
import { adapterFor } from './agents/adapter.ts';
import { createApprovals } from './approvals.ts';
import { createCodexLogin } from './codex-login.ts';
import { keepAwake } from './awake.ts';
import { canSandbox } from './sandbox.ts';
import {
	baseEnv,
	changes,
	downloadChunk,
	extraCheckouts,
	readSource,
	readWorktreePicture,
	status,
	uncommittedFiles,
	versions
} from './changes.ts';
import { presetsAt, resolve, settingsOf, wantedPorts } from './config.ts';
import {
	checkTaskPorts,
	createPorts,
	ownPortEnv,
	portEnv,
	portRange,
	portTaken,
	waitForPort
} from './ports.ts';
import {
	closeTerminal,
	closeTerminals,
	openTerminal,
	resizeTerminal,
	endedTerminals,
	skippedSetups,
	hasTerminalActivity,
	runningTerminals,
	scrollbackOf,
	writeTerminal
} from './terminals.ts';
import { editReleaseNote, releasePlan } from './releases.ts';
import { readScratchpad, writeScratchpad } from './scratchpad.ts';
import { archiveWorktree, emptyTrash, hasCheckout } from './remove.ts';
import { setupNote } from './scripts.ts';
import {
	endLegacyTurns,
	resumeSessions,
	startSession,
	type Said,
	type Session
} from './session.ts';
import type { Meta } from './host.ts';
import { worktreeSessions } from './worktree-sessions.ts';
import { update } from './update.ts';
import { knownPull, rememberPull, reviewMerge, upstreamBranch } from './upstream.ts';
import { createWatches } from './watch.ts';
import { reportStalls } from './stalls.ts';
import {
	startOf,
	branchesOf,
	branchOf,
	continueOn,
	ensureWorktree,
	fetchUpstream,
	hasWorktree,
	locateWorktree,
	verifyLinks,
	worktreePath,
	type Worktree
} from './worktree.ts';

const forgeUrl = new URL(process.env.GEORDI_FORGE_URL || 'ws://127.0.0.1:7700');
/** Where agents on this machine reach the forge's agent API (ADR-004). */
const apiUrl = new URL('/mcp', process.env.GEORDI_FORGE_HTTP_URL || 'http://127.0.0.1:3000').href;
const worktreesDir = process.env.GEORDI_WORKTREES_DIR || join(homedir(), '.geordi', 'worktrees');
/** Where agents' sessions keep what they are told and what they do, so that they outlive this process (ADR-007). */
const sessionsDir = process.env.GEORDI_SESSIONS_DIR || join(homedir(), '.geordi', 'sessions');
const tokenFile =
	process.env.GEORDI_DAEMON_TOKEN_FILE || join(homedir(), '.geordi', 'daemon-token');
prepareSessionsDirectory(sessionsDir);
const owner = claimDaemon(sessionsDir);
const daemonId = owner.id;
process.once('exit', owner.close);
/** The offers of the executable last seen for each agent. Reuse them on reconnect. */
const offers = new Map<Agent, { program: string; harness: Promise<Harness> }>();

async function availableHarnesses(executables: AgentExecutables) {
	const harnesses = await Promise.all(
		AGENTS.map((agent) => {
			const program = agentProgram(agent, process.env, executables[agent]);
			if (!program) {
				offers.delete(agent);
				return null;
			}
			const previous = offers.get(agent);
			if (previous?.program === program) return previous.harness;
			const harness = adapterFor(agent).then(async (adapter) => ({
				agent,
				...(await adapter.offers(program)),
				// Sandboxed only where agents can be (FDR-017).
				permissionModes: PERMISSION_MODES.filter((mode) => mode !== 'sandboxed' || canSandbox())
			}));
			offers.set(agent, { program, harness });
			return harness;
		})
	);
	return harnesses.filter((offer) => offer !== null);
}

let executables: AgentExecutables = {};
let harnesses = await availableHarnesses(executables);

async function useExecutables(next: AgentExecutables) {
	executables = next;
	const updated = await availableHarnesses(next);
	if (executables !== next) return; // a newer save or reconnect is already being applied
	harnesses = updated;
	sendLive({ type: 'agent.harnesses', harnesses });
}

// Unencrypted connections are only acceptable on this machine. Both carry secrets: the
// daemon's token, and the agents' API tokens.
const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]']);
for (const [url, secure] of [
	[forgeUrl, 'wss:'],
	[new URL(apiUrl), 'https:']
] as const)
	if (url.protocol !== secure && !LOOPBACK.has(url.hostname)) {
		console.error(`Refusing unencrypted connection to ${url.host}; use ${secure}//`);
		process.exit(1);
	}

/** The forge's shared secret. Read on every connect: the forge creates it on first start. */
function readToken(): string | null {
	if (process.env.GEORDI_DAEMON_TOKEN) return process.env.GEORDI_DAEMON_TOKEN;
	try {
		return readFileSync(tokenFile, 'utf8').trim();
	} catch {
		return null;
	}
}

/** The run commands people have agreed to run (FDR-006), kept where no agent's sandbox can write. */
const approvals = createApprovals(
	process.env.GEORDI_RUN_APPROVALS_FILE || join(homedir(), '.geordi', 'run-approvals.json')
);

/** The ports of workspaces (FDR-006): theirs for as long as they live, so they are written down. */
const ports = createPorts(
	process.env.GEORDI_PORTS_FILE || join(homedir(), '.geordi', 'ports.json'),
	{ range: portRange(process.env.GEORDI_PORT_RANGE) }
);

/**
 * What the repository's configuration says for a workspace, with its ports. Asking is what
 * gives a workspace its ports, and each task's port its own among them, the first time around.
 */
async function configFor(
	worktree: Worktree,
	{ repoPath, worktreeId, base }: WorktreeRef,
	/** For something about to run there: with the base its work is measured against, too. */
	{ running = false }: { running?: boolean } = {}
) {
	const found = await settingsOf(worktree, repoPath);
	const assigned = await ports.ensure(worktreeId, wantedPorts(found.settings));
	const config = resolve(found, assigned, (command) => approvals.has(repoPath, command));
	if (config.sections?.length) config.sections = await withIcons(worktree, config.sections);
	const env = portEnv(config.tasks, config.ports);
	if (running) Object.assign(env, await baseEnv(worktree, { repoPath, base }));
	return { config, env };
}

/** What a job's terminal runs when its command is not one that was seen and agreed to. */
const RUN_CHANGED = `echo 'This is not the command you agreed to run: the repository'"'"'s Geordi configuration has changed. Start it again to see and run what it says now.'; exit 1`;

/** What a job's terminal runs when another program has its port: says so (in `GEORDI_PORT_TAKEN`). */
const PORT_TAKEN = `echo "$GEORDI_PORT_TAKEN"; exit 1`;

/** What the terminal of a script that did not run says instead. Words of ours, never the file's. */
const SETUP_NOT_RUN = {
	unagreed: `echo 'The setup script in the repository'"'"'s Geordi configuration did not run: nobody has agreed to it yet. Choose Review in Work in Team Chat, or at the top of a regular workspace.'; exit 1`,
	agents: `echo 'The setup script in the repository'"'"'s Geordi configuration did not run by itself: this directory may hold what an agent wrote (it starts from a branch other than the main one, or was brought back from this workspace'"'"'s). In Team Chat, choose Set up in Work. In a regular workspace, press Enter here, then any key.'; exit 1`
};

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

/**
 * The setup scripts of worktrees made just now (FDR-006), by worktree: a turn there waits
 * for it, and its agent is told how it went (what this resolves to; `null` for nothing).
 */
const setups = new Map<string, Promise<string | null>>();

/**
 * Runs the repository's setup script in a worktree that was just made (or brought back).
 *
 * By itself, unseen, it runs only what is the person's: a command they agreed to, in a
 * directory fresh from where their work starts. What it runs is the directory's as much as
 * the command's (`pnpm install` runs the package's scripts), so in one that starts from
 * another branch (`base`: as like as not an agent's), or comes back from the workspace's own,
 * it would run what an agent wrote, outside its sandbox, with nobody asking for it. There it
 * is the agent's to do, in its sandbox, or the person's, once they have reviewed it.
 */
function setUp(worktree: Worktree & { created: boolean }, ref: WorktreeRef) {
	const terminalId = `${ref.worktreeId}:${JOB_TERMINAL}setup`;
	const done: Promise<string | null> = inWorktree(worktree.path, async () => {
		if (setups.get(ref.worktreeId) !== done) return { note: null };
		const { config, env } = await configFor(worktree, ref, { running: true });
		const { setup } = config;
		if (!setup) return { note: null };
		// one that may not run by itself doesn't; its terminal says why, and where to run it
		const reason = !setup.approved ? 'unagreed' : !worktree.created || ref.base ? 'agents' : null;
		if (reason) {
			void runScript(worktree, terminalId, SETUP_NOT_RUN[reason], env, {
				setup: setup.command,
				skippedSetup: true
			});
			return { note: setupNote(setup, reason) };
		}
		const ran = runScript(worktree, terminalId, setup.command, env, {
			setup: setup.command
		});
		return { note: ran.then((result) => setupNote(setup, result)) };
	})
		.then(({ note }) => note)
		.catch((error) => {
			console.warn(`setup in ${worktree.path}: ${errorMessage(error)}`);
			return null;
		});
	setups.set(ref.worktreeId, done);
}

/**
 * Runs the repository's teardown script in a worktree about to be removed, if a person has
 * agreed to it. However it ends, the worktree goes: a broken script must not keep it.
 */
async function tearDown(worktree: Worktree, ref: WorktreeRef) {
	try {
		verifyLinks(worktree); // it runs as the person, in a directory the agent could have rewired
		const { config, env } = await configFor(worktree, ref, { running: true });
		const { teardown } = config;
		if (!teardown?.approved) return;
		const terminalId = `${ref.worktreeId}:${JOB_TERMINAL}teardown`;
		const { status } = await runScript(worktree, terminalId, teardown.command, env, {
			timeoutMs: TEARDOWN_TIMEOUT_MS
		});
		closeTerminal(terminalId);
		if (status !== 0) console.warn(`teardown in ${worktree.path} ended with status ${status}`);
	} catch (error) {
		console.warn(`teardown in ${worktree.path}: ${errorMessage(error)}`);
	}
}

const fileCache = join(sessionsDir, '.file-index-cache');
// The session lock excludes other daemons. Discard interrupted writes from the last run.
await rm(join(fileCache, 'pending'), { recursive: true, force: true }).catch(() => {});
await pruneFileCheckpoints(fileCache).catch(() => {});
const fileSearch = createFileSearch(fileCache);
reportStalls();
/** File watchers for the workspaces in use; see the `watch` message. */
const watches = createWatches(
	(ref) => locateWorktree(worktreesDir, ref),
	(worktreeId) => sendLive({ type: 'worktree.changed', worktreeId }),
	(worktreeId, changes) => fileSearch.invalidate(worktreeId, changes)
);

function comparisonOrigin(worktree: Worktree, ref: WorktreeRef) {
	return {
		...ref,
		pullBase: knownPull(ref.worktreeId, branchOf(worktree))?.base ?? undefined
	};
}

// --- Connection to the forge --------------------------------------------------------------

/** The current connection, set only once the forge has proven it knows the token. */
let socket: WebSocket | null = null;
/** Messages produced while disconnected; sent once the next connection is authenticated. */
const outbox: DaemonMessage[] = [];

function send(message: DaemonMessage) {
	if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
	else outbox.push(message);
}

const { emitFor, acknowledge } = eventDelivery(send, sendLive);

/**
 * Whether the forge is there to be told things. Sessions are only followed while it is: what
 * they write waits in their files, which survive us, rather than in the outbox, which doesn't.
 */
const connected = () => socket?.readyState === WebSocket.OPEN;

endLegacyTurns(join(sessionsDir, '..', 'turns'));
/** The agents' sessions (ADR-010), by workspace: ones we started, and ones we found running. */
const retired = new WeakSet<Session>();
const sessions = resumeSessions(sessionsDir, emitFor, connected);
for (const [workspaceId, session] of sessions) attend(workspaceId, session);

/** Starts a workspace's session with what is to be said to it, the first thing first. */
function begin(workspaceId: string, meta: Meta, [first, ...rest]: Said[]) {
	const dir = join(sessionsDir, workspaceId);
	const options = { ...meta.options, dir, executable: executables[meta.agent] || undefined };
	const session = startSession({ ...meta, options }, first, emitFor(workspaceId), dir, connected);
	rest.forEach(session.say);
	sessions.set(workspaceId, session);
	attend(workspaceId, session);
}

/**
 * Forgets a session once it is over. What was said to it too late (its CLI had just been
 * ended, for having nothing to do) is said to a new one, which carries on where it left off.
 */
function attend(workspaceId: string, session: Session) {
	void session.done.then((unheard) => {
		if (sessions.get(workspaceId) === session && session.live().background?.length)
			sendLive({ type: 'workspace.live', workspaceId, live: { background: [] } });
		if (unheard.length === 0 || retired.has(session)) {
			if (sessions.get(workspaceId) === session) sessions.delete(workspaceId);
			return;
		}
		const { agent, options, apiToken } = session;
		void inWorktree(options.cwd, async () => {
			if (sessions.get(workspaceId) === session) sessions.delete(workspaceId);
			if (retired.has(session)) return;
			const starting = beginning.get(workspaceId);
			if (starting) {
				starting.heard.unshift(...unheard);
				return;
			}
			const successor = sessions.get(workspaceId);
			if (successor && !successor.over()) {
				unheard.forEach(successor.say);
				return;
			}
			if (!existsSync(options.cwd)) throw new Error(NO_WORKTREE);
			begin(
				workspaceId,
				{ agent, apiToken, options: { ...options, resumeId: session.resumeId() } },
				unheard
			);
		}).catch((error) => {
			emitFor(workspaceId)({ kind: 'turn.failed', error: errorMessage(error) });
		});
	});
}

/**
 * Workspaces whose session is about to start (its worktree is being made, or set up), with
 * what was said to them since: all of it is the new session's to hear.
 */
const { beginning, startMessage } = turnStarts({
	worktreesDir,
	sessions,
	setups,
	apiUrl,
	configFor: (worktree, message) => configFor(worktree, message, { running: true }),
	begin,
	emitFor,
	prepared(worktree, message) {
		watches.restart(message.worktreeId);
		sendLive({ type: 'worktree.changed', worktreeId: message.worktreeId });
		setUp(worktree, message);
	}
});
const { sessionsIn, workingIn } = worktreeSessions(sessions, beginning);

/**
 * Agents at work keep the computer awake, if the person wants that. One that waits for an answer
 * doesn't, nor does what an idle one left running: a dev server would do so for ever.
 */
const awake = keepAwake(
	() =>
		beginning.size > 0 ||
		[...sessions.values()].some((session) => session.working() && !session.asking())
);

/**
 * The workspaces whose agent the forge takes to be at work, and must not give up: those at
 * work as far as it was told, those about to start, and those with events waiting in the
 * outbox. Leaving the latter out would have the forge give them up as lost, a moment before
 * their ending arrives.
 */
const unreported = () => [
	...new Set([
		...[...sessions].flatMap(([id, session]) => (session.working() ? [id] : [])),
		...beginning.keys(),
		...outbox.flatMap((m) => (m.type === 'workspace.event' ? [m.workspaceId] : []))
	])
];

/**
 * For messages that only matter to a forge that is listening right now: terminal output
 * (kept in the terminal's scrollback), exits (reported with the next `hello`) and file
 * changes (the forge asks afresh when it is back).
 */
function sendLive(message: DaemonMessage) {
	if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
}

/** Signing in to Codex anew, when a person asks to (FDR-030). */
const codexLogin = createCodexLogin(
	(login) => sendLive({ type: 'codex.login', login }),
	openInBrowser
);

function connect(delay = 500) {
	// never long: until we are connected, nobody can start an agent
	const retry = () => setTimeout(() => connect(Math.min(delay * 2, 2000)), delay);

	const token = readToken();
	if (!token) {
		console.log(`waiting for the forge's token in ${tokenFile}`);
		return retry();
	}

	const removals = new Map<string, AbortController>();
	const ws = new WebSocket(forgeUrl);
	const nonce = createNonce();

	ws.onmessage = (event) => {
		let message: ForgeMessage;
		try {
			message = JSON.parse(String(event.data));
		} catch {
			return ws.close(4000, 'Invalid JSON');
		}

		if (socket === ws)
			return handle(message, removals).catch((error) =>
				console.error('could not handle', message.type, error)
			);

		// Handshake (see @geordi/protocol/auth): answer the challenge, then verify the forge.
		if (message.type === 'challenge') {
			const hello: DaemonMessage = {
				type: 'hello',
				protocol: PROTOCOL_VERSION,
				daemonId,
				nonce,
				proof: prove(token, 'daemon', message.nonce),
				running: unreported(),
				sessions: [...sessions.keys()],
				terminals: runningTerminals(),
				ended: endedTerminals(),
				skippedSetups: skippedSetups(),
				harnesses
			};
			ws.send(JSON.stringify(hello));
		} else if (message.type === 'welcome' && verify(token, 'forge', nonce, message.proof)) {
			console.log(`connected to ${forgeUrl}`);
			socket = ws;
			awake.set(message.keepAwake ?? false);
			void useExecutables(message.executables ?? {}).catch((error) =>
				console.error('could not read agent offers', error)
			);
			sendLive({ type: 'codex.login', login: codexLogin.current() });
			for (const [workspaceId, session] of sessions) {
				if (session.over()) continue;
				const live = session.live();
				if (Object.keys(live).length) sendLive({ type: 'workspace.live', workspaceId, live });
			}
			delay = 500;
			for (const queued of outbox.splice(0)) ws.send(JSON.stringify(queued));
		} else {
			console.error('the forge failed to authenticate; disconnecting');
			ws.close(4001, 'Unauthorized');
		}
	};

	ws.onclose = (event) => {
		for (const removal of removals.values()) removal.abort();
		if (socket === ws) console.log('disconnected; reconnecting');
		else if (event.reason) console.log(`connection refused: ${event.reason}`);
		// Agents and terminals keep running: the forge picks them up again when it is back.
		if (socket === ws) socket = null;
		retry();
	};
}

// --- Handling forge commands ----------------------------------------------------------------

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));

function answer(request: DaemonRequest, signal?: AbortSignal) {
	switch (request.kind) {
		case 'prepareWorktree':
		case 'continueWorktree':
		case 'updateWorktree':
		case 'removeWorktree':
		case 'editReleaseNote':
		case 'writeScratchpad':
		case 'config':
			return inWorktree(worktreePath(worktreesDir, request), () => readRequest(request, signal));
		default:
			return readRequest(request);
	}
}

/** Retire idle hosts too: a background result could otherwise start another turn. */
async function stopSessions(path: string) {
	for (const turn of beginning.values()) if (turn.cwd === path) turn.stop();
	const retiring = sessionsIn(path);
	for (const session of retiring) {
		retired.add(session);
		session.kill();
	}
	// A host can wake during teardown. Its final turn event must reach the forge before
	// cleanup replies, or the forge can still see a running agent when it tries to archive.
	await Promise.all(retiring.map((session) => session.done));
}

async function readRequest(request: DaemonRequest, signal?: AbortSignal) {
	if (request.kind === 'closeAgentSession') {
		const { workspaceId } = request;
		const session = sessions.get(workspaceId);
		if (beginning.has(workspaceId) || session?.working() || session?.live().background?.length)
			return false;
		if (session) {
			session.close();
			await session.done;
		}
		return !sessions.has(workspaceId) && !beginning.has(workspaceId);
	}
	if (request.kind === 'validateAgentExecutables')
		return { problem: agentExecutableProblem(request.executables) };
	if (request.kind === 'startCodexLogin') {
		// the program its sessions run
		codexLogin.start(agentProgram('codex', process.env, executables.codex));
		return null;
	}
	if (request.kind === 'cancelCodexLogin') {
		codexLogin.cancel(request.id);
		return null;
	}
	if (request.kind === 'turnFile')
		return hasCheckout(request.repoPath) ? turnFile(request.repoPath, request.blobs) : null;
	if (request.kind === 'releaseTurnRefs') {
		if (hasCheckout(request.repoPath))
			await releaseTurnRefs(request.repoPath, request.workspaceIds);
		return null;
	}
	if (request.kind === 'terminalActivity') return hasTerminalActivity(request.workspaceId);
	if (request.kind === 'scrollback') return scrollbackOf(request.terminalId, request.tailChars);
	if (request.kind === 'composerPaths') {
		const root =
			'worktreeId' in request
				? (await locateWorktree(worktreesDir, request)).path
				: request.repoPath;
		return composerPaths(root, request.paths);
	}
	if (request.kind === 'findFiles') {
		const { repoPath, query } = request;
		if ('worktreeId' in request) {
			const worktree = await locateWorktree(worktreesDir, request);
			return fileSearch.search(request.worktreeId, { worktree }, query, () =>
				watches.hold(request, worktree)
			);
		}
		const revision = (
			await git(repoPath, ['rev-parse', '--verify', await startOf(repoPath)])
		).trim();
		return fileSearch.search(JSON.stringify([repoPath, revision]), { repoPath, revision }, query);
	}
	if (request.kind === 'origin') {
		if (!hasCheckout(request.repoPath))
			return { url: null, problem: 'The repository checkout is missing' };
		return originOf(request.repoPath);
	}
	if (request.kind === 'repoIcon') return repoIcon(request.repoPath);
	if (request.kind === 'branches') return branchesOf(request.repoPath);
	if (request.kind === 'presets') return presetsAt(request.repoPath, request.base);
	if (request.kind === 'removeWorktree') {
		const { worktreeId } = request;
		const branch = await archiveWorktree(
			worktreesDir,
			request,
			tearDown,
			stopSessions,
			signal,
			(branch) => knownPull(worktreeId, branch)
		);
		await fileSearch.discard(worktreeId, worktreePath(worktreesDir, request));
		setups.delete(worktreeId);
		ports.release(request.worktreeId); // the workspace is gone: its ports are anyone's again
		return { branch };
	}
	if (request.kind === 'approveRun') {
		for (const command of request.commands) approvals.add(request.repoPath, command);
		watches.approvalsChanged(request);
		return null;
	}
	if (request.kind === 'portReady')
		return waitForPort(
			request.port,
			Math.min(request.timeoutMs, 120_000),
			request.family === 4 ? '127.0.0.1' : request.family === 6 ? '::1' : 'localhost'
		);
	if (request.kind === 'jobPort') {
		const worktree = await locateWorktree(worktreesDir, request);
		const task = (await configFor(worktree, request)).config.tasks.find(
			(task) => task.name === request.job
		);
		if (!task) throw new Error(`There is no task "${request.job}" any more`);
		return checkTaskPorts(
			request.worktreeId,
			request.job,
			task.ports.map(({ port }) => port),
			request.confirmation
		);
	}
	if (request.kind === 'fetchUpstream') {
		const problem = await fetchUpstream(request.repoPath);
		if (problem) throw new Error(problem);
		return null;
	}
	if (request.kind === 'continueWorktree') {
		const { repoPath, worktreeId, byAgent, settled } = request;
		const worktree = await locateWorktree(worktreesDir, request);
		const previous = branchOf(worktree);
		if (settled && previous !== settled.branch)
			throw new Error('This checkout has changed branches. Check Work again.');
		const busy = () => workingIn(worktree.path, byAgent ? worktreeId : undefined);
		const requireIdle = () => {
			if (branchOf(worktree) !== previous) throw new Error('The branch changed during Continue');
			if (busy()) throw new Error('Its agent is still at work');
		};
		requireIdle();

		const problem = await fetchUpstream(repoPath);
		if (problem && settled) throw new Error(problem);
		if (problem) console.warn(`could not fetch ${repoPath}: ${problem}`);
		// what is uncommitted comes along, where the new branch has the same files underneath
		const carried = (await uncommittedFiles(worktree)).length > 0;
		const pull = settled ? settled.pull : knownPull(worktreeId, previous);
		requireIdle();
		const result = await continueOn(worktree, repoPath, requireIdle, request.base, pull).catch(
			(error) => {
				if (!carried || busy() || branchOf(worktree) !== previous) throw error;
				throw new Error(
					'Its uncommitted changes do not fit onto the latest main branch: commit or discard them first',
					{ cause: error }
				);
			}
		);
		sendLive({ type: 'worktree.changed', worktreeId });
		return result;
	}
	if (request.kind === 'prepareWorktree') {
		if (!hasCheckout(request.repoPath))
			throw new Error(`Restore the repository checkout at ${request.repoPath} to resume work.`);
		const { repoPath, worktreeId } = request;
		// a new one starts from where its upstream stands now, as with a first turn
		if (!request.requireBranch && !hasWorktree(worktreesDir, request)) {
			const problem = await fetchUpstream(repoPath);
			if (problem) console.warn(`could not fetch ${repoPath}: ${problem}`);
		}
		const worktree = await ensureWorktree(worktreesDir, request, request.requireBranch);
		if (worktree.created || worktree.restored) setUp(worktree, request);
		watches.restart(worktreeId);
		sendLive({ type: 'worktree.changed', worktreeId });
		return { path: worktree.path, branch: branchOf(worktree) ?? worktree.branch };
	}

	const worktree = await locateWorktree(worktreesDir, request);
	switch (request.kind) {
		case 'changes': {
			const origin = comparisonOrigin(worktree, request);
			const [changes, extra] = await Promise.all([
				status(worktree, origin, request.includePending),
				request.includePending
					? extraCheckouts(worktree, origin, request.worktreeHints).catch(() => ({}))
					: {}
			]);
			return { ...changes, ...extra };
		}
		case 'editReleaseNote':
		case 'release': {
			// which notes are this workspace's: the files it has added
			const plan = await releasePlan(
				worktree,
				async () =>
					new Set(
						(await changes(worktree, comparisonOrigin(worktree, request)))
							.filter((file) => file.status === 'added')
							.map((file) => file.path)
					),
				(command) => approvals.has(request.repoPath, command)
			);
			if (request.kind === 'release') return plan;
			editReleaseNote(worktree, plan, request);
			sendLive({ type: 'worktree.changed', worktreeId: request.worktreeId });
			return null;
		}
		case 'scratchpad':
			return { text: readScratchpad(worktree) };
		case 'writeScratchpad':
			writeScratchpad(worktree, request.text);
			sendLive({ type: 'worktree.changed', worktreeId: request.worktreeId });
			return null;
		case 'config':
			return (await configFor(worktree, request)).config;
		case 'diff':
			return versions(
				worktree,
				comparisonOrigin(worktree, request),
				request.path,
				request.uncommitted
			);
		case 'download':
			return downloadChunk(worktree, request.path, request.offset);
		case 'source':
			return readSource(worktree, request.path);
		case 'paths':
			return sortPaths(worktree, request.paths);
		case 'openFolder': {
			const folder = folderIn(worktree, request.path);
			if (!folder) throw new Error('There is no such folder in the worktree');
			openFolder(folder);
			return null;
		}
		case 'openPage': {
			const entry = entryIn(worktree, request.path);
			if (entry?.kind !== 'file') throw new Error('There is no such file in the worktree');
			await openPage(entry.at, request.fragment);
			return null;
		}
		case 'reveal': {
			const entry = entryIn(worktree, request.path);
			if (entry) {
				revealFile(entry.at);
				return null;
			}
			// Outside the worktree only media that the agent can show inline.
			if (!readPicture(worktree.path, request.path))
				throw new Error('There is no such picture or sound');
			revealFile(pictureFile(worktree.path, request.path));
			return null;
		}
		case 'picture':
			return request.worktreeOnly
				? readWorktreePicture(worktree, request.path)
				: readPicture(worktree.path, request.path);
		case 'upstreamBranch':
			return upstreamBranch(worktree, request.repoPath);
		case 'reviewMerge':
			return reviewMerge(worktree, request, (cmd) => approvals.has(request.repoPath, cmd));
		case 'updateWorktree':
			return update(worktree, request, { working: () => workingIn(worktree.path) });
	}
}

// Terminal preparation can still be queued or checking ports when a close arrives.
const openingTerminals = new Map<string, TerminalSize>();

async function handle(message: ForgeMessage, removals: Map<string, AbortController>) {
	switch (message.type) {
		case 'workspace.ack': {
			acknowledge(message.workspaceId, message.cursor, sessions.get(message.workspaceId)?.read);
			return;
		}
		case 'agent.message':
			return startMessage(message);
		case 'agent.executables':
			return useExecutables(message.executables);
		case 'keepAwake':
			return awake.set(message.on);

		case 'cancelRemoval':
			removals.get(message.id)?.abort();
			return;

		case 'request': {
			const removal = message.request.kind === 'removeWorktree' ? new AbortController() : undefined;
			if (removal) removals.set(message.id, removal);
			try {
				send({
					type: 'response',
					id: message.id,
					result: await answer(message.request, removal?.signal)
				});
			} catch (error) {
				send({ type: 'response', id: message.id, error: errorMessage(error) });
			} finally {
				removals.delete(message.id);
			}
			break;
		}

		case 'watch':
			watches.set(message.worktrees, message.scope);
			break;

		case 'worktree.pull':
			if (rememberPull(message.worktreeId, message.branch, message.pull))
				watches.targetChanged(message.worktreeId);
			break;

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
					// A job runs only as the person asking saw it, and has agreed to run it (FDR-006):
					// the file is the agent's to change, also in the moment between their looking at
					// the command and their asking for it. Otherwise the terminal says so, in words
					// of ours, and nothing of the file's runs.
					const asked = message.run;
					// the setup script can be run again by hand: as a task without ports
					const job =
						asked?.job === 'setup'
							? config.setup && { ...config.setup, ports: [] }
							: config.tasks.find((task) => task.name === asked?.job);
					const agreed = !!job?.command && job.command === asked?.command && job.approved;
					// A task's ports stay its own (FDR-006): when another program has one, the task
					// doesn't start (it would not be the one answering there), and says why.
					let taken: string | null = null;
					if (
						agreed &&
						(!runningTerminals().includes(terminalId) || terminalId in endedTerminals())
					)
						for (const { port } of job.ports) if ((taken = await portTaken(port))) break;
					if (openingTerminals.get(terminalId) !== opening) return;
					guard();
					openTerminal(
						terminalId,
						worktree.path,
						{
							...message,
							...opening,
							closeOnSuccess: asked?.job === 'setup',
							command: asked && (taken ? PORT_TAKEN : agreed ? job!.command! : RUN_CHANGED),
							// every terminal knows the workspace's ports; a task also which are its own
							env: {
								...env,
								...(agreed && ownPortEnv(job)),
								...(taken && { GEORDI_PORT_TAKEN: taken })
							},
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
					output(`${errorMessage(error)}\r\n`);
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

		case 'agent.stopTask':
			sessions.get(message.workspaceId)?.stopTask(message.stopId);
			break;
		case 'agent.stop':
			(beginning.get(message.workspaceId) ?? sessions.get(message.workspaceId))?.stop();
			break;

		case 'agent.answer':
			sessions.get(message.workspaceId)?.answer(message.questionId, message.answers);
			break;

		default:
			break; // handshake messages are handled in connect()
	}
}

// Ctrl+C is someone stopping Geordi: the agents stop with it. Any other way of going away
// (a restart, a crash, being replaced) leaves them working for the next daemon to pick up.
process.on('SIGINT', () => {
	for (const session of sessions.values()) session.kill();
	closeTerminals();
	process.exit(0);
});

emptyTrash(worktreesDir);
console.log(`geordi daemon ${daemonId}, worktrees in ${worktreesDir}`);
connect();
