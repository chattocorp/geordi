import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from 'vitest';
import { PROTOCOL_VERSION, type DaemonMessage, type ForgeMessage } from '@geordi/protocol';
import { prove, verify } from '@geordi/protocol/auth';
import { createConnection } from './connection.ts';
import { daemonConfig } from './daemon-config.ts';
import { resumeSessions, type Session } from './session.ts';

const sockets: Socket[] = [];
class Socket {
	static OPEN = 1;
	readyState = Socket.OPEN;
	sent: DaemonMessage[] = [];
	onmessage!: (event: { data: string }) => void;
	onclose!: (event: { reason: string }) => void;
	constructor() {
		sockets.push(this);
	}
	send(data: string) {
		this.sent.push(JSON.parse(data));
	}
	receive(message: ForgeMessage) {
		this.onmessage({ data: JSON.stringify(message) });
	}
	close = vi.fn((_code?: number, reason = '') => {
		this.readyState = 3;
		this.onclose({ reason });
	});
	challenge(token = 'test') {
		this.receive({ type: 'challenge', nonce: 'forge' });
		const hello = this.sent[0];
		if (hello?.type !== 'hello') throw Error('Missing hello');
		expect(verify(token, 'daemon', 'forge', hello.proof)).toBe(true);
		return hello;
	}
	authenticate(token = 'test') {
		const hello = this.challenge(token);
		this.receive({ type: 'welcome', proof: prove(token, 'forge', hello.nonce) });
		return hello;
	}
}

beforeEach(() => {
	vi.useFakeTimers();
	vi.stubGlobal('WebSocket', Socket);
	vi.stubEnv('GEORDI_DAEMON_TOKEN', 'test');
	sockets.length = 0;
});

afterEach(() => {
	vi.unstubAllEnvs();
	vi.unstubAllGlobals();
	vi.useRealTimers();
});

function fixture() {
	const root = mkdtempSync(join(tmpdir(), 'geordi-connection-'));
	onTestFinished(() => rmSync(root, { recursive: true, force: true }));
	const tokenFile = join(root, 'token');
	const connection = createConnection(new URL('ws://localhost'), 'daemon', tokenFile);
	const sessions = new Map<string, Pick<Session, 'read' | 'working' | 'live' | 'over'>>();
	const beginning = new Map<string, unknown>();
	const state = {
		terminals: ['shell'],
		ended: { task: 0 },
		skippedSetups: ['setup'],
		harnesses: []
	};
	const handlers = {
		sessions,
		beginning,
		snapshot: () => state,
		answer: vi.fn(),
		handle: vi.fn(async () => {}),
		welcome: vi.fn()
	};
	connection.connect(handlers);
	return { ...connection, ...handlers, state, root, tokenFile };
}

it('allows local development but rejects either unencrypted remote endpoint', () => {
	expect(daemonConfig({ GEORDI_FORGE_HTTP_URL: 'http://[::1]:8000' }).apiUrl).toBe(
		'http://[::1]:8000/mcp'
	);
	expect(() => daemonConfig({ GEORDI_FORGE_URL: 'ws://example.org' })).toThrow('wss://');
	expect(() => daemonConfig({ GEORDI_FORGE_HTTP_URL: 'http://example.org' })).toThrow('https://');
});

it('rejects premature commands and invalid proof without draining the outbox', () => {
	const t = fixture();
	t.emitFor('w')({ kind: 'turn.completed' });
	sockets[0].receive({ type: 'agent.stop', workspaceId: 'w' });
	expect(sockets[0].close).toHaveBeenCalledWith(4001, 'Unauthorized');
	expect(t.handle).not.toHaveBeenCalled();
	vi.advanceTimersByTime(500);
	const first = sockets[1].challenge();
	sockets[1].receive({ type: 'welcome', proof: prove('wrong', 'forge', first.nonce) });
	expect(sockets[1].sent).toHaveLength(1);
	expect(t.connected()).toBe(false);
	expect(t.welcome).not.toHaveBeenCalled();
	vi.advanceTimersByTime(1000);
	const hello = sockets[2].authenticate();
	expect(hello.nonce).not.toBe(first.nonce);
	expect(sockets[2].sent[1]).toMatchObject({ type: 'workspace.event', workspaceId: 'w' });
});

it('reads a newly created token on retry and resets the delay after authentication', () => {
	vi.stubEnv('GEORDI_DAEMON_TOKEN', undefined);
	const t = fixture();
	expect(sockets).toHaveLength(0);
	writeFileSync(t.tokenFile, 'first\n');
	vi.advanceTimersByTime(500);
	sockets[0].authenticate('first');
	sockets[0].close();
	writeFileSync(t.tokenFile, 'second');
	vi.advanceTimersByTime(500);
	sockets[1].authenticate('second');
	expect(t.welcome).toHaveBeenCalledTimes(2);
});

it('rebuilds the session and terminal snapshot and flushes only buffered events, in order', () => {
	const t = fixture();
	sockets[0].authenticate();
	sockets[0].close();
	const active = {
		working: () => true,
		over: () => false,
		live: () => ({ suggestion: 'current' }),
		read: vi.fn()
	};
	t.sessions.set('active', active);
	t.sessions.set('idle', { ...active, working: () => false, live: () => ({}) });
	t.sessions.set('ended', { ...active, working: () => false, over: () => true });
	t.beginning.set('starting', {});
	t.state.terminals.push('new');
	t.emitFor('active')({ kind: 'suggestion', text: 'outdated' });
	t.emitFor('ended')({ kind: 'text', text: 'done' });
	t.emitFor('ended')({ kind: 'turn.completed' });
	t.sendLive({ type: 'terminal.exit', terminalId: 'old' });
	vi.advanceTimersByTime(500);
	const hello = sockets[1].authenticate();
	expect(hello).toMatchObject({
		protocol: PROTOCOL_VERSION,
		daemonId: 'daemon',
		running: ['active', 'starting', 'ended'],
		sessions: ['active', 'idle', 'ended'],
		terminals: ['shell', 'new'],
		ended: { task: 0 },
		skippedSetups: ['setup']
	});
	expect(sockets[1].sent.slice(1)).toEqual([
		{ type: 'workspace.live', workspaceId: 'active', live: { suggestion: 'current' } },
		{ type: 'workspace.event', workspaceId: 'ended', event: { kind: 'text', text: 'done' } },
		{ type: 'workspace.event', workspaceId: 'ended', event: { kind: 'turn.completed' } }
	]);
	sockets[1].close();
	vi.advanceTimersByTime(500);
	expect(sockets[2].authenticate().running).toEqual(['active', 'starting']);
	expect(sockets[2].sent).toHaveLength(2);
});

it('replays a host record after a lost acknowledgement and advances the journal only on the matching cursor', () => {
	const t = fixture();
	const dir = join(t.root, 'w');
	mkdirSync(dir);
	writeFileSync(
		join(dir, 'meta.json'),
		JSON.stringify({ generation: 'g', options: { resumeId: null } })
	);
	writeFileSync(join(dir, 'host.json'), '{"pid":0}');
	const line = JSON.stringify({ kind: 'text', text: 'hello' }) + '\n';
	writeFileSync(join(dir, 'out.jsonl'), line + line);
	const session = resumeSessions(t.root, t.emitFor, t.connected).get('w')!;
	onTestFinished(() => session.detach());
	t.sessions.set('w', session);
	sockets[0].authenticate();
	vi.advanceTimersByTime(100);
	const record = sockets[0].sent.at(-1);
	if (record?.type !== 'workspace.event' || !record.cursor) throw Error('Missing host record');
	sockets[0].close();
	vi.advanceTimersByTime(1500);
	expect(sockets[1].sent).toEqual([]);
	sockets[1].authenticate();
	vi.advanceTimersByTime(100);
	expect(sockets[1].sent.at(-1)).toEqual(record);
	const ack = { type: 'workspace.ack', workspaceId: 'w', cursor: record.cursor } as const;
	sockets[1].receive({ ...ack, cursor: 'stale' });
	const offset = join(dir, 'offset');
	expect(existsSync(offset)).toBe(false);
	sockets[1].receive(ack);
	expect(readFileSync(offset, 'utf8')).toBe(String(Buffer.byteLength(line)));
	sockets[1].receive(ack);
	expect(readFileSync(offset, 'utf8')).toBe(String(Buffer.byteLength(line)));
});

it('dispatches authenticated commands and cancels outstanding removals on disconnect', () => {
	const t = fixture();
	const ws = sockets[0];
	ws.authenticate();
	const stop = { type: 'agent.stop', workspaceId: 'w' } as const;
	ws.receive(stop);
	expect(t.handle).toHaveBeenCalledExactlyOnceWith(stop);
	const pending = Promise.withResolvers<null>();
	t.answer.mockReturnValue(pending.promise);
	ws.receive({
		type: 'request',
		id: 'r',
		request: { kind: 'removeWorktree', worktreeId: 'w', repoPath: '/repo', teardown: false }
	});
	const signal = t.answer.mock.calls[0][1];
	expect(signal.aborted).toBe(false);
	ws.close();
	expect(signal.aborted).toBe(true);
	pending.resolve(null);
});
