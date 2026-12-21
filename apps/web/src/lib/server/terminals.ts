import {
	JOB_TERMINAL,
	type DaemonResults,
	type TerminalSize,
	type WorktreeRef
} from '@geordi/protocol';
import type { Dispatch } from './workspaces.ts';

type Terminal = {
	/** Whether a daemon is running this terminal's shell. */
	running: boolean;
	/**
	 * The status the command it runs (a job, a script) ended with, once it has. The terminal
	 * goes on running until someone closes it: its output is there to be read.
	 */
	ended?: number;
	skippedSetup?: boolean;
	size: TerminalSize;
	viewers: Set<Viewer>;
	/** For a job's terminal: the job, and its command as the person who started it saw it. */
	run?: { job: string; command: string };
};

/** Gets live output; `offset` is its position in the shell's whole output. */
type Viewer = (data: string, offset: number) => void;

/** `replay` marks old output, sent to catch a new viewer up. */
type Listener = (data: string, replay: boolean) => void;

/** Which of a workspace's terminals; the name is chosen by the browser that opened it. */
export type TerminalRef = { workspaceId: string; terminal: string };
export const terminalIdOf = ({ workspaceId, terminal }: TerminalRef) =>
	`${workspaceId}:${terminal}`;

const notice = (text: string) => `\r\n\x1b[2m${text}\x1b[0m\r\n`;

/**
 * Relays the shells of workspaces between browsers and the daemon running them. Shells and
 * their scrollback live in the daemon (ADR-003); the forge keeps nothing it couldn't learn
 * again from a daemon, so it can restart without disturbing them.
 *
 * A shell only ever starts because a person asked for it: by opening a terminal, or by
 * pressing a key in one that isn't running.
 */
export function createTerminals(
	dispatch: Dispatch,
	/** Asks the daemon for a terminal's recent output. */
	scrollback: (terminalId: string) => Promise<DaemonResults['scrollback']>,
	ref: (workspaceId: string) => WorktreeRef
) {
	/** By terminal ID, which is what daemons know a terminal as. */
	const terminals = new Map<string, Terminal>();
	let reconciled = false;

	function commandStatus(at: TerminalRef): 'running' | 'stopped' | number {
		const terminal = terminals.get(terminalIdOf(at));
		if (!terminal?.running) return 'stopped';
		return terminal.ended ?? 'running';
	}

	/** Called whenever a shell starts or ends, so viewers can show the terminals there are. */
	const listeners = new Set<() => void>();
	const changed = () => listeners.forEach((listener) => listener());

	function get(id: string): Terminal {
		let terminal = terminals.get(id);
		if (!terminal) {
			terminal = { running: false, size: { cols: 80, rows: 24 }, viewers: new Set() };
			terminals.set(id, terminal);
		}
		return terminal;
	}

	/** Lets go of a terminal that neither runs nor is looked at: there is nothing left to know. */
	function forget(id: string) {
		const terminal = terminals.get(id);
		if (terminal && !terminal.running && terminal.viewers.size === 0) terminals.delete(id);
	}

	const emit = (terminal: Terminal, data: string, offset: number) => {
		for (const viewer of terminal.viewers) viewer(data, offset);
	};
	/** Something the forge has to say; it belongs after any output. */
	const tell = (terminal: Terminal, text: string) => emit(terminal, notice(text), Infinity);

	function start(at: TerminalRef, initialCommand?: string) {
		const terminalId = terminalIdOf(at);
		const terminal = get(terminalId);
		// one whose command has ended is started again: the daemon puts a new one in its place
		if (terminal.running && terminal.ended === undefined) return;
		delete terminal.ended;
		delete terminal.skippedSetup;
		terminal.running = dispatch({
			type: 'terminal.open',
			terminalId,
			...ref(at.workspaceId),
			...terminal.size,
			...(initialCommand !== undefined && { initialCommand }),
			// A job's terminal (FDR-006) runs the job's command as someone saw and asked for it.
			// Started again by a key press, it is that same command; with none on record (we
			// restarted since), there is none, and the daemon says to start the job again.
			...(at.terminal.startsWith(JOB_TERMINAL) && {
				run: terminal.run ?? { job: at.terminal.slice(JOB_TERMINAL.length), command: '' }
			})
		});
		if (terminal.running) changed();
		else tell(terminal, 'No daemon connected. Press any key to retry.');
	}

	function exit(terminal: Terminal) {
		if (!terminal.running) return;
		terminal.running = false;
		delete terminal.ended;
		tell(terminal, 'The shell exited. Press any key to start a new one.');
		changed();
	}

	return {
		/**
		 * Starts the terminal's shell, at the given size. For a job's terminal, `run` is the
		 * job and its command as whoever asked for it saw it.
		 */
		start(
			at: TerminalRef,
			{ cols, rows, initialCommand }: TerminalSize & { initialCommand?: string },
			run?: Terminal['run']
		) {
			const terminal = get(terminalIdOf(at));
			terminal.size = { cols, rows };
			if (run) terminal.run = run;
			start(at, initialCommand);
		},

		commandStatus,
		/** Whether the terminal's shell is running, and (for a job's) the job in it still is. */
		isRunning(at: TerminalRef) {
			return commandStatus(at) === 'running';
		},

		/**
		 * Connects a viewer: replays the terminal's recent output to `listener`, then keeps it
		 * updated. Never starts a shell. Returns a function that disconnects the viewer.
		 */
		attach(at: TerminalRef, listener: Listener): () => void {
			ref(at.workspaceId); // 404s for unknown workspaces
			const terminalId = terminalIdOf(at);
			const terminal = get(terminalId);

			// Output that arrives while we wait for the scrollback may or may not be part of
			// it. Hold it back, then pass on only what the scrollback doesn't have yet.
			let early: { data: string; offset: number }[] | null = [];
			const viewer: Viewer = (data, offset) => {
				if (early) early.push({ data, offset });
				else listener(data, false);
			};
			terminal.viewers.add(viewer);

			scrollback(terminalId)
				.catch(() => null)
				.then((replay) => {
					if (!terminal.viewers.has(viewer)) return;
					// A daemon that has scrollback is running the shell, whatever we thought (we
					// may have just restarted). The reverse doesn't hold: the shell may have been
					// started after we asked.
					if (replay && !terminal.running) {
						terminal.running = true;
						changed();
					}
					// Even an empty replay tells the viewer it can now resize the shell.
					listener(replay?.data ?? '', true);
					for (const { data, offset } of early ?? [])
						if (offset >= (replay?.end ?? 0)) listener(data, false);
					early = null;
					if (!terminal.running)
						listener(notice('This terminal is not running. Press any key to start it.'), false);
				});

			return () => {
				terminal.viewers.delete(viewer);
				forget(terminalId);
			};
		},

		/** Passes input on. A key press in a terminal that isn't running starts it instead. */
		input(at: TerminalRef, data: string) {
			const terminalId = terminalIdOf(at);
			if (get(terminalId).running) dispatch({ type: 'terminal.input', terminalId, data });
			else start(at);
		},

		resize(at: TerminalRef, size: TerminalSize) {
			const terminalId = terminalIdOf(at);
			// only terminals someone is looking at have a size to remember
			const terminal = terminals.get(terminalId);
			if (!terminal) return;
			terminal.size = size;
			if (terminal.running) dispatch({ type: 'terminal.resize', terminalId, ...size });
		},

		/** Ends the shell. Whoever is still looking keeps looking, at a terminal that isn't running. */
		close(at: TerminalRef) {
			const terminalId = terminalIdOf(at);
			const terminal = terminals.get(terminalId);
			if (!terminal) return;
			if (terminal.running) dispatch({ type: 'terminal.close', terminalId });
			terminal.running = false;
			forget(terminalId);
			changed();
		},

		/** Before the first daemon hello, an empty list says nothing about existing shells. */
		get reconciled() {
			return reconciled;
		},

		/** The names of a workspace's terminals whose shells are running. */
		running(workspaceId: string): string[] {
			const prefix = `${workspaceId}:`;
			return [...terminals]
				.filter(([id, terminal]) => id.startsWith(prefix) && terminal.running)
				.map(([id]) => id.slice(prefix.length));
		},

		/**
		 * The workspace's running terminals whose command has ended, with its status: a job
		 * that is over, though its terminal is still there to be read.
		 */
		finished(workspaceId: string): Record<string, number> {
			const prefix = `${workspaceId}:`;
			return Object.fromEntries(
				[...terminals].flatMap(([id, terminal]) =>
					id.startsWith(prefix) && terminal.running && terminal.ended !== undefined
						? [[id.slice(prefix.length), terminal.ended]]
						: []
				)
			);
		},

		/** A daemon says the command a terminal runs has ended. */
		ended(terminalId: string, status: number) {
			const terminal = terminals.get(terminalId);
			if (!terminal?.running) return;
			terminal.ended = status;
			changed();
		},

		/** Calls `listener` whenever a shell starts or ends. Returns a function that stops it. */
		subscribe(listener: () => void): () => void {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},

		/** Ends every shell of a workspace, e.g. because its directory is about to go. */
		closeAll(workspaceId: string) {
			for (const [terminalId, terminal] of terminals) {
				if (!terminalId.startsWith(`${workspaceId}:`)) continue;
				if (terminal.running) dispatch({ type: 'terminal.close', terminalId });
				terminal.running = false;
				forget(terminalId);
			}
			changed();
		},

		output(terminalId: string, data: string, offset: number) {
			const terminal = terminals.get(terminalId);
			if (terminal) emit(terminal, data, offset);
		},

		/** A setup notice stays in the terminal until the script is run manually. */
		skippedSetup(workspaceId: string) {
			const terminal = terminals.get(
				terminalIdOf({ workspaceId, terminal: JOB_TERMINAL + 'setup' })
			);
			return !!(terminal?.running && terminal.skippedSetup);
		},
		/** A daemon started a terminal of its own accord: a new worktree's setup script. */
		opened(terminalId: string, run?: Terminal['run'], skippedSetup = false) {
			const terminal = get(terminalId);
			if (run) terminal.run = run;
			terminal.skippedSetup = skippedSetup;
			delete terminal.ended;
			if (terminal.running) return;
			terminal.running = true;
			changed();
		},

		exit(terminalId: string) {
			const terminal = terminals.get(terminalId);
			if (terminal) exit(terminal);
		},

		/**
		 * A daemon (re)connected and says which terminals it is running. Others have ended
		 * while we weren't connected; ones we don't know are from before we restarted.
		 */
		reconcile(running: string[], ended: Record<string, number> = {}, skippedSetups: string[] = []) {
			for (const [id, terminal] of terminals) if (!running.includes(id)) exit(terminal);
			for (const id of running) {
				// An older daemon can still have terminals from the removed workflow feature.
				if (/:run-workflow\.\d+\.\d+$/.test(id)) continue;
				const terminal = get(id);
				terminal.running = true;
				terminal.skippedSetup = skippedSetups.includes(id);
				if (id in ended) terminal.ended = ended[id];
				else delete terminal.ended;
			}
			reconciled = true;
			changed();
		}
	};
}
