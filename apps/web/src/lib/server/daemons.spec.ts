import { once } from 'node:events';
import {
	PROTOCOL_VERSION,
	type AgentExecutables,
	type CodexLogin,
	type DaemonMessage,
	type Harness
} from '@geordi/protocol';
import { prove } from '@geordi/protocol/auth';
import { WebSocket } from 'ws';
import { expect, it, vi } from 'vitest';
import { EventStore, type GeordiEvent } from './events/index.ts';
import { createHub, daemonAdmission } from './daemons.ts';

it('only reconciles the first authenticated daemon until it disconnects', async () => {
	const onHello = vi.fn();
	const executables: AgentExecutables = { codex: '/opt/wrappers/codex' };
	const hub = createHub(0, 'secret', {
		agentExecutables: () => executables,
		keepAwake: () => true,
		admit: () => true,
		onHello,
		onMessage: vi.fn(),
		onUsage: vi.fn(),
		onLimits: vi.fn(),
		onSuggestion: vi.fn()
	});
	async function connect(id: string, autoPong = true) {
		const socket = new WebSocket(`ws://127.0.0.1:${hub.port()}`, { autoPong });
		const [challenge] = await once(socket, 'message');
		socket.send(
			JSON.stringify({
				type: 'hello',
				daemonId: id,
				nonce: 'test',
				protocol: PROTOCOL_VERSION,
				proof: prove('secret', 'daemon', JSON.parse(String(challenge)).nonce),
				running: [],
				terminals: [],
				harnesses: []
			})
		);
		return socket;
	}
	try {
		await vi.waitFor(() => expect(hub.port()).toBeTruthy());
		vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
		const active = await connect('a', false);
		const [welcome] = await once(active, 'message');
		expect(JSON.parse(String(welcome))).toMatchObject({
			type: 'welcome',
			executables,
			keepAwake: true
		});
		const harnesses: Harness[] = [{ agent: 'codex', models: [], efforts: [], permissionModes: [] }];
		active.send(JSON.stringify({ type: 'agent.harnesses', harnesses } satisfies DaemonMessage));
		await vi.waitFor(() => expect(hub.harnesses()).toEqual(harnesses));
		const login: CodexLogin = { status: 'waiting', id: 'login' };
		const told = vi.fn();
		hub.followCodexLogin(told);
		active.send(JSON.stringify({ type: 'codex.login', login } satisfies DaemonMessage));
		await vi.waitFor(() => expect(hub.codexLogin()).toEqual(login));
		expect(told).toHaveBeenCalledOnce();
		const second = await connect('b');
		expect((await once(second, 'close'))[0]).toBe(1008);
		expect(onHello).toHaveBeenCalledTimes(1);
		expect(hub.connected()).toEqual(['a']);
		const disconnected = once(active, 'close');
		vi.advanceTimersByTime(30_000);
		await disconnected;
		vi.useRealTimers();
		await vi.waitFor(() => expect(hub.connected()).toEqual([]));
		// it ended with the daemon, or a reconnecting one says it again
		expect(hub.codexLogin()).toBeNull();
		const replacement = await connect('b');
		const [resynced] = await once(replacement, 'message');
		expect(JSON.parse(String(resynced))).toMatchObject({
			type: 'welcome',
			executables,
			keepAwake: true
		});
		expect(hub.connected()).toEqual(['b']);
		expect(onHello).toHaveBeenCalledTimes(2);
	} finally {
		vi.useRealTimers();
		hub.close();
	}
});

it('remembers which daemon can recover unfinished turns across forge restart', () => {
	const store = new EventStore<GeordiEvent>(':memory:');
	let running = false;
	const start = () => daemonAdmission(store, () => running);
	expect(start()('owner')).toBe(true);
	running = true;
	const restarted = start();
	expect(restarted('other')).toBe(false);
	expect(restarted('owner')).toBe(true);
	running = false;
	expect(restarted('other')).toBe(true);
	expect(store.readAll().map((event) => (event.data as { id: string }).id)).toEqual([
		'owner',
		'other'
	]);
	store.close();
});

it('shows work under way in a worktree until it is over, also when it fails', async () => {
	const hub = createHub(0, 'secret', {
		agentExecutables: () => ({}),
		admit: () => true,
		onHello: vi.fn(),
		onMessage: vi.fn(),
		onUsage: vi.fn(),
		onLimits: vi.fn(),
		onSuggestion: vi.fn()
	});
	try {
		const tell = vi.fn();
		hub.followOperations(tell);
		let finish!: (value: string) => void;
		const work = hub.during(
			'tree',
			'merge-upstream',
			() => new Promise<string>((r) => (finish = r))
		);
		expect([...hub.operations()]).toEqual([{ worktreeId: 'tree', action: 'merge-upstream' }]);
		finish('done');
		await expect(work).resolves.toBe('done');
		expect([...hub.operations()]).toEqual([]);
		expect(tell).toHaveBeenCalledTimes(2);

		await expect(
			hub.during('tree', 'merge-upstream', () => Promise.reject(new Error('no')))
		).rejects.toThrow('no');
		expect([...hub.operations()]).toEqual([]);
	} finally {
		hub.close();
	}
});
