import type { ForgeProvider, ResolvedThreadRef, Thread } from 'forges';
import type { PullRequest } from '@geordi/protocol';
import { createReadAhead } from './ahead.ts';
import { forges } from './registry.ts';
import { checksReadWith, graphqlOf, groupPullChecks } from './checks.ts';
import { summarise } from './pulls.ts';
import type { RepositoryItem } from './items.ts';

/** What is said on an issue or pull request: a comment, or a review that says something. */
export type ThreadEntry = {
	kind: 'comment' | 'review';
	author?: string;
	at?: string;
	body: string;
	/** A review's verdict. */
	state?: 'approved' | 'changes_requested' | 'commented';
	url?: string;
};

/** A reviewer of a pull request, and what they said. */
export type ThreadReviewer = {
	login: string;
	state: 'approved' | 'changes_requested' | 'commented' | 'pending' | 'dismissed' | 'unknown';
	team?: boolean;
};

/** One check on a pull request's latest commit. */
export type ThreadCheck = {
	status?: string;
	name: string;
	state: 'success' | 'failure' | 'pending' | 'neutral' | 'unknown';
	url?: string;
};

/** An issue or pull request in full, as its page in Geordi shows it. */
export type RepositoryThread = {
	item: RepositoryItem;
	body: string;
	labels: string[];
	assignees: string[];
	/** Who took part in the conversation. */
	participants: string[];
	milestone?: { id: string; title: string; url?: string };
	/** The issue's type, where the forge has types (`Bug`, `Feature`). */
	type?: string;
	/** When it was closed, and why (an issue's `completed`, `not_planned`, …). */
	closed?: { at?: string; reason?: string };
	/** The issues a pull request closes, or the pull requests that close an issue. */
	linked: Pick<RepositoryItem, 'kind' | 'number' | 'title' | 'state'>[];
	/** A pull request's branches, and how it stands (checks, reviews, conflicts). */
	pull?: {
		head: string | null;
		base: string | null;
		summary: PullRequest;
		reviewers: ThreadReviewer[];
		checks: ThreadCheck[];
		merged?: { by?: string; at?: string };
	};
	/** The conversation, oldest first; `more` where there was more than is shown. */
	conversation: ThreadEntry[];
	more: boolean;
};

/** How much of a conversation is read: what most never get past. */
const ENTRIES = 100;
/** How many linked issues or pull requests are read. */
const LINKED = 20;
const web = (url: string | undefined) => (url && /^https?:\/\//i.test(url) ? url : undefined);
const threads = createReadAhead<RepositoryThread>();

/**
 * An issue or pull request with its conversation, read from the forge `remote` is on. One
 * read not long ago is answered at once, and read again for the next time. Not for another
 * `head`, the commit the caller knows a pull request to be at.
 */
export function repositoryThread(
	remote: string,
	kind: 'pull' | 'issue',
	number: string,
	head?: string
): Promise<RepositoryThread> {
	return threads(JSON.stringify([remote, kind, number, head]), () =>
		readThread(remote, kind, number)
	);
}

/** A pull request in full: with its reviews and checks where the forge reads them in a batch. */
async function fullPull(provider: ForgeProvider, ref: ResolvedThreadRef): Promise<Thread> {
	if (provider.can('threads.getMany') && provider.authKind !== 'anonymous') {
		const [result] = await provider.threads.getMany([ref]);
		if (result?.ok) return result.thread;
	}
	return provider.threads.get(ref);
}

const summaries = createReadAhead<Pick<PullRequest, 'stats' | 'headSha'>>({ keep: 30_000 });

/** Share the head revision and counts without loading comments, reviews or check runs. */
function pullSummary(remote: string, number: string, revision: string) {
	return summaries(JSON.stringify([remote, number, revision]), async () => {
		const { thread } = await threadOf(remote, 'pull', number);
		const { stats, headSha } = summarise(thread);
		return { stats, headSha };
	});
}

export async function pullStats(remote: string, number: string, revision: string) {
	return (await pullSummary(remote, number, revision)).stats;
}

/** A linked PR may never have been checked out. Read from a commit, and
 * reject a different blob if the pull moved since we read the file list. */
export async function pullFileText(
	remote: string,
	number: string,
	revision: string,
	path: string,
	blob: string
) {
	const found = (await forges()).parseUrl(remote);
	if (!found?.provider.can('contents.getFile')) return null;
	const { headSha } = await pullSummary(remote, number, revision);
	if (!headSha) return null;
	const file = await found.provider.contents.getFile(found.repo, path, {
		ref: headSha,
		as: 'text'
	});
	return file.sha === blob &&
		file.encoding === 'utf-8' &&
		(file.size ?? Buffer.byteLength(file.content)) <= 1_000_000 &&
		!file.content.includes('\0')
		? file.content
		: null;
}

async function threadOf(remote: string, kind: 'pull' | 'issue', number: string) {
	const found = (await forges()).parseUrl(remote);
	if (!found) throw new Error('This repository has no origin on a forge Geordi knows.');
	const { provider, repo } = found;
	const ref: ResolvedThreadRef = {
		forge: repo.forge,
		instance: repo.instance,
		repo,
		kind: kind === 'pull' ? 'pull_request' : 'issue',
		number
	};
	const thread = await (kind === 'pull' ? fullPull(provider, ref) : provider.threads.get(ref));
	if ((thread.ref.kind === 'pull_request') !== (kind === 'pull'))
		throw new Error(kind === 'pull' ? 'This is an issue.' : 'This is a pull request.');

	return { provider, ref, thread };
}

async function readThread(
	remote: string,
	kind: 'pull' | 'issue',
	number: string
): Promise<RepositoryThread> {
	const { provider, ref, thread } = await threadOf(remote, kind, number);
	// What is beside the conversation is worth a look, not a failed page: each may fail alone.
	const quietly = async <T>(read: () => Promise<T>) => {
		try {
			return await read();
		} catch {
			return null;
		}
	};
	const [comments, reviews, checks, linked] = await Promise.all([
		provider.can('threads.comments')
			? provider.threads.comments(ref, { perPage: ENTRIES }).page()
			: null,
		kind === 'pull' && provider.can('threads.reviews')
			? quietly(() => provider.threads.reviews(ref, { perPage: ENTRIES }).page())
			: null,
		kind === 'pull' && provider.can('threads.checks')
			? quietly(async () => {
					const known = checksReadWith(thread);
					if (known) return { items: known };
					const sha = thread.branches?.head.sha;
					const page =
						sha && graphqlOf(provider) && provider.can('checks.list')
							? await provider.checks.list(ref.repo, sha)
							: await provider.threads.checks(ref);
					return groupPullChecks(provider, thread, page.items);
				})
			: null,
		kind === 'pull'
			? provider.can('threads.closingIssues')
				? quietly(() => provider.threads.closingIssues(ref, { perPage: LINKED }).page())
				: null
			: provider.can('threads.closingPullRequests')
				? quietly(() => provider.threads.closingPullRequests(ref, { perPage: LINKED }).page())
				: null
	]);
	const conversation: ThreadEntry[] = [
		...(comments?.items ?? []).map((comment): ThreadEntry => ({
			kind: 'comment',
			author: comment.author?.login,
			at: comment.createdAt?.toISOString(),
			body: comment.body,
			url: comment.url
		})),
		...(reviews?.items ?? []).flatMap((review): ThreadEntry[] => {
			const state =
				review.state === 'approved' || review.state === 'changes_requested'
					? review.state
					: review.state === 'commented'
						? 'commented'
						: undefined;
			// a review that neither decides nor says anything is not part of the conversation
			if (!state || (state === 'commented' && !review.body?.trim())) return [];
			return [
				{
					kind: 'review',
					author: review.author?.login,
					at: review.submittedAt?.toISOString(),
					body: review.body ?? '',
					state,
					url: review.url
				}
			];
		})
	].sort((a, b) => (a.at ?? '').localeCompare(b.at ?? ''));

	const url = thread.url || provider.urlFor({ thread: thread.ref }) || '';
	const item: RepositoryItem = {
		kind,
		number: thread.ref.number,
		title: thread.title,
		url: /^https?:\/\//i.test(url) ? url : '',
		state: thread.state === 'merged' ? 'merged' : thread.state === 'closed' ? 'closed' : 'open',
		draft: thread.isDraft,
		author: thread.author?.login,
		createdAt: thread.createdAt?.toISOString(),
		updatedAt: thread.updatedAt?.toISOString()
	};
	const logins = (actors: { login?: string }[] | undefined) =>
		(actors ?? []).flatMap((actor) => actor.login ?? []);
	return {
		item,
		body: thread.body ?? '',
		labels: thread.labels.map((label) => label.name),
		assignees: logins(thread.assignees),
		participants: logins(thread.participants),
		...(thread.milestone && {
			milestone: {
				id: thread.milestone.id,
				title: thread.milestone.title,
				url: web(thread.milestone.url)
			}
		}),
		...(thread.issueType && { type: thread.issueType.name }),
		...(thread.state === 'closed' && {
			closed: { at: thread.closedAt?.toISOString(), reason: thread.stateReason }
		}),
		linked: (linked?.items ?? []).map((other) => ({
			kind: other.ref.kind === 'pull_request' ? ('pull' as const) : ('issue' as const),
			number: other.ref.number,
			title: other.title,
			state: other.state === 'merged' ? 'merged' : other.state === 'closed' ? 'closed' : 'open'
		})),
		...(kind === 'pull' && {
			pull: {
				head: thread.branches?.head.ref ?? null,
				base: thread.branches?.base.ref ?? null,
				summary: summarise(thread, {
					otherChecks: checks?.otherChecks?.map((check) => ({ ...check, url: web(check.url) })),
					commitChecks: checks?.commitChecks?.map((check) => ({ ...check, url: web(check.url) }))
				}),
				reviewers: thread.reviewers.flatMap((reviewer): ThreadReviewer[] =>
					reviewer.actor.login
						? [
								{
									login: reviewer.actor.login,
									state: reviewer.state,
									...(reviewer.isTeam && { team: true })
								}
							]
						: []
				),
				checks: (checks?.items ?? []).map((check) => ({
					name: check.name,
					state: check.state,
					status: (check.conclusionRaw || check.stateRaw)?.toLowerCase(),
					...(web(check.url) && { url: web(check.url) })
				})),
				...(thread.state === 'merged' && {
					merged: { by: thread.mergedBy?.login, at: thread.mergedAt?.toISOString() }
				})
			}
		}),
		conversation,
		more: !!comments?.cursor || !!reviews?.cursor
	};
}

/** Reads these issues and pull requests ahead of anyone opening them. */
export function warmThreads(remote: string, items: Pick<RepositoryItem, 'kind' | 'number'>[]) {
	for (const { kind, number } of items) void repositoryThread(remote, kind, number).catch(() => {});
}
