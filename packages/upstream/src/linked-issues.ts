import type { ForgeProvider } from 'forges';
import { readsTogether } from './find-pull.ts';
import { itemOf, type RepositoryItem } from './items.ts';
import { concernsOne, readTogether } from './pull-batch.ts';
import { forges, limits } from './registry.ts';

/** An issue's or pull request's page, as its forge writes the address. */
export type ItemAddress = {
	kind: RepositoryItem['kind'];
	number: string;
	/** Without what may follow it: a comment, a tab, a query. */
	url: string;
	/** The address of its repository's page. */
	repoUrl: string;
};

/** The largest number GitHub's GraphQL API takes. One it refuses fails everything asked with it. */
const MAX_NUMBER = 2 ** 31 - 1;

/** An issue's number as its forge writes it; `null` if it can be none (`new`, `1e2`). */
function numberOf(provider: ForgeProvider, number: string | undefined) {
	// Gitee names issues with letters, like I6ABC1.
	if (provider.forge === 'gitee' && /^(?=.*\d)(?=.*[a-z])[a-z\d]+$/i.test(number ?? ''))
		return number!.toUpperCase();
	if (!/^\d+$/.test(number ?? '')) return null;
	const value = Number(number);
	return value > 0 && value <= MAX_NUMBER ? String(value) : null;
}

/** What a URL of an issue or pull request leads to; `null` for anything else, or on a forge we don't know. */
export async function itemAddress(url: string): Promise<ItemAddress | null> {
	if (!/^https?:\/\//i.test(url)) return null;
	const found = (await forges()).parseUrl(url);
	const thread = found?.thread;
	if (!thread || (thread.kind !== 'issue' && thread.kind !== 'pull_request')) return null;
	const { provider, repo } = found;
	const number = numberOf(provider, thread.number);
	if (!number) return null;
	const canonical = provider.urlFor({ thread: { ...thread, number } });
	const repoUrl = provider.urlFor({ repo });
	if (!canonical || !repoUrl) return null;
	return {
		kind: thread.kind === 'issue' ? 'issue' : 'pull',
		number,
		url: canonical,
		repoUrl
	};
}

/** An issue as last read. */
export type LookedUpIssue = {
	/** `null` if there is none to read at its address. */
	issue: { title: string; state: 'open' | 'closed' } | null;
	/** There is a pull request by that number: GitHub finds one at an issue's address, too. */
	pull?: true;
	/** How soon to ask again. */
	refreshAfterMs: number;
	/** The same, once something happened that may have closed it. */
	staleAfterMs: number;
};

/** How much may be asked of a forge about issues, which share its limits with everything else. */
export type IssueBudget = { host: string; atOnce: number; perHour: number };

const REFRESH_MS = 10 * 60_000;
const STALE_MS = 60_000;
/** Without credentials there are few requests (60 an hour on GitHub), and each issue costs one. */
const ANONYMOUS_REFRESH_MS = 60 * 60_000;
const ANONYMOUS_PER_HOUR = 20;
/** Where each issue is a request of its own: a quarter of what a host is sent at a time. */
const ALONE_AT_ONCE = 2;

const hostOf = (provider: ForgeProvider) => new URL(provider.baseUrl).host;

/** What reading the issue at `url` counts towards. */
export async function issueBudget(url: string): Promise<IssueBudget> {
	const provider = (await forges()).parseUrl(url)?.provider;
	if (!provider) return { host: '', atOnce: Infinity, perHour: Infinity };
	return {
		host: hostOf(provider),
		atOnce: readsTogether(provider) ? Infinity : ALONE_AT_ONCE,
		perHour: provider.authKind === 'anonymous' ? ANONYMOUS_PER_HOUR : Infinity
	};
}

/**
 * An issue's title and state, by its address. Reads that arrive together share a request
 * where the forge can answer for several. Rejects if the forge could not be asked.
 */
export async function lookUpIssue(url: string): Promise<LookedUpIssue> {
	const found = (await forges()).parseUrl(url);
	const number = found && numberOf(found.provider, found.thread?.number);
	if (!found || !number)
		return { issue: null, refreshAfterMs: REFRESH_MS, staleAfterMs: REFRESH_MS };
	const { provider, repo } = found;
	const next =
		provider.authKind === 'anonymous'
			? { refreshAfterMs: ANONYMOUS_REFRESH_MS, staleAfterMs: ANONYMOUS_REFRESH_MS }
			: { refreshAfterMs: REFRESH_MS, staleAfterMs: STALE_MS };
	const { forge, instance } = repo;
	const ref = { forge, instance, repo, kind: 'issue', number } as const;
	const thread = await limits.read(hostOf(provider), () =>
		readsTogether(provider)
			? readTogether(provider, ref)
			: provider.threads.get(ref).catch((error) => {
					if (concernsOne(error)) return null;
					throw error;
				})
	);
	const item = thread && itemOf(provider, thread);
	if (item?.kind === 'pull') return { issue: null, pull: true, ...next };
	if (!item) return { issue: null, ...next };
	const { title, state } = item;
	return { issue: { title, state: state === 'open' ? 'open' : 'closed' }, ...next };
}
