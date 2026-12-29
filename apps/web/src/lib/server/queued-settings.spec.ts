import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setImmediate } from 'node:timers/promises';
import {
	PROTOCOL_VERSION,
	type DaemonMessage,
	type ForgeMessage,
	type PermissionMode
} from '@geordi/protocol';
import { prove } from '@geordi/protocol/auth';
import { WebSocket } from 'ws';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { attendant } from '../../../../daemon/src/attend.ts';
import { eventDelivery } from '../../../../daemon/src/event-delivery.ts';
import { resumeSessions, startSession, type Session } from '../../../../daemon/src/session.ts';
import { turnStarts } from '../../../../daemon/src/turn-starts.ts';
import { inWorktree } from '../../../../daemon/src/worktree-queue.ts';
import { createHub } from './daemons.ts';
import { EventStore, type GeordiEvent } from './events/index.ts';
import { createRepos } from './repos.ts';
import { createWorkspaces } from './workspaces.ts';

const WAIT = { timeout: 10_000 };
// A test can start a host, reconnect and start a replacement before cleaning up.
vi.setConfig({ testTimeout: 4 * WAIT.timeout });

/** The agent's side of ACP: it notes what it is told and in which mode, and holds a turn on request. */
const AGENT = `
const fs = require('node:fs');
const out = (message) => console.log(JSON.stringify({ jsonrpc: '2.0', ...message }));
const state = (state, extra) =>
	out({ method: 'session/update', params: { sessionId: 's', update: { sessionUpdate: 'state_update', state, ...extra } } });
const done = () => state('idle', { stopReason: 'end_turn', background: [] });
const mode = { configId: 'mode', category: 'mode', name: 'Mode', type: 'select', currentValue: 'auto',
	options: ['auto', 'bypassPermissions'].map((value) => ({ value, name: value })) };
require('node:readline').createInterface({ input: process.stdin }).on('line', (line) => {
	const { id, method, params } = JSON.parse(line);
	const result = (result) => out({ id, result });
	if (method === 'initialize')
		return result({ protocolVersion: 2, info: { name: 'agent', version: '1' }, capabilities: {}, authMethods: [] });
	if (method === 'session/new' || method === 'session/resume')
		return result({ sessionId: 's', configOptions: [mode] });
	if (method === 'session/set_config_option') {
		mode.currentValue = params.value;
		return result({ configOptions: [mode] });
	}
	if (method !== 'session/prompt') return;
	const said = params.prompt[0].text;
	fs.appendFileSync(process.env.HEARD, said + ' in ' + mode.currentValue + '\\n');
	state('running');
	result({ messageId: String(id) });
	if (said !== 'First' && said !== 'Second') return done();
	const wait = setInterval(() => {
		if (!fs.existsSync(process.env.RELEASE + said)) return;
		clearInterval(wait);
		done();
	}, 10);
});
`;

/** Forge, daemon and the agent's host as they are, over a real WebSocket. */
async function setup() {
	const root = mkdtempSync(join(tmpdir(), 'geordi-queued-'));
	const repoPath = join(root, 'repo');
	const wrapper = join(root, 'agent.cjs');
	writeFileSync(wrapper, AGENT);
	const heard = join(root, 'heard');
	const release = join(root, 'release');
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
	await vi.waitFor(() => expect(hub.port()).toBeTruthy(), WAIT);

	let socket: WebSocket | undefined;
	/** Set, the forge is not told of a turn's end; or it is, but its answers are lost. */
	let end: 'withheld' | 'unanswered' | undefined;
	let kind: 'turn.completed' | 'turn.failed' = 'turn.completed';
	const send = (message: DaemonMessage) => {
		if (socket?.readyState !== WebSocket.OPEN) return;
		const ends = message.type === 'workspace.event' && message.event.kind === kind;
		if (ends && end === 'withheld') return;
		socket.send(JSON.stringify(message));
		if (ends && end === 'unanswered') socket.removeAllListeners('message');
	};
	const { emitFor, acknowledge } = eventDelivery(send, send);

	const sessionsDir = join(root, 'sessions');
	mkdirSync(sessionsDir, { mode: 0o700 });
	const connected = () => socket?.readyState === WebSocket.OPEN;
	const sessions = new Map<string, Session>();
	/** The sessions a daemon that went away had followed. */
	const left = new WeakSet<Session>();
	const begin: Parameters<typeof turnStarts>[0]['begin'] = (id, meta, [first, ...rest]) => {
		const env = { CLAUDE_CODE_EXECUTABLE: process.execPath, HEARD: heard, RELEASE: release };
		const { agent, apiToken, options } = meta;
		const launch = { agent, apiToken, options: { ...options, api: null, env } };
		const dir = join(sessionsDir, id);
		const session = startSession(launch, first, emitFor(id), dir, connected, wrapper);
		rest.forEach(session.say);
		follow(id, session);
	};
	const follow = (id: string, session: Session) => {
		sessions.set(id, session);
		attend(id, session);
	};
	let life = 0;
	let starts = daemon();
	const attend = attendant({
		sessions,
		retired: left,
		starts: () => starts,
		begin,
		sendLive: send
	});
	/** What of a daemon goes away with it. */
	function daemon() {
		const born = life;
		return turnStarts({
			worktreesDir: join(root, 'worktrees'),
			sessions,
			setups: new Map(),
			apiUrl: '',
			prepared: vi.fn(),
			configFor: async () => ({ config: {}, env: {} }),
			emitFor,
			begin: (...args) => {
				if (born === life) begin(...args); // else that daemon is gone
			}
		});
	}

	/** Every prompt the forge sent, also again. */
	const sent: string[] = [];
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
				else if (message.type === 'agent.message') {
					sent.push(message.prompt);
					void starts.startMessage(message);
				} else if (message.type === 'agent.stop')
					(starts.beginning.get(message.workspaceId) ?? sessions.get(message.workspaceId))?.stop();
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
		await vi.waitFor(() => expect(socket).toBe(next), WAIT);
	}
	await connect();

	const journal = (id: string, name: 'in' | 'out') => {
		const file = join(sessionsDir, id, `${name}.jsonl`);
		return existsSync(file) ? readFileSync(file, 'utf8') : '';
	};
	const host = (id: string): number =>
		JSON.parse(readFileSync(join(sessionsDir, id, 'host.json'), 'utf8')).pid;
	const reconnect = async () => {
		end = undefined;
		socket!.terminate();
		await vi.waitFor(() => expect(hub.connected()).toEqual([]), WAIT);
		await connect();
	};

	return {
		workspaces,
		sent,
		journal,
		reconnect,
		repoId: repos.register(repoPath).id,
		/**
		 * Keeps everyone else from the worktree, as a fetch does, until what it returns is called:
		 * that resolves once those who waited have had their turn.
		 */
		occupy(id: string) {
			const { cwd } = sessions.get(id)!.options;
			const { promise, resolve } = Promise.withResolvers<void>();
			void inWorktree(cwd, () => promise);
			return () => (resolve(), inWorktree(cwd, async () => {}));
		},
		/** Whether the daemon still follows a session that is not over. */
		followed: (id: string) => sessions.get(id)?.over() === false,
		heard: () => (existsSync(heard) ? readFileSync(heard, 'utf8').trim().split('\n') : []),
		endOfTurn: (what: typeof end, ending: typeof kind = 'turn.completed') =>
			([end, kind] = [what, ending]),
		release: (turn = 'First') => writeFileSync(release + turn, ''),
		/** Keeps the host from reading what it is told, as between two looks at its input. */
		freeze: (id: string) => process.kill(host(id), 'SIGSTOP'),
		die: (id: string) => process.kill(-host(id), 'SIGKILL'),
		thaw: (id: string) => process.kill(host(id), 'SIGCONT'),
		/** Another daemon takes over, with nothing but the sessions' files. */
		async restartDaemon() {
			life++;
			for (const session of sessions.values()) {
				left.add(session);
				session.detach();
			}
			await vi.waitFor(() => expect(sessions.size).toBe(0), WAIT);
			starts = daemon();
			for (const [id, session] of resumeSessions(sessionsDir, emitFor, connected))
				follow(id, session);
			await reconnect();
		},
		async clean() {
			for (const session of sessions.values()) session.kill();
			await Promise.all([...sessions.values()].map((session) => session.done));
			hub.close();
			store.close();
			rmSync(root, { recursive: true, force: true });
		}
	};
}

type Team = Awaited<ReturnType<typeof setup>>;

/** A team whose agent is in the middle of its first turn. */
async function working(before: PermissionMode, run: (team: Team, id: string) => Promise<void>) {
	const team = await setup();
	try {
		const id = team.workspaces.create({
			repoId: team.repoId,
			agent: 'claude',
			settings: { permissionMode: before },
			prompt: 'First'
		});
		await vi.waitFor(() => expect(team.heard()).toHaveLength(1), WAIT);
		await run(team, id);
	} finally {
		await team.clean();
	}
}

const IN = { auto: 'auto', 'full-access': 'bypassPermissions' };

it('can replace the host twice as queued turns change permissions', async ({ task }) => {
	// Each replacement can use the full startup wait, in addition to the initial host.
	expect(task.timeout).toBeGreaterThan(3 * WAIT.timeout);
	await working('auto', async (team, id) => {
		const { workspaces } = team;
		workspaces.send(id, 'Second');
		workspaces.configure(id, { permissionMode: 'full-access' });
		team.release();
		await vi.waitFor(() => expect(team.heard()).toHaveLength(2), WAIT);
		workspaces.send(id, 'Third');
		workspaces.configure(id, { permissionMode: 'auto' });
		team.release('Second');
		await vi.waitFor(() => expect(team.heard()).toHaveLength(3), WAIT);
		expect(team.heard()).toEqual(['First in auto', 'Second in bypassPermissions', 'Third in auto']);
	});
});

it.each([
	['full-access', 'auto', undefined],
	['auto', 'full-access', undefined],
	['full-access', 'auto', 'unanswered']
] as const)(
	'runs a queued message with the permissions chosen since (%s to %s, turn’s end %s)',
	(before, after, end) =>
		working(before, async (team, id) => {
			team.workspaces.send(id, 'Queued');
			team.workspaces.configure(id, { permissionMode: after });
			team.endOfTurn(end);
			team.release();
			if (end) {
				await vi.waitFor(() => expect(team.workspaces.get(id).queue).toEqual([]), WAIT);
				await team.reconnect();
			}
			await vi.waitFor(
				() => expect(team.heard()).toEqual([`First in ${IN[before]}`, `Queued in ${IN[after]}`]),
				WAIT
			);
		})
);

// Windows cannot stop a process and let it go on.
describe.skipIf(process.platform === 'win32')('while the host does not read', () => {
	/** The turn is over, and the forge does not know. The host reads nothing from here on. */
	async function ended(team: Team, id: string) {
		team.endOfTurn('withheld');
		team.release();
		await vi.waitFor(() => expect(team.journal(id, 'out')).toContain('turn.completed'), WAIT);
		team.freeze(id);
	}

	/** Only for a host that is frozen: one that starts takes a while to read, too. */
	const givesUpSoon = () => vi.stubEnv('GEORDI_SESSION_RECEIPT_MS', '500');
	afterEach(() => void vi.unstubAllEnvs());

	it.each(['goes on', 'reconnects', 'restarts the daemon'])(
		'gives a steering message that came too late its turn before what is queued: %s',
		(then) =>
			working('full-access', async (team, id) => {
				const { workspaces } = team;
				await ended(team, id);
				workspaces.steer(id, 'Steered');
				await vi.waitFor(() => expect(team.journal(id, 'in')).toContain('Steered'), WAIT);
				workspaces.send(id, 'Queued');
				workspaces.configure(id, { permissionMode: 'auto' });
				team.endOfTurn(undefined);
				await vi.waitFor(
					() =>
						expect(workspaces.get(id).transcript.some((item) => item.kind === 'turn')).toBe(true),
					WAIT
				);
				if (then === 'reconnects') await team.reconnect();
				if (then === 'restarts the daemon') await team.restartDaemon();
				expect(workspaces.get(id)).toMatchObject({ status: 'running', queue: ['Queued'] });
				team.thaw(id);
				await vi.waitFor(() => expect(team.heard()).toHaveLength(3), WAIT);
				await vi.waitFor(() => expect(workspaces.get(id).status).toBe('idle'), WAIT);
				expect(team.heard()).toEqual([
					'First in bypassPermissions',
					'Steered in bypassPermissions',
					'Queued in auto'
				]);
			})
	);

	it.each(['reconnects', 'restarts the daemon'])(
		'runs a queued message once, resent while the old CLI closes: %s',
		(then) =>
			working('full-access', async (team, id) => {
				const { workspaces } = team;
				workspaces.send(id, 'Queued');
				workspaces.configure(id, { permissionMode: 'auto' });
				await ended(team, id);
				team.endOfTurn(undefined);
				await vi.waitFor(() => expect(team.journal(id, 'in')).toContain('close'), WAIT);
				await (then === 'reconnects' ? team.reconnect() : team.restartDaemon());
				await vi.waitFor(() => expect(team.sent).toEqual(['First', 'Queued', 'Queued']), WAIT);
				team.thaw(id);
				await vi.waitFor(() => expect(team.heard()).toHaveLength(2), WAIT);
				await vi.waitFor(() => expect(workspaces.get(id).status).toBe('idle'), WAIT);
				expect(team.heard()).toEqual(['First in bypassPermissions', 'Queued in auto']);
			})
	);

	it('fails visibly, with the queue intact, if the host never reads a steering message', async () => {
		await working('full-access', async (team, id) => {
			const { workspaces } = team;
			await ended(team, id);
			givesUpSoon();
			workspaces.steer(id, 'Steered');
			workspaces.send(id, 'Queued');
			team.endOfTurn(undefined);
			await vi.waitFor(() => expect(workspaces.get(id).lastTurn).toBe('failed'), WAIT);
			vi.unstubAllEnvs();
			expect(workspaces.get(id)).toMatchObject({ status: 'idle', queue: ['Queued'] });
			expect(team.heard()).toEqual(['First in bypassPermissions']);
		});
	});

	it.each([
		['never read a steering message', 'reconnects'],
		['never read a steering message', 'restarts the daemon'],
		['died', 'reconnects'],
		['died', 'restarts the daemon']
	])(
		'starts anew with what is said after its host %s, if the forge’s answer to that was lost: %s',
		async (how, then) => {
			await working('full-access', async (team, id) => {
				const { workspaces } = team;
				if (how === 'died') {
					team.endOfTurn('unanswered', 'turn.failed');
					team.die(id);
				} else {
					await ended(team, id);
					givesUpSoon();
					workspaces.steer(id, 'Steered');
					await vi.waitFor(() => expect(team.journal(id, 'in')).toContain('Steered'), WAIT);
					team.endOfTurn('unanswered', 'turn.failed');
				}
				await vi.waitFor(() => expect(workspaces.get(id).lastTurn).toBe('failed'), WAIT);
				vi.unstubAllEnvs();
				workspaces.configure(id, { permissionMode: 'auto' });
				workspaces.send(id, 'Again');
				await (then === 'reconnects' ? team.reconnect() : team.restartDaemon());
				await vi.waitFor(() => expect(team.heard()).toHaveLength(2), WAIT);
				await vi.waitFor(() => expect(workspaces.get(id).status).toBe('idle'), WAIT);
				expect(workspaces.get(id).lastTurn).toBe('completed');
				expect(team.heard()).toEqual(['First in bypassPermissions', 'Again in auto']);
			});
		}
	);

	it('stops what a dead session had not read, before the next one starts with it', () =>
		working('auto', async (team, id) => {
			const { workspaces } = team;
			team.release();
			await vi.waitFor(() => expect(workspaces.get(id).status).toBe('idle'), WAIT);
			team.freeze(id);
			workspaces.send(id, 'Next');
			await vi.waitFor(() => expect(team.journal(id, 'in')).toContain('Next'), WAIT);
			const leave = team.occupy(id);
			team.die(id);
			await vi.waitFor(() => expect(team.followed(id)).toBe(false), WAIT);
			workspaces.stop(id);
			await vi.waitFor(() => expect(workspaces.get(id).lastTurn).toBe('stopped'), WAIT);
			await leave();
			expect(team.followed(id)).toBe(false);
			expect(team.heard()).toEqual(['First in auto']);
			expect(workspaces.get(id).status).toBe('idle');
		}));
});
