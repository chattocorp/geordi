import type { ForgeProvider, ResolvedThreadRef, Thread } from 'forges';
import type { PullRequest } from '@geordi/protocol';
import { forges } from './registry.ts';
import { summarise } from './pulls.ts';
import type { RepositoryItem } from './repository.ts';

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

/** An issue or pull request in full, as its page in Geordi shows it. */
export type RepositoryThread = {
	item: RepositoryItem;
	body: string;
	labels: string[];
	assignees: string[];
	/** A pull request's branches, and how it stands (checks, reviews, conflicts). */
	pull?: { head: string | null; base: string | null; summary: PullRequest };
	/** The conversation, oldest first; `more` where there was more than is shown. */
	conversation: ThreadEntry[];
	more: boolean;
};

/** How much of a conversation is read: what most never get past. */
const ENTRIES = 100;
/** A thread is shown from what was read this long ago, and read again meanwhile. */
const FRESH_MS = 30_000;
const KEEP_MS = 10 * 60_000;

const known = new Map<string, { at: number; read: Promise<RepositoryThread> }>();
const reading = new Map<string, Promise<RepositoryThread>>();

/**
 * An issue or pull request with its conversation, read from the forge `remote` is on. One
 * read not long ago is answered at once, and read again for the next time.
 */
export function repositoryThread(
	remote: string,
	kind: 'pull' | 'issue',
	number: string
): Promise<RepositoryThread> {
	const key = JSON.stringify([remote, kind, number]);
	const was = known.get(key);
	const age = was ? Date.now() - was.at : Infinity;
	if (was && age < KEEP_MS) {
		if (age >= FRESH_MS) void readAgain(key, remote, kind, number).catch(() => {});
		return was.read;
	}
	return readAgain(key, remote, kind, number);
}

function readAgain(key: string, remote: string, kind: 'pull' | 'issue', number: string) {
	const under = reading.get(key);
	if (under) return under;
	const read = readThread(remote, kind, number);
	reading.set(key, read);
	read.then(
		() => {
			known.set(key, { at: Date.now(), read });
			if (known.size > 200) known.delete(known.keys().next().value!);
		},
		() => {}
	);
	void read.finally(() => reading.delete(key)).catch(() => {});
	return read;
}

/** A pull request in full: with its reviews and checks where the forge reads them in a batch. */
async function fullPull(provider: ForgeProvider, ref: ResolvedThreadRef): Promise<Thread> {
	if (provider.can('threads.getMany') && provider.authKind !== 'anonymous') {
		const [result] = await provider.threads.getMany([ref]);
		if (result?.ok) return result.thread;
	}
	return provider.threads.get(ref);
}

async function readThread(
	remote: string,
	kind: 'pull' | 'issue',
	number: string
): Promise<RepositoryThread> {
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

	const [comments, reviews] = await Promise.all([
		provider.can('threads.comments')
			? provider.threads.comments(ref, { perPage: ENTRIES }).page()
			: null,
		kind === 'pull' && provider.can('threads.reviews')
			? provider.threads
					.reviews(ref, { perPage: ENTRIES })
					.page()
					.catch(() => null)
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
	return {
		item,
		body: thread.body ?? '',
		labels: thread.labels.map((label) => label.name),
		assignees: thread.assignees.flatMap((actor) => actor.login ?? []),
		...(kind === 'pull' && {
			pull: {
				head: thread.branches?.head.ref ?? null,
				base: thread.branches?.base.ref ?? null,
				summary: summarise(thread)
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
