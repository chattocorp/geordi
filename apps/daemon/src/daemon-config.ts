import { homedir } from 'node:os';
import { join } from 'node:path';

const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]']);

/** Validate both endpoints before claiming the session directory or starting any agents. */
export function daemonConfig(env: NodeJS.ProcessEnv) {
	const forgeUrl = new URL(env.GEORDI_FORGE_URL || 'ws://127.0.0.1:7700');
	const api = new URL('/mcp', env.GEORDI_FORGE_HTTP_URL || 'http://127.0.0.1:3000');
	// Both connections carry secrets. Only local traffic may be unencrypted.
	for (const [url, secure] of [
		[forgeUrl, 'wss:'],
		[api, 'https:']
	] as const)
		if (url.protocol !== secure && !LOOPBACK.has(url.hostname))
			throw new Error(`Refusing unencrypted connection to ${url.host}; use ${secure}//`);

	const home = join(homedir(), '.geordi');
	return {
		forgeUrl,
		apiUrl: api.href,
		worktreesDir: env.GEORDI_WORKTREES_DIR || join(home, 'worktrees'),
		sessionsDir: env.GEORDI_SESSIONS_DIR || join(home, 'sessions'),
		tokenFile: env.GEORDI_DAEMON_TOKEN_FILE || join(home, 'daemon-token'),
		approvalsFile: env.GEORDI_RUN_APPROVALS_FILE || join(home, 'run-approvals.json'),
		portsFile: env.GEORDI_PORTS_FILE || join(home, 'ports.json'),
		range: env.GEORDI_PORT_RANGE
	};
}
