import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createForges, github, type Forges } from 'forges';
import { providersFromEnv } from 'forges/env';
import { createRateLimits } from './rate-limit.ts';

/** The token the GitHub CLI is signed in with, if it is installed and signed in. */
async function ghToken(): Promise<string | null> {
	try {
		const { stdout } = await promisify(execFile)('gh', ['auth', 'token'], {
			timeout: 5000,
			killSignal: 'SIGKILL'
		});
		const token = stdout.trim();
		return token || null;
	} catch {
		return null;
	}
}

/** Every request to a forge goes through this, so that its rate limits pause our reads. */
export const limits = createRateLimits();

let registry: { value: Promise<Forges>; at: number } | undefined;
/** How long credentials are trusted: signing in to the GitHub CLI should not take a restart to notice. */
const CREDENTIALS_MS = 10 * 60_000;

/**
 * The forges we can talk to: every one configured through `FORGES_*` environment variables
 * (see https://forges.link/reference/environment-variables), plus github.com, signed in as
 * the GitHub CLI is, or anonymously (public repositories only).
 */
export function forges() {
	if (registry && Date.now() - registry.at < CREDENTIALS_MS) return registry.value;
	const value = loadForges();
	registry = { value, at: Date.now() };
	void value.catch(() => {
		if (registry?.value === value) registry = undefined;
	});
	return value;
}

async function loadForges() {
	const providers = providersFromEnv(process.env, { fetch: limits.fetch }).flatMap(
		(set) => set.provider ?? []
	);

	if (!providers.some((p) => p.forge === 'github' && p.instance === 'github.com')) {
		const token = await ghToken();
		const provider = github({
			fetch: limits.fetch,
			...(token && { auth: { type: 'token', token } as const })
		});
		providers.push(provider);
	}
	return createForges(providers);
}
