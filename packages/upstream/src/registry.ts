import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createForges, github, type Forges } from 'forges';
import { providersFromEnv } from 'forges/env';
import { createRateLimits } from './rate-limit.ts';
import { hostOf } from './urls.ts';

/** The token the GitHub CLI last gave us: good until it says otherwise. */
let lastToken: string | null = null;

/**
 * The token the GitHub CLI is signed in with; `null` if it is not installed or signed in.
 * A CLI that does not answer in time says nothing about that: then the last token stands,
 * and `unsure` says to ask again soon.
 */
async function ghToken(): Promise<{ token: string | null; unsure?: boolean }> {
	try {
		const { stdout } = await promisify(execFile)('gh', ['auth', 'token'], {
			timeout: 5000,
			killSignal: 'SIGKILL'
		});
		lastToken = stdout.trim() || null;
	} catch (error) {
		if ((error as { killed?: boolean }).killed) {
			console.warn(
				`[upstream] The GitHub CLI did not answer in time; asking GitHub ${lastToken ? 'with its last token' : 'anonymously'} for now`
			);
			return { token: lastToken, unsure: true };
		}
		lastToken = null;
	}
	return { token: lastToken };
}

/** Every request to a forge goes through this, so that its rate limits pause our reads. */
export const limits = createRateLimits();

let registry: { value: Promise<Forges>; until: number } | undefined;
/** How long credentials are trusted: signing in to the GitHub CLI should not take a restart to notice. */
const CREDENTIALS_MS = 10 * 60_000;
/** How soon to ask the GitHub CLI again when it did not answer. */
const UNSURE_MS = 30_000;

/**
 * The forges we can talk to: every one configured through `FORGES_*` environment variables
 * (see https://forges.link/reference/environment-variables), plus github.com, signed in as
 * the GitHub CLI is, or anonymously (public repositories only).
 */
export function forges() {
	if (registry && Date.now() < registry.until) return registry.value;
	const loading = loadForges();
	const value = loading.then((loaded) => loaded.forges);
	const entry = { value, until: Date.now() + CREDENTIALS_MS };
	registry = entry;
	loading.then(
		({ unsure }) => {
			if (unsure) entry.until = Date.now() + UNSURE_MS;
		},
		() => {
			if (registry === entry) registry = undefined;
		}
	);
	return value;
}

/** The host of a remote on a forge we have no provider for: no pull requests until one is configured. */
export async function unknownForge(remote: string): Promise<string | null> {
	const host = hostOf(remote);
	return host && !(await forges()).parseUrl(remote) ? host : null;
}

/** The address of a repository's page, where its `remote` is on a forge we know. */
export async function repositoryUrl(remote: string): Promise<string | null> {
	const found = (await forges()).parseUrl(remote);
	return found?.provider.urlFor({ repo: found.repo }) ?? null;
}

async function loadForges() {
	let unsure = false;
	const providers = providersFromEnv(process.env, { fetch: limits.fetch }).flatMap(
		(set) => set.provider ?? []
	);

	if (!providers.some((p) => p.forge === 'github' && p.instance === 'github.com')) {
		const signedIn = await ghToken();
		const { token } = signedIn;
		unsure = !!signedIn.unsure;
		const provider = github({
			fetch: limits.fetch,
			...(token && { auth: { type: 'token', token } as const })
		});
		providers.push(provider);
	}
	return { forges: createForges(providers), unsure };
}
