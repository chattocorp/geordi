import type { ForgeProvider, Thread } from 'forges';

/** Why an item is on a repository's home page, where it is there for someone in particular. */
export type Why =
	| 'review-requested'
	| 'checks-failing'
	| 'changes-requested'
	| 'conflicts'
	| 'assigned'
	| 'ready'
	| 'checks-running'
	| 'checks-unknown'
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

/** An issue or pull request as a repository's pages list it; `null` where it has no web page. */
export function itemOf(provider: ForgeProvider, thread: Thread, why?: Why): RepositoryItem | null {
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
