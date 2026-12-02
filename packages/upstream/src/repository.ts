import {
	ForgeApiError,
	RateLimitedError,
	type Cursor,
	type ForgeProvider,
	type Thread,
	type ThreadQuery
} from 'forges';
import type { ForgeDiagnostic, RepoOrigin } from '@geordi/protocol';
import { forges } from './registry.ts';
import { summarise } from './pulls.ts';
import { hostOf, withoutCredentials } from './urls.ts';

type Repo = Parameters<ForgeProvider['threads']['list']>[0];

/** Why an item is on a repository's home page, where it is there for someone in particular. */
export type Why =
	| 'review-requested'
	| 'checks-failing'
	| 'changes-requested'
	| 'conflicts'
	| 'assigned'
	| 'ready'
	| 'checks-running'
	| 'awaiting-review';

/** An issue or pull request, as a repository's pages list it. */
export type RepositoryItem = {
	kind: 'pull' | 'issue';
	number: string;
	title: string;
	url: string;
	state: 'open' | 'closed' | 'merged';
	draft: boolean;
	author?: string;
	createdAt?: string;
	updatedAt?: string;
	why?: Why;
};

/**
 * What a repository's home page shows: what needs the signed-in person (`viewer`), what
 * waits on others, their drafts, and the newest issues. Without a viewer (no credentials),
 * nothing is anyone's: the open pull requests are listed instead (`openPulls`).
 */
export type RepositoryOverview = {
	viewer: string | null;
	/** The repository's own page on the forge, and the forge's kind (`github`, …). */
	webUrl: string | null;
	forge: string;
	needsYou: RepositoryItem[];
	waiting: RepositoryItem[];
	drafts: RepositoryItem[];
	openPulls: RepositoryItem[];
	newIssues: RepositoryItem[];
};

const NO_FORGE = 'This repository has no origin on a forge Geordi knows.';
/** How many of the newest issues the home page shows. */
const NEW_ISSUES = 5;
/** How many open pull requests are gone through: almost every repository has fewer. */
const OPEN_PULLS = 100;
/** The order of what needs someone: what others wait on first. */
const URGENCY: Why[] = [
	'review-requested',
	'changes-requested',
	'checks-failing',
	'conflicts',
	'assigned',
	'ready'
];

async function located(remote: string) {
	const found = (await forges()).parseUrl(remote);
	if (!found) throw new Error(NO_FORGE);
	if (!found.provider.can('threads.list'))
		throw new Error('This forge cannot list issues and pull requests.');
	return found;
}

/** Who the forge knows us as: asked once in a while, since it hardly changes. */
const viewers = new Map<ForgeProvider, { at: number; login: Promise<string | null> }>();
const VIEWER_MS = 10 * 60_000;

function viewerOf(provider: ForgeProvider): Promise<string | null> {
	if (provider.authKind === 'anonymous' || !provider.can('users.me')) return Promise.resolve(null);
	const known = viewers.get(provider);
	if (known && Date.now() - known.at < VIEWER_MS) return known.login;
	const login = provider.users.me().then(
		(me) => me.login ?? null,
		() => null
	);
	viewers.set(provider, { at: Date.now(), login });
	return login;
}

const same = (a: string | undefined, b: string) => a?.toLowerCase() === b.toLowerCase();

function itemOf(provider: ForgeProvider, thread: Thread, why?: Why): RepositoryItem | null {
	const url = thread.url || provider.urlFor({ thread: thread.ref });
	if (!url || !/^https?:\/\//i.test(url)) return null;
	return {
		kind: thread.ref.kind === 'pull_request' ? 'pull' : 'issue',
		number: thread.ref.number,
		title: thread.title,
		url,
		state: thread.state === 'merged' ? 'merged' : thread.state === 'closed' ? 'closed' : 'open',
		draft: thread.isDraft,
		author: thread.author?.login,
		createdAt: thread.createdAt?.toISOString(),
		updatedAt: thread.updatedAt?.toISOString(),
		...(why && { why })
	};
}

/** A page of threads of one kind, leaving out what some forges list among issues. */
async function listOf(
	provider: ForgeProvider,
	repo: Repo,
	kind: 'issue' | 'pull_request',
	query: Omit<ThreadQuery, 'kind'>
) {
	const page = await provider.threads.list(repo, { ...query, kind }).page();
	return { ...page, items: page.items.filter((thread) => thread.ref.kind === kind) };
}

/**
 * Where an open pull request of the viewer's own stands: what needs them (it failed, was
 * sent back, conflicts, or can be merged) or what they wait for.
 */
function whyOfOwn(thread: Thread): Why {
	const pull = summarise(thread);
	if (pull.review === 'changes_requested') return 'changes-requested';
	if (pull.checks?.state === 'failure') return 'checks-failing';
	if (pull.conflicts) return 'conflicts';
	if (pull.checks?.state === 'pending') return 'checks-running';
	if (pull.review === 'pending') return 'awaiting-review';
	return 'ready';
}

/**
 * A repository's home page, read from the forge its `origin` is on: its open pull requests
 * (one listing, and the viewer's own read in full for their reviews and conflicts), the
 * issues assigned to the viewer and the newest ones.
 */
export async function repositoryOverview(remote: string): Promise<RepositoryOverview> {
	const { provider, repo } = await located(remote);
	const viewer = await viewerOf(provider);
	const [pulls, newest, assigned] = await Promise.all([
		listOf(provider, repo, 'pull_request', {
			state: 'open',
			sort: 'updated',
			direction: 'desc',
			perPage: OPEN_PULLS
		}),
		// some forges list pull requests among issues: ask for enough to leave a few
		listOf(provider, repo, 'issue', {
			state: 'open',
			sort: 'created',
			direction: 'desc',
			perPage: 6 * NEW_ISSUES
		}),
		viewer
			? listOf(provider, repo, 'issue', { state: 'open', assignee: viewer, perPage: 50 })
			: null
	]);
	const open = pulls.items.filter((thread) => thread.state === 'open');
	const item = (thread: Thread, why?: Why) => {
		const found = itemOf(provider, thread, why);
		return found ? [found] : [];
	};

	const webUrl = provider.urlFor({ repo }) ?? null;
	const overview: RepositoryOverview = {
		viewer,
		webUrl: webUrl && /^https?:\/\//i.test(webUrl) ? webUrl : null,
		forge: provider.forge,
		needsYou: [],
		waiting: [],
		drafts: [],
		openPulls: [],
		newIssues: []
	};
	const assignedNumbers = new Set(assigned?.items.map((thread) => thread.ref.number));
	overview.newIssues = newest.items
		.filter((thread) => thread.state === 'open' && !assignedNumbers.has(thread.ref.number))
		.slice(0, NEW_ISSUES)
		.flatMap((thread) => item(thread));
	if (!viewer) {
		overview.openPulls = open.slice(0, 10).flatMap((thread) => item(thread));
		return overview;
	}

	const own = open.filter((thread) => same(thread.author?.login, viewer));
	// Reviews and conflicts come only with a pull request read in full: the viewer's own ones.
	const ready = own.filter((thread) => !thread.isDraft);
	const details =
		ready.length && provider.can('threads.getMany')
			? await provider.threads.getMany(ready.map((thread) => thread.ref))
			: [];
	const full = new Map(
		details.flatMap((result) => (result.ok ? [[result.thread.ref.number, result.thread]] : []))
	);
	for (const thread of own) {
		if (thread.isDraft) {
			overview.drafts.push(...item(thread));
			continue;
		}
		const why = whyOfOwn(full.get(thread.ref.number) ?? thread);
		const waits = why === 'checks-running' || why === 'awaiting-review';
		(waits ? overview.waiting : overview.needsYou).push(...item(thread, why));
	}
	for (const thread of open) {
		if (same(thread.author?.login, viewer) || thread.isDraft) continue;
		const asked = thread.reviewers.some(
			(reviewer) =>
				!reviewer.isTeam && reviewer.state === 'pending' && same(reviewer.actor.login, viewer)
		);
		if (asked) overview.needsYou.push(...item(thread, 'review-requested'));
	}
	for (const thread of assigned?.items ?? [])
		if (thread.state === 'open') overview.needsYou.push(...item(thread, 'assigned'));
	overview.needsYou.sort((a, b) => URGENCY.indexOf(a.why!) - URGENCY.indexOf(b.why!));
	return overview;
}

/** What the lists of a repository's pull requests or issues can be narrowed to. */
export type ListFilter = 'open' | 'yours' | 'closed';
export type RepositoryList = { items: RepositoryItem[]; next?: string };

// A forge's cursor can hold request URLs: only one this forge issued is followed, by its token.
const pages = new Map<string, { key: string; cursor: Cursor }>();
const PAGE_SIZE = 30;
/** How many of the forge's pages one page of ours may take. */
const READ_ON = 3;
/** The most a forge gives in one page (GitHub's limit). */
const MAX_PER_PAGE = 100;

/** A list's first page is shown from what was read this long ago, and read again meanwhile. */
const FIRST_FRESH_MS = 30_000;
/** Older than this, it is not shown: the list is read before it is shown. */
const FIRST_KEEP_MS = 10 * 60_000;
const firstPages = new Map<string, { at: number; read: Promise<RepositoryList> }>();
const readingFirst = new Map<string, Promise<RepositoryList>>();

/**
 * A page of a repository's pull requests or issues, the most recently updated first. `after`
 * is the token of the page before, as the last page gave it. A first page that was read
 * not long ago (`warmLists`) is answered at once, and read again for the next time.
 */
export function repositoryList(
	remote: string,
	kind: 'pull' | 'issue',
	filter: ListFilter,
	after?: string
): Promise<RepositoryList> {
	if (after) return readList(remote, kind, filter, after);
	const key = JSON.stringify([remote, kind, filter]);
	const known = firstPages.get(key);
	const age = known ? Date.now() - known.at : Infinity;
	if (known && age < FIRST_KEEP_MS) {
		if (age >= FIRST_FRESH_MS) void readFirst(key, remote, kind, filter).catch(() => {});
		return known.read;
	}
	return readFirst(key, remote, kind, filter);
}

function readFirst(key: string, remote: string, kind: 'pull' | 'issue', filter: ListFilter) {
	const reading = readingFirst.get(key);
	if (reading) return reading;
	const read = readList(remote, kind, filter);
	readingFirst.set(key, read);
	read.then(
		() => firstPages.set(key, { at: Date.now(), read }),
		() => {}
	);
	void read.finally(() => readingFirst.delete(key)).catch(() => {});
	return read;
}

/** Reads the first page of a repository's open pull requests and issues, for when someone looks. */
export function warmLists(remote: string) {
	for (const kind of ['pull', 'issue'] as const)
		void repositoryList(remote, kind, 'open').catch(() => {});
}

async function readList(
	remote: string,
	kind: 'pull' | 'issue',
	filter: ListFilter,
	after?: string
): Promise<RepositoryList> {
	const { provider, repo } = await located(remote);
	const key = JSON.stringify([remote, kind, filter]);
	const saved = after ? pages.get(after) : undefined;
	if (after && saved?.key !== key) throw new Error('This list has changed. Open it again.');
	const viewer = filter === 'yours' ? await viewerOf(provider) : null;
	if (filter === 'yours' && !viewer)
		throw new Error('Sign in to the forge to see what is yours (FORGES_* or the GitHub CLI).');
	// Where the forge lists pull requests among issues, a page of issues can come back almost
	// empty: read on, a few pages at most, until there is a page's worth.
	const threads: Thread[] = [];
	let cursor = saved?.cursor;
	for (let read = 0; read < READ_ON && threads.length < PAGE_SIZE; read++) {
		const page = await listOf(provider, repo, kind === 'pull' ? 'pull_request' : 'issue', {
			state: filter === 'closed' ? 'closed' : 'open',
			sort: 'updated',
			direction: 'desc',
			// what is left of a page of issues can be little: ask for as many as there may be
			perPage: kind === 'issue' ? MAX_PER_PAGE : PAGE_SIZE,
			...(viewer && (kind === 'pull' ? { author: viewer } : { assignee: viewer })),
			...(cursor && { cursor })
		});
		threads.push(...page.items);
		cursor = page.cursor;
		if (!cursor) break;
	}
	let next: string | undefined;
	if (cursor) {
		next = crypto.randomUUID();
		pages.set(next, { key, cursor });
		if (pages.size > 512) pages.delete(pages.keys().next().value!);
	}
	return { items: threads.flatMap((thread) => itemOf(provider, thread) ?? []), next };
}

/**
 * Whether a repository can be read on the forge its `origin` is on, through the same
 * registry everything else uses. Says only what it found: never credentials, nor the
 * forge's error text.
 */
export async function checkForge(origin: RepoOrigin): Promise<ForgeDiagnostic> {
	const remote = origin.url;
	if (origin.problem) return { status: 'problem', summary: origin.problem };
	if (!remote) return { status: 'none', summary: 'No origin remote' };
	const shown = withoutCredentials(remote);
	const host = hostOf(remote);
	if (!host) return { status: 'none', summary: 'Origin is not on a forge', origin: shown };

	let found;
	try {
		found = (await forges()).parseUrl(remote);
	} catch {
		return {
			status: 'problem',
			summary: 'Could not load the forge configuration',
			setup: true,
			origin: shown
		};
	}
	if (!found)
		return {
			status: 'problem',
			summary: `No forge set up for ${host}`,
			setup: true,
			origin: shown
		};

	const { provider, repo } = found;
	const known = {
		origin: shown,
		forge: provider.forge,
		access: provider.authKind === 'anonymous' ? 'anonymous' : 'credentials'
	} as const;
	try {
		await provider.repos.get(repo, { signal: AbortSignal.timeout(8000) });
		const access = known.access === 'anonymous' ? 'anonymous' : 'signed in';
		return { status: 'ok', summary: `${host} · ${access}`, ...known };
	} catch (error) {
		const problem = (summary: string, setup = true): ForgeDiagnostic => ({
			status: 'problem',
			summary,
			setup,
			...known
		});
		if (error instanceof RateLimitedError)
			return problem(`${host} is rate limiting; try again later`, false);
		if (!(error instanceof ForgeApiError)) return problem(`Could not reach ${host}`);
		if (error.status === 401 || error.status === 403) return problem(`${host} denied access`);
		if (error.status === 404) return problem(`${host} does not show this repository to Geordi`);
		return problem(`${host} answered HTTP ${error.status}`, false);
	}
}
