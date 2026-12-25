import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setImmediate } from 'node:timers/promises';
import {
	PROTOCOL_VERSION,
	type AgentEvent,
	type DaemonMessage,
	type ForgeMessage
} from '@geordi/protocol';
import { prove } from '@geordi/protocol/auth';
import { WebSocket } from 'ws';
import { expect, it, vi } from 'vitest';
import { eventDelivery } from '../../../../daemon/src/event-delivery.ts';
import { startedAt } from '../../../../daemon/src/session-process.ts';
import { resumeSessions, type Said, type Session } from '../../../../daemon/src/session.ts';
import { turnStarts } from '../../../../daemon/src/turn-starts.ts';
import { linesFrom } from '../../../../daemon/src/journal.ts';
import { createHub } from './daemons.ts';
import { EventStore, type GeordiEvent } from './events/index.ts';
import { createRepos } from './repos.ts';
import { createWorkspaces } from './workspaces.ts';

/**
 * Forge and daemon as they are, over a real WebSocket. Only the host is played by the test:
 * it writes what an agent does into the session's files.
 */
async function setup() {
	const root = mkdtempSync(join(tmpdir(), 'geordi-queued-'));
	const repoPath = join(root, 'repo');
	const git = (...args: string[]) => execFileSync('git', ['-C', repoPath, ...args]);
	mkdirSync(repoPath);
	git('init', '-q');
	const identity = ['-c', 'user.name=Test', '-c', 'user.email=test@example.com'];
	git(...identity, 'commit', '-q', '--allow-empty', '-m', 'First');

	const store = new EventStore<GeordiEvent>(':memory:');
	const repos = createRepos(store);
	const hub = createHub(0, 'secret', {
		agentExecutables: () => ({}),
		admit: () => true,
		onHello: (_id, running) => workspaces.reconcile(running),
		onMessage: (message) => {
			if (message.type === 'workspace.event')
				workspaces.record(message.workspaceId, message.event, message.cursor);
		},
		onUsage: vi.fn(),
		onLimits: vi.fn(),
		onSuggestion: vi.fn()
	});
	const workspaces = createWorkspaces(store, repos, (message) => hub.send(message));
	await vi.waitFor(() => expect(hub.port()).toBeTruthy());

	let socket: WebSocket | undefined;
	/** Set, the connection breaks once the forge was told of a turn's end: its answers are lost. */
	let losesAnswer = false;
	const send = (message: DaemonMessage) => {
		if (socket?.readyState !== WebSocket.OPEN) return;
		socket.send(JSON.stringify(message));
		if (
			losesAnswer &&
			message.type === 'workspace.event' &&
			message.event.kind === 'turn.completed'
		)
			socket.removeAllListeners('message');
	};
	const { emitFor, acknowledge } = eventDelivery(send, send);

	const sessions = new Map<string, Session>();
	/** Every CLI started, with what it runs with and what it was told first. */
	const started: { mode?: string; heard: Said[]; dir: string }[] = [];
	const { startMessage } = turnStarts({
		worktreesDir: join(root, 'worktrees'),
		sessions,
		setups: new Map(),
		apiUrl: '',
		prepared: vi.fn(),
		configFor: async () => ({ config: {}, env: {} }),
		emitFor,
		begin(id, meta, heard) {
			const sessionsDir = mkdtempSync(join(root, 'sessions-'));
			const dir = join(sessionsDir, id);
			mkdirSync(dir);
			const write = (name: string, value: unknown) =>
				writeFileSync(join(dir, name), JSON.stringify(value) + '\n');
			write('meta.json', { ...meta, generation: `cli-${started.length}` });
			write('host.json', { pid: process.pid, started: startedAt(process.pid) });
			writeFileSync(
				join(dir, 'in.jsonl'),
				heard.map((said) => JSON.stringify({ type: 'message', ...said }) + '\n').join('')
			);
			writeFileSync(join(dir, 'out.jsonl'), '');
			writeFileSync(join(dir, 'expecting'), '');
			const connected = () => socket?.readyState === WebSocket.OPEN;
			const session = resumeSessions(sessionsDir, emitFor, connected).get(id)!;
			sessions.set(id, session);
			void session.done.then(() => sessions.get(id) === session && sessions.delete(id));
			started.push({ mode: meta.options.settings.permissionMode, heard, dir });
		}
	});

	async function connect() {
		const next = new WebSocket(`ws://127.0.0.1:${hub.port()}`);
		const [challenge] = await once(next, 'message');
		// One message per turn of the event loop, as when each arrives in a read of its own. Read
		// together, an acknowledgment mostly gets in before the message sent ahead of it is handled.
		let handled = Promise.resolve();
		next.on('message', (data) => {
			const message: ForgeMessage = JSON.parse(String(data));
			handled = handled.then(async () => {
				await setImmediate();
				if (message.type === 'welcome') socket = next;
				else if (message.type === 'agent.message') void startMessage(message);
				else if (message.type === 'workspace.ack')
					acknowledge(message.workspaceId, message.cursor, sessions.get(message.workspaceId)?.read);
			});
		});
		next.send(
			JSON.stringify({
				type: 'hello',
				daemonId: 'daemon',
				nonce: 'test',
				protocol: PROTOCOL_VERSION,
				proof: prove('secret', 'daemon', JSON.parse(String(challenge)).nonce),
				running: [...sessions].flatMap(([id, session]) => (session.working() ? [id] : [])),
				sessions: [...sessions.keys()],
				terminals: [],
				harnesses: []
			} satisfies DaemonMessage)
		);
		await vi.waitFor(() => expect(socket).toBe(next));
	}
	await connect();

	return {
		workspaces,
		started,
		repoId: repos.register(repoPath).id,
		loseAnswer: () => (losesAnswer = true),
		async reconnect() {
			losesAnswer = false;
			socket!.terminate();
			await vi.waitFor(() => expect(hub.connected()).toEqual([]));
			await connect();
		},
		/** What the CLI was told, by kind or, for messages, by what they say. */
		told: (cli: number) =>
			[...linesFrom(join(started[cli].dir, 'in.jsonl'), 0)].map(({ line }) => {
				const command = JSON.parse(line);
				return command.type === 'message' ? command.prompt : command.type;
			}),
		/** What the host writes as its agent works. */
		says(cli: number, ...events: AgentEvent[]) {
			const lines = events.map((event) => JSON.stringify(event) + '\n').join('');
			appendFileSync(join(started[cli].dir, 'out.jsonl'), lines);
		},
		/** The host ends, having read all it was told. */
		exits(cli: number) {
			const { dir } = started[cli];
			if (!existsSync(dir)) return;
			const consumed = [...linesFrom(join(dir, 'in.jsonl'), 0)].at(-1)!.end;
			writeFileSync(join(dir, 'exit'), JSON.stringify({ code: 0, consumed }));
		},
		clean() {
			for (const session of sessions.values()) session.detach();
			hub.close();
			store.close();
			rmSync(root, { recursive: true, force: true });
		}
	};
}

it.each([
	['as the turn ends', 'full-access', 'auto', false],
	['as the turn ends', 'auto', 'full-access', false],
	['after the forge’s answer to that was lost', 'full-access', 'auto', true]
] as const)(
	'runs a queued message %s in a CLI with the permissions chosen since (%s to %s)',
	async (_, before, after, lost) => {
		const team = await setup();
		const { workspaces, started } = team;
		try {
			const id = workspaces.create({
				repoId: team.repoId,
				agent: 'claude',
				settings: { permissionMode: before },
				prompt: 'First'
			});
			await vi.waitFor(() => expect(started).toHaveLength(1));
			const received = started[0].heard[0].deliveryId!;
			team.says(0, { kind: 'message.received', id: received }, { kind: 'turn.started' });
			await vi.waitFor(() => expect(workspaces.get(id).turnStartedAt).toBeTruthy());

			workspaces.send(id, 'Queued');
			workspaces.configure(id, { permissionMode: after });
			workspaces.steer(id, 'Steered');
			await vi.waitFor(() => expect(team.told(0)).toEqual(['First', 'Steered']));

			if (lost) team.loseAnswer();
			team.says(0, { kind: 'turn.completed' });
			if (lost) {
				await vi.waitFor(() => expect(workspaces.get(id).queue).toEqual([]));
				await team.reconnect();
			}
			await vi.waitFor(() => expect(team.told(0)).toEqual(['First', 'Steered', 'close']));
			team.exits(0);

			await vi.waitFor(() => expect(started).toHaveLength(2));
			expect(started[1].mode).toBe(after);
			expect(started[1].heard.map(({ prompt }) => prompt)).toEqual(['Queued']);
		} finally {
			team.clean();
		}
	}
);
