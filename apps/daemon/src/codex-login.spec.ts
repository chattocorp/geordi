import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { CodexLogin } from '@geordi/protocol';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCodexLogin } from './codex-login.ts';

// A cancelled login can clear before its process even starts writing to the log.
// Observe the real children at spawn time so cleanup cannot miss a fast exit.
const closed: Promise<void>[] = [];
vi.mock('node:child_process', async (load) => {
	const actual = await load<typeof import('node:child_process')>();
	return {
		...actual,
		spawn(...args: Parameters<typeof actual.spawn>) {
			const child = actual.spawn(...args);
			closed.push(new Promise<void>((resolve) => child.once('close', () => resolve())));
			return child;
		}
	};
});

async function waitForChildren() {
	await Promise.all(closed.splice(0));
}

/** Stands in for the installed Codex: never a real login. What it does is `CODEX_FIXTURE`'s to say. */
const FIXTURE = `#!${process.execPath}
const { appendFileSync } = require('node:fs');
const mode = process.env.CODEX_FIXTURE;
const note = (what) => appendFileSync(process.env.CODEX_LOG, JSON.stringify(what) + '\\n');
const out = (message) => console.log(JSON.stringify(message));
const completed = (loginId, success, error = null) =>
	out({ method: 'account/login/completed', params: { loginId, success, error } });
note({ args: process.argv.slice(2), home: process.env.CODEX_HOME });
if (mode === 'exit') process.exit(1);
require('node:readline').createInterface({ input: process.stdin }).on('line', (line) => {
	const { id, method, params } = JSON.parse(line);
	note({ method, ...(params && { params }) });
	if (method === 'initialize') return out({ id, result: {} });
	if (method === 'account/login/start') {
		if (mode === 'refuse') return out({ id, error: { message: 'private refusal' } });
		if (mode === 'null') return out(null);
		if (mode === 'odd error') return out({ id, error: 7 });
		if (mode === 'odd result') return out({ id, result: { loginId: {}, authUrl: 7 } });
		const authUrl = mode === 'unsafe' ? 'file:///etc/passwd' : 'https://auth.example/?state=secret';
		out({ id, result: { type: 'chatgpt', loginId: 'login', authUrl } });
		completed('another', true);
		if (mode === 'succeed') completed('login', true);
		if (mode === 'fail') completed('login', false, 'Login server error: private refusal, HTTPS://auth.example/?code=secret');
		if (mode === 'odd reason') completed('login', false, { private: 1 });
		if (mode === 'timeout') completed('login', false, 'Login timed out');
	}
	if (method === 'account/login/cancel') {
		out({ id, result: { status: 'canceled' } });
		completed('login', mode === 'late', 'Login was not completed');
	}
}).on('close', () => { note('ended'); process.exit(0); });
`;

// A retry can launch two real processes. Wait for each to start and leave time for exit.
const LOGIN_WAIT = 5_000;
vi.setConfig({ testTimeout: 3 * LOGIN_WAIT });

// Windows runs no file for its first line.
describe.skipIf(process.platform === 'win32')('signing in to Codex', () => {
	let dir: string;
	let program: string;
	const said: (CodexLogin | null)[] = [];
	const open = vi.fn<(url: string) => Promise<void>>();
	const log = () =>
		readFileSync(join(dir, 'log'), 'utf8')
			.trim()
			.split('\n')
			.map((line) => JSON.parse(line));
	const begin = (mode: string) => {
		vi.stubEnv('CODEX_FIXTURE', mode);
		const login = createCodexLogin((state) => said.push(state), open);
		login.start(program);
		return login;
	};
	const settled = () => vi.waitFor(() => expect(said).toHaveLength(2), LOGIN_WAIT);

	beforeEach(() => {
		dir = mkdtempSync(join(tmpdir(), 'geordi-codex-login-'));
		program = join(dir, 'codex');
		writeFileSync(program, FIXTURE, { mode: 0o755 });
		vi.stubEnv('CODEX_LOG', join(dir, 'log'));
		vi.stubEnv('CODEX_HOME', join(dir, 'home'));
		said.length = 0;
		open.mockReset().mockResolvedValue();
	});
	afterEach(async () => {
		vi.unstubAllEnvs();
		await waitForChildren();
		rmSync(dir, { recursive: true, force: true });
	});

	it('opens a new login with the same home, never logs out, and ends Codex', async () => {
		const login = begin('succeed');
		expect(login.current()).toMatchObject({ status: 'waiting' });
		await settled();
		expect(login.current()).toEqual({ status: 'succeeded', at: expect.any(Number) });
		expect(open).toHaveBeenCalledExactlyOnceWith('https://auth.example/?state=secret');
		await waitForChildren();
		expect(log()).toEqual([
			{ args: ['app-server'], home: join(dir, 'home') },
			{ method: 'initialize', params: expect.anything() },
			{ method: 'initialized' },
			{ method: 'account/login/start', params: { type: 'chatgpt' } },
			'ended'
		]);
		expect(JSON.stringify(said)).not.toContain('auth.example');
	});

	it.each([
		['fail', 'Codex could not complete the login. Check your browser and try again.'],
		['odd reason', 'Codex could not complete the login. Check your browser and try again.'],
		['timeout', 'The login timed out. Try again.'],
		['refuse', 'Codex did not offer a browser login. Check its configuration.'],
		['odd error', 'Codex did not offer a browser login. Check its configuration.'],
		['null', 'Codex answered in an unexpected way. Update Codex and try again.'],
		['odd result', 'Codex answered in an unexpected way. Update Codex and try again.'],
		['unsafe', 'Codex offered an unsafe login'],
		['exit', 'Codex stopped before the login was complete']
	])('says why it failed, in words of ours: %s', async (mode, error) => {
		const login = begin(mode);
		await settled();
		expect(login.current()).toEqual({ status: 'failed', at: expect.any(Number), error });
		expect(JSON.stringify(said)).not.toMatch(/private|secret|auth\.example/);
		if (mode === 'unsafe') expect(open).not.toHaveBeenCalled();
	});

	it('fails when there is no browser to open', async () => {
		open.mockRejectedValue(new Error('no browser'));
		const login = begin('wait');
		await settled();
		expect(login.current()).toMatchObject({ error: 'The browser could not be opened' });
	});

	it('is one login for all who ask, given up only by its own id, and can be started again', async () => {
		const login = begin('wait');
		await vi.waitFor(() => expect(open).toHaveBeenCalled(), LOGIN_WAIT);
		login.start(program);
		login.cancel('an earlier one');
		expect(said).toHaveLength(1);
		const [waiting] = said;
		if (waiting?.status !== 'waiting') throw new Error('not waiting');
		login.cancel(waiting.id);
		await settled();
		expect(login.current()).toBeNull();
		expect(log()).toContainEqual({ method: 'account/login/cancel', params: { loginId: 'login' } });
		login.start(program);
		expect(login.current()).toMatchObject({ status: 'waiting' });
		expect(login.current()).not.toEqual(waiting);
		login.cancel((login.current() as { id: string }).id);
		await vi.waitFor(() => expect(login.current()).toBeNull(), LOGIN_WAIT);
	});

	it.each([1, 2])(
		'waits for all fixture writes after %i immediate cancellations',
		async (count) => {
			const login = begin('wait');
			for (let i = 0; i < count; i++) {
				if (i > 0) login.start(program);
				const current = login.current();
				if (current?.status !== 'waiting') throw new Error('not waiting');
				login.cancel(current.id);
				await vi.waitFor(() => expect(login.current()).toBeNull(), LOGIN_WAIT);
			}
			await waitForChildren();
			expect(log().filter((entry) => entry === 'ended')).toHaveLength(count);
			expect(open).not.toHaveBeenCalled();
		}
	);

	it('counts a login that was complete before the cancel arrived', async () => {
		const login = begin('late');
		await vi.waitFor(() => expect(open).toHaveBeenCalled(), LOGIN_WAIT);
		login.cancel((said[0] as { id: string }).id);
		await settled();
		expect(login.current()).toMatchObject({ status: 'succeeded' });
	});

	it('refuses without Codex', () => {
		const login = createCodexLogin((state) => said.push(state), open);
		expect(() => login.start(undefined)).toThrow('could not find Codex');
		expect(said).toEqual([]);
	});
});
