import { execFile } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { promisify } from 'node:util';

const run = promisify(execFile);

const IMAGE = 'codeberg.org/forgejo/forgejo:15.0.15';
const PASSWORD = 'only-for-this-test';

export type Forgejo = Awaited<ReturnType<typeof startForgejo>>;

/** Starts an empty Forgejo in a container of its own, gone again after `stop`. */
export async function startForgejo() {
	// the second of the workspace's spare ports: the website's tests have the first
	const port = Number(process.env.GEORDI_PORT ?? 33000) + 1;
	const url = `http://127.0.0.1:${port}`;
	const settings = {
		security__INSTALL_LOCK: 'true',
		database__DB_TYPE: 'sqlite3',
		server__ROOT_URL: `${url}/`,
		log__LEVEL: 'error'
	};
	const container = `geordi-test-forgejo-${port}`;
	const stop = () => run('docker', ['rm', '--force', '--volumes', container]);
	// one left behind by a run that was killed
	await stop();
	await run('docker', [
		...['run', '--detach', '--rm', '--name', container, '--publish', `127.0.0.1:${port}:3000`],
		...Object.entries(settings).flatMap(([name, value]) => ['--env', `FORGEJO__${name}=${value}`]),
		IMAGE
	]);
	try {
		for (let tries = 0; ; tries++) {
			const up = await fetch(`${url}/api/healthz`).catch(() => null);
			if (up?.ok) break;
			if (tries === 120) throw new Error('Forgejo did not start');
			await sleep(500);
		}
	} catch (error) {
		await stop();
		throw error;
	}

	const admin = (...args: string[]) =>
		run('docker', ['exec', '--user', 'git', container, 'forgejo', 'admin', 'user', ...args]);

	/** Creates a user, and answers with a function that calls the API as them. */
	async function user(name: string) {
		const email = `${name}@example.invalid`;
		await admin(
			...['create', '--username', name, '--password', PASSWORD, '--email', email],
			'--must-change-password=false'
		);
		const token = await admin(
			...['generate-access-token', '--username', name, '--scopes', 'all', '--raw']
		);
		const secret = token.stdout.trim();
		async function api<T = unknown>(method: string, path: string, body?: unknown): Promise<T> {
			const response = await fetch(`${url}/api/v1${path}`, {
				method,
				headers: { authorization: `token ${secret}`, 'content-type': 'application/json' },
				...(body !== undefined && { body: JSON.stringify(body) })
			});
			const text = await response.text();
			if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${text}`);
			return (text ? JSON.parse(text) : null) as T;
		}
		return { name, token: secret, api };
	}

	return { url, stop, user };
}
