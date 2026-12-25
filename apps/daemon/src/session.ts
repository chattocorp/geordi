import {
	gentleSignals,
	prepareSessionsDirectory,
	privateDirectory,
	signalTree,
	startedAt,
	startTimes
} from './session-process.ts';
import { linesFrom } from './journal.ts';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import {
	appendFileSync,
	chmodSync,
	closeSync,
	existsSync,
	mkdirSync,
	openSync,
	readdirSync,
	readFileSync,
	renameSync,
	rmSync,
	statSync,
	writeFileSync
} from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
	AGENT_NAMES,
	codexLoginNeeded,
	stoppedUnexpectedly,
	type AgentLive
} from '@geordi/protocol';
import type { Command, Exit, HostEvent, Meta, Said } from './host.ts';
import { isLive, liveOf } from './live.ts';

/**
 * An agent's session (ADR-010): its CLI, running for as long as it has something to do, with
 * a host process of its own that talks to it (`host.ts`). Both run detached from the daemon
 * (ADR-007), which tells the host things by appending to a file and follows what happens in
 * another. A daemon that restarts finds the sessions still running and carries on where it
 * left off, so restarting it (or it crashing) costs no work.
 *
 * On top of what the host keeps there, a session's directory holds:
 * - `host.json`: the host's process, to signal (and when it started, to know it again)
 * - `offset`: how much of `out.jsonl` has been passed on
 * - `expecting`: present while a message was sent that no turn has been reported for yet
 * - `abandoned`: how much of `in.jsonl` was given up with a host that would not read it
 * - `stopping`: present while the turn under way was asked to stop
 */

export type { Said } from './host.ts';

type Deliver = (event: HostEvent, cursor?: string) => unknown;

export type Session = Meta & {
	/** Says something to the agent: it starts a turn, or steers the one under way. */
	say(said: Said): void;
	/** Follow newly acknowledged output immediately. */
	read(): void;
	/** Stops the turn under way. The session goes on. */
	stop(): void;
	stopTask(stopId: string): void;
	answer(id: string, answers: string[]): void;
	/** Ends the session's CLI, to be started anew with the next thing said. */
	close(): void;
	/** Ends the session's processes, as someone stopping Geordi does. A turn under way fails as "Stopped". */
	kill(): void;
	/** Stops following the session without ending it, as a daemon going away does. */
	detach(): void;
	/**
	 * Whether the agent is at work, as far as has been passed on: a turn is open, or something
	 * said to it is not settled. That takes the end of a turn after its receipt: the end of the
	 * turn it was too late for is none.
	 */
	working(): boolean;
	/**
	 * The same by all that its host has written, passed on or not. The forge answers the end of
	 * a turn with the next message before its acknowledgment, or resends that message as it
	 * reconnects: then `working` still tells of the turn that is over.
	 */
	busy(): boolean;
	/**
	 * Whether its host has ended or was given up, though the forge may not have heard the last
	 * of it: whatever is said now is for a new session.
	 */
	ending(): boolean;
	/** Whether it was told this message already: the forge resends what it has no receipt for. */
	heard(deliveryId: string): boolean;
	/** Whether its turn waits for the person to answer a question. */
	asking(): boolean;
	/** What the agent has said of its session that is live data, as last heard. */
	live(): AgentLive;
	/** Whether the session is over: there is nobody to say anything to any more. */
	over(): boolean;
	/**
	 * Whether its CLI runs on a login that was refused (FDR-030). It read that when it
	 * started: only a new one, where it left off, uses what the person signed in with since.
	 */
	outdated(): boolean;
	/** The CLI's own ID of the conversation, as last heard. */
	resumeId(): string | null;
	/** Resolves when the session is over, with what was said to it too late to reach its CLI. */
	done: Promise<Said[]>;
};

/** How often a session's files are looked at. */
const POLL_MS = 100;
/** How long processes told to end get before they are killed. */
const KILL_AFTER_MS = 10_000;
/** How long a host gets to read what it was told between turns, before it is given up. */
const receiptMs = () => Number(process.env.GEORDI_SESSION_RECEIPT_MS) || 60_000;

/** The host's program: next to this file, or (bundled, in the app) next to the daemon's. */
const HOST = fileURLToPath(
	new URL(import.meta.url.endsWith('.ts') ? './host.ts' : './host.js', import.meta.url)
);

const hostOf = (dir: string) =>
	JSON.parse(readFileSync(join(dir, 'host.json'), 'utf8')) as { pid: number; started?: string };

type Standing = {
	/** Whether a turn is under way. */
	open: boolean;
	/** Whether something was said between turns that no turn has begun for since. */
	expecting: boolean;
	/** Whether it confirmed reading a message that no turn has begun or ended for since. */
	confirmed: boolean;
	/** What it was told and has not confirmed reading, by delivery ID. */
	unread: Set<string>;
};
/** Where things stand after what the host wrote next. */
function advance(standing: Standing, event: HostEvent) {
	if (event.kind === 'message.received') {
		standing.unread.delete(event.id);
		standing.confirmed = true;
	} else if (event.kind === 'turn.started') {
		standing.open = true;
		standing.expecting = standing.confirmed = false;
	} else if (event.kind === 'turn.completed' || event.kind === 'turn.failed')
		standing.open = standing.confirmed = false;
}
const atWork = ({ open, expecting, confirmed, unread }: Standing) =>
	open || expecting || confirmed || unread.size > 0;

const alive = (pid: number) => {
	try {
		process.kill(pid, 0);
		return true;
	} catch {
		return false;
	}
};

/**
 * Follows a session: passes on what its host has written since `offset`, and guarantees
 * that a turn which began also ends (`turn.completed` or `turn.failed`), whatever becomes of
 * the host.
 *
 * Nothing is read while `ready()` says there is nobody to tell: the files are the queue,
 * and an event only counts as passed on (`offset`) once it could be sent. So a daemon that
 * goes away while the forge is away too loses nothing either.
 */
function follow(
	dir: string,
	emit: Deliver,
	ready: () => boolean,
	/** When the host's process started, as asked once for all sessions; see `startTimes`. */
	startOf: (pid: number) => string | null = startedAt
): Session {
	const file = (name: string) => join(dir, name);
	const meta = JSON.parse(readFileSync(file('meta.json'), 'utf8')) as Meta & { generation: string };
	const { pid, started } = hostOf(dir);
	// Process IDs are reused, after a reboot at the latest: the process is only ours if it
	// also started when ours did. Never signal, or wait for, somebody else's.
	const ours = !!started && startOf(pid) === started;
	const running = () => ours && alive(pid);
	const signal = (name: NodeJS.Signals) => {
		try {
			// asked again: the ID may have been someone else's since
			if (running() && startedAt(pid) === started) signalTree(pid, name); // the whole group: the host, the CLI and what it started
		} catch {
			// already gone
		}
	};

	let finished = false;
	let offset = existsSync(file('offset')) ? Number(readFileSync(file('offset'), 'utf8')) : 0;
	/** Everything it was told, by delivery ID. */
	const received = new Set(
		[...linesFrom(file('in.jsonl'), 0)].flatMap(({ line }) => {
			const command = JSON.parse(line) as Command;
			return command.type === 'message' && command.deliveryId ? [command.deliveryId] : [];
		})
	);
	/** Where things stand, as far as has been passed on. */
	const now: Standing = {
		open: false,
		expecting: existsSync(file('expecting')),
		confirmed: false,
		unread: new Set(received)
	};
	/** The questions its turn waits for the person to answer. */
	const questions = new Set<string>();
	const live: AgentLive = {};
	let resumeId = meta.options.resumeId;
	let outdated = false;

	/** Keeps up with what an event means for where the session stands. */
	function note(event: HostEvent, replay = false) {
		if (isLive(event)) Object.assign(live, liveOf(event));
		if (event.kind === 'resume') resumeId = event.id;
		if (event.kind === 'question' && event.blocking !== false) questions.add(event.id);
		if (event.kind === 'answer.received' || event.kind === 'question.closed')
			questions.delete(event.id);
		advance(now, event);
		if (event.kind === 'turn.started') {
			// what it suggested was for the turn that ended
			if (live.suggestion) live.suggestion = null;
			if (!replay) rmSync(file('expecting'), { force: true });
		}
		if (event.kind === 'turn.completed' || event.kind === 'turn.failed') {
			outdated = event.kind === 'turn.failed' && !!codexLoginNeeded(meta.agent, event.error);
			questions.clear();
			if (!replay) rmSync(file('stopping'), { force: true });
		}
	}
	const parsed = (line: string) => JSON.parse(line) as HostEvent;
	// where things stood when we were last here
	for (const { line, end } of linesFrom(file('out.jsonl'), 0)) {
		if (end > offset) break;
		note(parsed(line), true);
	}

	const working = () => atWork(now);
	/** `working`, with what the host has written since taken into account. */
	function busy() {
		const ahead = { ...now, unread: new Set(now.unread) };
		for (const { line } of linesFrom(file('out.jsonl'), offset)) advance(ahead, parsed(line));
		return atWork(ahead);
	}

	/** Whether the turn under way was asked to stop, or the session ended on purpose. */
	const askedToStop = () => existsSync(file('stopped')) || existsSync(file('stopping'));
	/**
	 * The event as it is to be told. A host on its way out no longer reads that it is to stop:
	 * however a turn fails that was asked to, it was stopped. The mark goes with the turn (`note`).
	 */
	const told = (event: HostEvent): HostEvent =>
		event.kind === 'turn.failed' && askedToStop()
			? { ...event, error: 'Stopped', detail: undefined, interrupted: undefined }
			: event;

	/** Passes on every event written since last time, and remembers how far we got. */
	function read() {
		for (const { line, end } of linesFrom(file('out.jsonl'), offset)) {
			const event = told(parsed(line));
			if (emit(event, meta.generation + '/' + end) === false) return false;
			note(event);
			// After the event, so a restart in between repeats one rather than losing it.
			// Renamed into place: a half-written offset would replay the whole session.
			offset = end;
			writeFileSync(file('offset.tmp'), String(offset));
			renameSync(file('offset.tmp'), file('offset'));
		}
		return true;
	}

	function tell(command: Command) {
		if (finished) return false; // nobody left to tell
		if (command.type === 'message' && command.deliveryId && received.has(command.deliveryId))
			return false;
		appendFileSync(file('in.jsonl'), JSON.stringify(command) + '\n', { mode: 0o600 });
		if (command.type === 'message' && command.deliveryId) {
			received.add(command.deliveryId);
			now.unread.add(command.deliveryId);
		}
		return true;
	}

	/**
	 * Notes the end of a host that went without doing so (killed, or the computer lost power),
	 * once, so that what is said from then on is not lost. The host acknowledges each message
	 * it reads. The first counts as read whatever it did: a host that dies as it starts must
	 * not be started again and again for the same message.
	 */
	function noteVanished() {
		const receipts = new Set(
			[...linesFrom(file('out.jsonl'), 0)].flatMap(({ line }) => {
				const event = parsed(line);
				return event.kind === 'message.received' ? [event.id] : [];
			})
		);
		const lines = [...linesFrom(file('in.jsonl'), 0)];
		const last = lines.findLast(({ line }) => {
			const command = JSON.parse(line) as Command;
			return command.type === 'message' && receipts.has(command.deliveryId ?? '');
		});
		const exit: Exit = { code: null, consumed: (last ?? lines[0])?.end ?? 0, vanished: true };
		writeFileSync(file('exit.tmp'), JSON.stringify(exit));
		renameSync(file('exit.tmp'), file('exit'));
	}

	/**
	 * What was said too late to reach the CLI: the next session's to hear. Stop also stops
	 * what was said before it and not read yet.
	 */
	function unheard({ consumed }: Exit): Said[] {
		const commands = [...linesFrom(file('in.jsonl'), Math.max(consumed, abandoned))].map(
			({ line }) => JSON.parse(line) as Command
		);
		const stop = commands.findLastIndex(({ type }) => type === 'interrupt');
		return commands
			.slice(stop + 1)
			.flatMap(({ type, ...said }) => (type === 'message' ? [said as Said] : []));
	}

	const { promise: done, resolve } = Promise.withResolvers<Said[]>();
	const timer = setInterval(() => poll(true), POLL_MS);
	function finish(left: Said[] = []) {
		if (finished) return;
		finished = true;
		clearInterval(timer);
		resolve(left);
	}

	/**
	 * Gives up a host that runs but does not read what it was told between turns. It is killed,
	 * so that it can't act on that later, when the person was told that it failed. Counted in
	 * looks, not by the clock: a computer that slept is no reason. The failure is for what it was
	 * told until then, which is written down for a daemon that takes over.
	 */
	let looks = 0;
	let abandoned = existsSync(file('abandoned'))
		? Number(readFileSync(file('abandoned'), 'utf8'))
		: 0;
	function overdue() {
		looks = now.unread.size > 0 && !now.open ? looks + 1 : 0;
		if (abandoned ? looks % 10 : looks * POLL_MS < receiptMs()) return;
		if (!abandoned) {
			const { size } = statSync(file('in.jsonl'));
			writeFileSync(file('abandoned.tmp'), String(size));
			renameSync(file('abandoned.tmp'), file('abandoned'));
			abandoned = size;
			looks = 0;
		}
		signal('SIGKILL'); // again each second, for as long as it is there: it can fail
	}

	function poll(look = false) {
		if (finished || !ready()) return;
		try {
			if (!read()) return;
			if (!existsSync(file('exit')) && running()) return look ? overdue() : undefined;
			if (!read()) return; // whatever it wrote last
			if (!existsSync(file('exit'))) noteVanished();
			const exit = JSON.parse(readFileSync(file('exit'), 'utf8')) as Exit;
			const left = unheard(exit);
			// A host ends every turn it began. One that went without a word did not. Nor is there
			// a turn to come for what it was told, unless the next session hears it.
			if (now.open || abandoned || (working() && left.length === 0)) {
				const said = ['err.log', 'host.log']
					.filter((name) => existsSync(file(name)))
					.map((name) => readFileSync(file(name), 'utf8').trim())
					.join(' ')
					.trim()
					.slice(-2000);
				const failure = told({
					kind: 'turn.failed',
					error: stoppedUnexpectedly(meta.agent),
					...(said && { detail: said }),
					// one that never began a turn failed to start
					...(now.open && exit.vanished && { interrupted: true })
				});
				// With the host gone, wait for the same durable receipt.
				if (emit(failure, meta.generation + '/exit') === false) return;
			}
			finish(left);
			rmSync(dir, { recursive: true, force: true });
		} catch (error) {
			// a full disk, say: try again rather than take the daemon down
			console.error(`[session] could not follow ${dir}:`, error);
		}
	}

	return {
		...meta,
		read: () => poll(),
		say(said) {
			const steers = busy();
			if (!tell({ type: 'message', ...said }) || steers) return;
			now.expecting = true;
			writeFileSync(file('expecting'), '');
		},
		stopTask: (stopId) => tell({ type: 'stopTask', stopId }),
		stop() {
			if (tell({ type: 'interrupt' }) && working()) writeFileSync(file('stopping'), '');
		},
		close: () => tell({ type: 'close' }),
		answer: (id, answers) => tell({ type: 'answer', id, answers }),
		kill() {
			if (finished) return;
			tell({ type: 'interrupt' }); // what it had not read yet goes with it, as stopping means
			writeFileSync(file('stopped'), '');
			// On Windows this is forced at once: the host notes nothing, and `poll` reports the
			// turn as stopped.
			signal('SIGTERM');
			// what won't end is ended
			if (gentleSignals) setTimeout(() => !finished && signal('SIGKILL'), KILL_AFTER_MS).unref();
		},
		detach: () => finish(),
		live: () => live,
		working,
		busy,
		ending: () => abandoned > 0 || existsSync(file('exit')) || !running(),
		heard: (deliveryId) => received.has(deliveryId),
		asking: () => questions.size > 0,
		over: () => finished,
		outdated: () => outdated,
		resumeId: () => resumeId,
		done
	};
}

/**
 * Starts an agent's session in `dir`, with the first thing said to it: processes of their
 * own that outlive this daemon, which it follows.
 */
export function startSession(
	meta: Meta,
	first: Said,
	emit: Deliver,
	dir: string,
	/** Whether there is somebody to report to right now; see `follow`. */
	ready: () => boolean = () => true,
	wrapperEntry?: string
): Session {
	rmSync(dir, { recursive: true, force: true });
	// Private to this user: it holds everything the agent read and said, and its API token.
	mkdirSync(dir, { recursive: true, mode: 0o700 });
	chmodSync(dir, 0o700);
	const file = (name: string) => join(dir, name);
	writeFileSync(file('meta.json'), JSON.stringify({ ...meta, generation: randomUUID() }), {
		mode: 0o600
	});
	writeFileSync(file('in.jsonl'), JSON.stringify({ type: 'message', ...first }) + '\n', {
		mode: 0o600
	});
	writeFileSync(file('expecting'), '');
	writeFileSync(file('out.jsonl'), '', { mode: 0o600 });

	const log = openSync(file('host.log'), 'a', 0o600);
	let child;
	try {
		child = spawn(process.execPath, [HOST, dir, ...(wrapperEntry ? [wrapperEntry] : [])], {
			detached: true, // its own process group, which no signal meant for us reaches
			stdio: ['ignore', log, log],
			// inside the app we are Electron, which has to be told to be Node
			env: { ...process.env, ...(process.versions.electron && { ELECTRON_RUN_AS_NODE: '1' }) }
		});
	} finally {
		closeSync(log);
	}
	child.on('error', () => {}); // reported right below, or by whoever follows the session
	const { pid } = child;
	if (pid === undefined) {
		rmSync(dir, { recursive: true, force: true });
		throw new Error(`${AGENT_NAMES[meta.agent]} could not be started`);
	}
	child.unref();
	const started = startedAt(pid);
	writeFileSync(file('host.json'), JSON.stringify({ pid, started: started ?? undefined }));
	return follow(dir, emit, ready, () => started);
}

/**
 * Picks up the sessions a previous daemon left running (or that ended while no daemon was
 * there to see it). `sessionsDir` holds one directory per workspace.
 */
export function resumeSessions(
	sessionsDir: string,
	emitFor: (workspaceId: string) => Deliver,
	ready: () => boolean = () => true
): Map<string, Session> {
	const sessions = new Map<string, Session>();
	if (!existsSync(sessionsDir)) return sessions;
	// Session directories name processes to signal and hold output we pass on as the agent's:
	// only trust a directory that nobody else could have written to.
	prepareSessionsDirectory(sessionsDir);

	// only directories are sessions: the daemon keeps files of its own here (`.daemon.sqlite`)
	const dirs = readdirSync(sessionsDir, { withFileTypes: true })
		.filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
		.map((entry) => entry.name);
	const pids = dirs.flatMap((workspaceId) => {
		try {
			return [hostOf(join(sessionsDir, workspaceId)).pid];
		} catch {
			return [];
		}
	});
	// one question for all of them: on Windows, each costs a PowerShell
	const times = startTimes(pids);
	for (const workspaceId of dirs) {
		const dir = join(sessionsDir, workspaceId);
		try {
			sessions.set(
				workspaceId,
				follow(dir, emitFor(workspaceId), ready, (pid) => times.get(pid) ?? null)
			);
		} catch {
			rmSync(dir, { recursive: true, force: true }); // not a session we can make sense of
		}
	}
	return sessions;
}

/**
 * Ends the turns that a daemon from before sessions (ADR-010) left running in `turnsDir`,
 * one CLI per turn: nobody follows them any more, and no agent may work on unseen.
 */
export function endLegacyTurns(turnsDir: string) {
	if (!existsSync(turnsDir)) return;
	// It names processes to signal: only one that nobody else could have written to is trusted.
	if (!privateDirectory(turnsDir)) return;
	for (const name of readdirSync(turnsDir)) {
		try {
			const meta = JSON.parse(readFileSync(join(turnsDir, name, 'meta.json'), 'utf8'));
			const { pid, started } = meta as { pid: number; started?: string };
			if (started && startedAt(pid) === started) signalTree(pid, 'SIGTERM');
		} catch {
			// nothing there to end
		}
	}
	rmSync(turnsDir, { recursive: true, force: true });
}
