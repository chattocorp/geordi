import { createConnection } from './connection.ts';
import { createRequests } from './requests.ts';
import { createWorktreeRequests } from './worktree-requests.ts';
import { claimDaemon } from './daemon-owner.ts';
import { prepareSessionsDirectory } from './session-process.ts';
import { attendant } from './attend.ts';
import { turnStarts } from './turn-starts.ts';
import { pruneFileCheckpoints } from './file-index-cache.ts';
import { createFileSearch } from './file-search.ts';
import { openInBrowser } from './folders.ts';
import { rm } from 'node:fs/promises';
import { daemonConfig } from './daemon-config.ts';
import { join } from 'node:path';
import type { ForgeMessage } from '@geordi/protocol';
import { createApprovals } from './approvals.ts';
import { createCodexLogin } from './codex-login.ts';
import { keepAwake } from './awake.ts';
import { createPorts, portRange } from './ports.ts';
import { closeTerminals, endedTerminals, skippedSetups, runningTerminals } from './terminals.ts';
import { emptyTrash } from './remove.ts';
import { createHarnesses } from './harnesses.ts';
import { createTaskConfig } from './task-config.ts';
import { createTerminalCommands } from './terminal-commands.ts';
import { createScripts } from './scripts.ts';
import {
	endLegacyTurns,
	resumeSessions,
	startSession,
	type Said,
	type Session
} from './session.ts';
import type { Meta } from './host.ts';
import { worktreeSessions } from './worktree-sessions.ts';
import { rememberPull } from './upstream.ts';
import { createWatches } from './watch.ts';
import { reportStalls } from './stalls.ts';
import { locateWorktree } from './worktree.ts';

const { forgeUrl, apiUrl, worktreesDir, sessionsDir, tokenFile, approvalsFile, portsFile, range } =
	daemonConfig(process.env);
prepareSessionsDirectory(sessionsDir);
const owner = claimDaemon(sessionsDir);
const daemonId = owner.id;
process.once('exit', owner.close);
const { sendLive, emitFor, connected, connect } = createConnection(forgeUrl, daemonId, tokenFile);
const agents = await createHarnesses((harnesses) =>
	sendLive({ type: 'agent.harnesses', harnesses })
);

const approvals = createApprovals(approvalsFile);
const ports = createPorts(portsFile, { range: portRange(range) });
const configFor = createTaskConfig(ports, approvals);
const terminals = createTerminalCommands(worktreesDir, configFor, sendLive);
const { setups, setUp, tearDown } = createScripts(configFor, terminals.runScript);

const fileCache = join(sessionsDir, '.file-index-cache');
// The session lock excludes other daemons. Discard interrupted writes from the last run.
await rm(join(fileCache, 'pending'), { recursive: true, force: true }).catch(() => {});
await pruneFileCheckpoints(fileCache).catch(() => {});
const fileSearch = createFileSearch(fileCache);
reportStalls();
function changed(worktreeId: string) {
	sendLive({ type: 'worktree.changed', worktreeId });
}

/** File watchers for the workspaces in use; see the `watch` message. */
const watches = createWatches(
	(ref) => locateWorktree(worktreesDir, ref),
	changed,
	(worktreeId, changes) => fileSearch.invalidate(worktreeId, changes)
);

endLegacyTurns(join(sessionsDir, '..', 'turns'));
/** The agents' sessions (ADR-010), by workspace: ones we started, and ones we found running. */
const retired = new WeakSet<Session>();
const sessions = resumeSessions(sessionsDir, emitFor, connected);
const attend = attendant({
	sessions,
	retired,
	starts: () => starts,
	begin,
	sendLive
});
for (const [workspaceId, session] of sessions) attend(workspaceId, session);

/** Starts a workspace's session with what is to be said to it, the first thing first. */
function begin(workspaceId: string, meta: Meta, [first, ...rest]: Said[]) {
	const dir = join(sessionsDir, workspaceId);
	const options = { ...meta.options, dir, executable: agents.executables[meta.agent] || undefined };
	const session = startSession({ ...meta, options }, first, emitFor(workspaceId), dir, connected);
	rest.forEach(session.say);
	sessions.set(workspaceId, session);
	attend(workspaceId, session);
}

/**
 * Workspaces whose session is about to start (its worktree is being made, or set up), with
 * what was said to them since: all of it is the new session's to hear.
 */
const starts = turnStarts({
	worktreesDir,
	sessions,
	setups,
	apiUrl,
	configFor: (worktree, message) => configFor(worktree, message, { running: true }),
	begin,
	emitFor,
	prepared(worktree, message) {
		watches.restart(message.worktreeId);
		changed(message.worktreeId);
		setUp(worktree, message);
	}
});
const { beginning, startMessage } = starts;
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

/** Signing in to Codex anew, when a person asks to (FDR-030). */
const codexLogin = createCodexLogin(
	(login) => sendLive({ type: 'codex.login', login }),
	openInBrowser
);

const answerWorktree = createWorktreeRequests(worktreesDir, {
	workingIn,
	stopSessions,
	setUp,
	tearDown,
	configFor,
	approvals,
	restart: watches.restart,
	changed,
	async removed(id, path) {
		await fileSearch.discard(id, path);
		setups.delete(id);
		ports.release(id);
	}
});
const answer = createRequests(worktreesDir, {
	answerWorktree,
	closeAgentSession,
	codexLogin,
	codexExecutable: () => agents.executables.codex,
	fileSearch,
	watches,
	approvals,
	configFor
});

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

async function closeAgentSession(workspaceId: string) {
	const session = sessions.get(workspaceId);
	if (beginning.has(workspaceId) || session?.working() || session?.live().background?.length)
		return false;
	if (session) {
		session.close();
		await session.done;
	}
	return !sessions.has(workspaceId) && !beginning.has(workspaceId);
}

async function handle(message: ForgeMessage) {
	switch (message.type) {
		case 'agent.message':
			return startMessage(message);
		case 'agent.executables':
			return agents.useExecutables(message.executables);
		case 'keepAwake':
			return awake.set(message.on);

		case 'watch':
			watches.set(message.worktrees, message.scope);
			break;

		case 'worktree.pull':
			if (rememberPull(message.worktreeId, message.branch, message.pull))
				watches.targetChanged(message.worktreeId);
			break;

		case 'terminal.open':
		case 'terminal.input':
		case 'terminal.resize':
		case 'terminal.close':
			return terminals.handle(message);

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
connect({
	sessions,
	beginning,
	answer,
	handle,
	snapshot: () => ({
		terminals: runningTerminals(),
		ended: endedTerminals(),
		skippedSetups: skippedSetups(),
		harnesses: agents.current
	}),
	welcome(message) {
		awake.set(message.keepAwake ?? false);
		void agents
			.useExecutables(message.executables ?? {})
			.catch((error) => console.error('could not read agent offers', error));
		sendLive({ type: 'codex.login', login: codexLogin.current() });
	}
});
