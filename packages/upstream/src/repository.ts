import {
	ForgeApiError,
	RateLimitedError,
	type Cursor,
	type ForgeProvider,
	type Thread,
	type ThreadQuery
} from 'forges';
import type { ForgeDiagnostic, RepoOrigin } from '@geordi/protocol';
import { createReadAhead } from './ahead.ts';
import { forges } from './registry.ts';
import { summarise } from './pulls.ts';
import { hostOf, withoutCredentials } from './urls.ts';
import { itemOf, type RepositoryItem, type Why } from './items.ts';
import { repositoryMilestones } from './milestones.ts';

export type { RepositoryItem, Why } from './items.ts';

type Repo = Parameters<ForgeProvider['threads']['list']>[0];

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
	/** How many milestones the repository has, open and closed. */
	milestones: number;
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
	if (pull.checks?.state === 'unknown') return 'checks-unknown';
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
	const [pulls, newest, assigned, milestones] = await Promise.all([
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
			: null,
		// whether there are any to browse; read ahead for the Milestones tab, and never a reason to fail
		repositoryMilestones(remote).catch(() => [])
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
		milestones: milestones.length,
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
	const others = open.filter((thread) => !own.includes(thread) && !thread.isDraft);
	/** Where the viewer stands as a reviewer, if they are one. */
	const reviewOf = (thread: Thread) =>
		thread.reviewers.find(({ isTeam, actor }) => !isTeam && same(actor.login, viewer));
	// Reviews and conflicts come only with a pull request read in full: the viewer's own ones,
	// and those that asked for their review but whose listing cannot say if it was given (Forgejo).
	const unsure = (thread: Thread) => {
		const review = reviewOf(thread);
		return review?.state === 'unknown' && review.stateRaw === 'requested';
	};
	const wanted = [...own.filter((thread) => !thread.isDraft), ...others.filter(unsure)];
	const details =
		wanted.length && provider.can('threads.getMany')
			? await provider.threads.getMany(wanted.map((thread) => thread.ref))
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
		const waits = why === 'checks-running' || why === 'checks-unknown' || why === 'awaiting-review';
		(waits ? overview.waiting : overview.needsYou).push(...item(thread, why));
	}
	for (const thread of others) {
		const known = (unsure(thread) && full.get(thread.ref.number)) || thread;
		if (reviewOf(known)?.state === 'pending')
			overview.needsYou.push(...item(thread, 'review-requested'));
	}
	for (const thread of assigned?.items ?? [])
		if (thread.state === 'open') overview.needsYou.push(...item(thread, 'assigned'));
	overview.needsYou.sort((a, b) => URGENCY.indexOf(a.why!) - URGENCY.indexOf(b.why!));
	return overview;
}

/** What the lists of a repository's pull requests or issues can be narrowed to. */
export type ListFilter = 'open' | 'yours' | 'closed';
/**
 * A list of a repository's pull requests or issues. What is open (or yours) comes whole, to
 * be filtered where it is shown; `truncated` where there were more than `ALL` of them. What
 * is closed comes a page at a time: `next` is the token of the next page.
 */
export type RepositoryList = { items: RepositoryItem[]; next?: string; truncated?: boolean };

// A forge's cursor can hold request URLs: only one this forge issued is followed, by its token.
const pages = new Map<string, { key: string; cursor: Cursor }>();
const PAGE_SIZE = 30;
/** How many of the forge's pages one page of ours may take. */
const READ_ON = 3;
/** The most open items read whole: almost no repository has more open at once. */
const ALL = 1000;
/** The most a forge gives in one page (GitHub's limit). */
const MAX_PER_PAGE = 100;

const firstPages = createReadAhead<RepositoryList>();

/**
 * A repository's pull requests or issues, the most recently updated first: all that are open
 * (or yours), or a page of those that are closed. `after` is the token of the page before,
 * as the last page gave it; `search` looks among the closed ones through the forge's search.
 * A list that was read not long ago (`warmLists`) is answered at once, and read again for
 * the next time.
 */
export function repositoryList(
	remote: string,
	kind: 'pull' | 'issue',
	filter: ListFilter,
	after?: string,
	search?: string,
	options?: Parameters<typeof firstPages>[2]
): Promise<RepositoryList> {
	if (filter === 'closed' && search?.trim()) return searchClosed(remote, kind, search, after);
	if (after) return readList(remote, kind, filter, after);
	return firstPages(
		JSON.stringify([remote, kind, filter]),
		() => readList(remote, kind, filter),
		options
	);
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
	// What is open is read whole, to be filtered where it is shown. What is closed is read a
	// page at a time; where the forge lists pull requests among issues, a page of issues can
	// come back almost empty: read on, a few pages at most, until there is a page's worth.
	const whole = filter !== 'closed';
	const threads: Thread[] = [];
	let cursor = saved?.cursor;
	for (
		let read = 0;
		whole ? threads.length < ALL : read < READ_ON && threads.length < PAGE_SIZE;
		read++
	) {
		const page = await listOf(provider, repo, kind === 'pull' ? 'pull_request' : 'issue', {
			state: whole ? 'open' : 'closed',
			sort: 'updated',
			direction: 'desc',
			// what is left of a page of issues can be little: ask for as many as there may be
			perPage: whole || kind === 'issue' ? MAX_PER_PAGE : PAGE_SIZE,
			...(viewer && (kind === 'pull' ? { author: viewer } : { assignee: viewer })),
			...(cursor && { cursor })
		});
		threads.push(...page.items);
		cursor = page.cursor;
		if (!cursor) break;
	}
	const items = threads.flatMap((thread) => itemOf(provider, thread) ?? []);
	if (whole) return { items, ...(cursor && { truncated: true }) };
	let next: string | undefined;
	if (cursor) {
		next = crypto.randomUUID();
		pages.set(next, { key, cursor });
		if (pages.size > 512) pages.delete(pages.keys().next().value!);
	}
	return { items, next };
}

/**
 * Closed pull requests or issues that the forge's search finds for `text`, the best first,
 * a page at a time. A forge without search is read as a plain list, which the caller
 * filters by what it shows.
 */
async function searchClosed(
	remote: string,
	kind: 'pull' | 'issue',
	text: string,
	after?: string
): Promise<RepositoryList> {
	const { provider, repo } = await located(remote);
	if (!provider.can('search.threads')) return readList(remote, kind, 'closed', after);
	const key = JSON.stringify([remote, kind, 'closed', text]);
	const saved = after ? pages.get(after) : undefined;
	if (after && saved?.key !== key) throw new Error('This search has changed. Search again.');
	const threadKind = kind === 'pull' ? 'pull_request' : 'issue';
	const page = await provider.search
		.threads({
			repo,
			kind: threadKind,
			state: 'closed',
			text: text.trim(),
			perPage: PAGE_SIZE,
			...(saved && { cursor: saved.cursor })
		})
		.page();
	let next: string | undefined;
	if (page.cursor) {
		next = crypto.randomUUID();
		pages.set(next, { key, cursor: page.cursor });
		if (pages.size > 512) pages.delete(pages.keys().next().value!);
	}
	const items = page.items
		.filter((thread) => thread.ref.kind === threadKind)
		.flatMap((thread) => itemOf(provider, thread) ?? []);
	return { items, next };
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

/** Issue and pull request suggestions (or only of one `kind`), including closed work by number. */
export async function referenceItems(
	remote: string,
	text: string,
	kind?: RepositoryItem['kind']
): Promise<RepositoryItem[]> {
	const { provider, repo } = await located(remote);
	const kinds = kind ? [kind] : (['issue', 'pull'] as const);
	const threadKind = (each: RepositoryItem['kind']) =>
		each === 'pull' ? ('pull_request' as const) : ('issue' as const);
	const ofKind = (item: RepositoryItem) => !kind || item.kind === kind;
	if (/^\d{1,10}$/.test(text)) {
		// Some forges number issues and pulls separately.
		const results = await Promise.allSettled(
			kinds.map((each) =>
				provider.threads.get({
					forge: repo.forge,
					instance: repo.instance,
					repo,
					kind: threadKind(each),
					number: text
				})
			)
		);
		return results
			.flatMap((result) =>
				result.status === 'fulfilled' ? (itemOf(provider, result.value) ?? []) : []
			)
			.filter(ofKind);
	}
	if (text && provider.can('search.threads')) {
		const page = await provider.search
			.threads({ repo, text, perPage: 12, ...(kind && { kind: threadKind(kind) }) })
			.page();
		return page.items.flatMap((thread) => itemOf(provider, thread) ?? []).filter(ofKind);
	}
	const pages = await Promise.all(
		[...kinds].reverse().map((each) => repositoryList(remote, each, 'open'))
	);
	return pages.flatMap((page) =>
		page.items.filter((item) => item.title.toLowerCase().includes(text.toLowerCase())).slice(0, 6)
	);
}
