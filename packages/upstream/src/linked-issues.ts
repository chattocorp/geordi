import { readThread } from './find-pull.ts';
import { itemOf, type RepositoryItem } from './items.ts';
import { concernsOne } from './pull-batch.ts';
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

/** What a URL of an issue or pull request leads to; `null` for anything else, or on a forge we don't know. */
export async function itemAddress(url: string): Promise<ItemAddress | null> {
	if (!/^https?:\/\//i.test(url)) return null;
	const found = (await forges()).parseUrl(url);
	const thread = found?.thread;
	// `/issues/new` is a page, not an issue. Some forges have letters in an issue's number.
	const number = thread?.number;
	if (!thread || !number || !/^(?=.*\d)[\w-]+$/.test(number)) return null;
	if (thread.kind !== 'issue' && thread.kind !== 'pull_request') return null;
	const { provider, repo } = found;
	const canonical = provider.urlFor({ thread });
	const repoUrl = provider.urlFor({ repo });
	if (!canonical || !repoUrl) return null;
	return {
		kind: thread.kind === 'issue' ? 'issue' : 'pull',
		number,
		url: canonical,
		repoUrl
	};
}

/** An issue as last read; `null` if there is none to read at its address. */
export type LookedUpIssue = {
	issue: { title: string; state: 'open' | 'closed' } | null;
	/** How soon to ask again. */
	refreshAfterMs: number;
};

const REFRESH_MS = 10 * 60_000;
/** Without credentials there are few requests, and each issue costs one. */
const ANONYMOUS_REFRESH_MS = 60 * 60_000;

/**
 * An issue's title and state, by its address. Reads that arrive together share a request
 * where the forge can answer for several. Rejects if the forge could not be asked.
 */
export async function lookUpIssue(url: string): Promise<LookedUpIssue> {
	const found = (await forges()).parseUrl(url);
	const number = found?.thread?.number;
	if (!found || !number) return { issue: null, refreshAfterMs: REFRESH_MS };
	const { provider, repo } = found;
	const refreshAfterMs = provider.authKind === 'anonymous' ? ANONYMOUS_REFRESH_MS : REFRESH_MS;
	const item = await limits.read(new URL(provider.baseUrl).host, () =>
		readThread(provider, {
			forge: repo.forge,
			instance: repo.instance,
			repo,
			kind: 'issue',
			number
		}).then(
			(thread) => itemOf(provider, thread),
			(error) => {
				if (concernsOne(error)) return null;
				throw error;
			}
		)
	);
	// GitHub answers for a pull request by the number of an issue, too.
	if (item?.kind !== 'issue') return { issue: null, refreshAfterMs };
	const { title, state } = item;
	return { issue: { title, state: state === 'open' ? 'open' : 'closed' }, refreshAfterMs };
}
