import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { homedir } from 'node:os';
import { createInterface } from 'node:readline';
import type { CodexLogin } from '@geordi/protocol';
import { programCommand } from './agents/program.ts';

/** How long Codex gets to come up with a login to open. */
const START_TIMEOUT_MS = 30_000;
/** How long Codex gets to give a login up, and to end. */
const END_TIMEOUT_MS = 3000;

type Outcome = { success: true } | { success: false; error: string | null };
type Attempt = { cancel(): void; done: Promise<Outcome> };

/**
 * What a person is told where Codex says why it failed. Never its own words: they may repeat
 * what the login page answered, which can hold private details.
 */
const FAILED = 'Codex could not complete the login. Check your browser and try again.';
const TIMED_OUT = 'The login timed out. Try again.';
const UNEXPECTED = 'Codex answered in an unexpected way. Update Codex and try again.';

/** What we rely on of a message from the app server: nothing, until it was looked at. */
type Message = {
	id?: unknown;
	method?: unknown;
	error?: unknown;
	result?: { loginId?: unknown; authUrl?: unknown } | null;
	params?: { loginId?: unknown; success?: unknown; error?: unknown } | null;
};

/**
 * One browser login, through Codex's app server: the installed program, with the home its
 * sessions use. Codex itself receives and stores the credentials, and only once the login
 * succeeds: until then the stored one stays as it is. (`codex login` revokes it first, and
 * the ACP wrapper's login does nothing while there is one.)
 */
function signIn(program: string, open: (url: string) => Promise<void>): Attempt {
	const { promise: done, resolve } = Promise.withResolvers<Outcome>();
	const command = programCommand(program, ['app-server']);
	const env = { ...process.env };
	delete env.ELECTRON_RUN_AS_NODE; // for us alone, as in `host.ts`
	const child = spawn(command.file, command.args, {
		cwd: homedir(), // no repository's configuration
		env,
		stdio: ['pipe', 'pipe', 'ignore'],
		windowsHide: true,
		...command.options
	});
	let settled = false;
	let canceled = false;
	let loginId: string | undefined;

	function settle(outcome: Outcome) {
		if (settled) return;
		settled = true;
		clearTimeout(starting);
		child.stdin.end(); // which ends it
		const kill = setTimeout(() => child.kill('SIGKILL'), END_TIMEOUT_MS);
		kill.unref();
		child.once('close', () => clearTimeout(kill));
		resolve(outcome);
	}
	/** `error` is ours, never what Codex said. */
	const fail = (error: string) => settle({ success: false, error: canceled ? null : error });
	const tell = (message: object) => child.stdin.write(JSON.stringify(message) + '\n');
	const starting = setTimeout(
		() => fail('Codex did not start the login in time'),
		START_TIMEOUT_MS
	);

	child.on('error', () => fail('Codex could not be started'));
	child.on('close', () => fail('Codex stopped before the login was complete'));
	child.stdin.on('error', () => {}); // gone: `close` says so

	function heard({ id, method, error, result, params }: Message) {
		if (method === 'account/login/completed') {
			if (!loginId || params?.loginId !== loginId) return;
			// also after a cancel that came too late: the new login is stored then
			if (params.success === true) settle({ success: true });
			else fail(/timed out/i.test(String(params.error)) ? TIMED_OUT : FAILED);
			return;
		}
		if (method) return;
		if (error) return fail('Codex did not offer a browser login. Check its configuration.');
		if (id === 1) {
			tell({ method: 'initialized' });
			tell({ id: 2, method: 'account/login/start', params: { type: 'chatgpt' } });
		} else if (id === 2) {
			const { loginId: offered, authUrl } = result ?? {};
			if (typeof offered !== 'string' || typeof authUrl !== 'string' || !URL.canParse(authUrl))
				return fail(UNEXPECTED);
			// it is handed to the system to open
			if (new URL(authUrl).protocol !== 'https:') return fail('Codex offered an unsafe login');
			clearTimeout(starting);
			loginId = offered;
			open(authUrl).catch(() => fail('The browser could not be opened'));
		}
	}
	createInterface({ input: child.stdout }).on('line', (line) => {
		if (settled) return;
		let message: Message;
		try {
			message = JSON.parse(line);
		} catch {
			return; // a wrapper script's own words, say
		}
		// Whatever comes, it costs this attempt at most, never the daemon.
		try {
			heard(message);
		} catch {
			fail(UNEXPECTED);
		}
	});
	tell({
		id: 1,
		method: 'initialize',
		params: { clientInfo: { name: 'geordi', title: 'Geordi', version: '1' }, capabilities: null }
	});

	return {
		done,
		cancel() {
			if (settled || canceled) return;
			canceled = true;
			if (!loginId) return fail(FAILED);
			// asked rather than killed: it may be storing the new login at this moment
			tell({ id: 3, method: 'account/login/cancel', params: { loginId } });
			setTimeout(() => fail(FAILED), END_TIMEOUT_MS).unref();
		}
	};
}

/**
 * Signs in to Codex anew (FDR-030), at most once at a time: the login is the machine's, so
 * whoever asks while one is under way waits for that one. It ends with the daemon.
 */
export function createCodexLogin(
	changed: (login: CodexLogin | null) => void,
	open: (url: string) => Promise<void>
) {
	let login: CodexLogin | null = null;
	let attempt: Attempt | undefined;
	function become(next: CodexLogin | null) {
		login = next;
		changed(next);
	}
	return {
		current: () => login,
		start(program: string | undefined) {
			if (login?.status === 'waiting') return;
			if (!program) throw new Error('Geordi could not find Codex. Install it, or set its path.');
			const started = signIn(program, open);
			attempt = started;
			become({ status: 'waiting', id: randomUUID() });
			void started.done.then((outcome) => {
				attempt = undefined;
				const at = Date.now();
				if (outcome.success) become({ status: 'succeeded', at });
				else become(outcome.error === null ? null : { status: 'failed', at, error: outcome.error });
			});
		},
		/** Gives up the login `id`; a later one, started since the person looked, goes on. */
		cancel(id: string) {
			if (login?.status === 'waiting' && login.id === id) attempt?.cancel();
		}
	};
}
