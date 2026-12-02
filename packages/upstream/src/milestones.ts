import type { Cursor, Thread } from 'forges';
import { createReadAhead } from './ahead.ts';
import { forges } from './registry.ts';
import { itemOf, type RepositoryItem } from './items.ts';

/** A milestone of a repository, as its pages in Geordi show it. */
export type RepositoryMilestone = {
	id: string;
	title: string;
	state: 'open' | 'closed';
	description?: string;
	dueOn?: string;
	url?: string;
	/** How many of its issues and pull requests are open and closed, where the forge says. */
	open?: number;
	closed?: number;
};

/** A milestone's issues and pull requests, read whole: `truncated` where there were more. */
export type MilestoneItems = { items: RepositoryItem[]; truncated?: boolean };

/** The most milestones, and items of one, that are read. */
const MILESTONES = 100;
const ITEMS = 1000;
const PER_PAGE = 100;

const lists = createReadAhead<RepositoryMilestone[]>();
const contents = createReadAhead<MilestoneItems>();

const web = (url: string | undefined) => (url && /^https?:\/\//i.test(url) ? url : undefined);
/** The counts GitHub, Gitea and Forgejo give with a milestone; `forges` does not model them. */
const count = (raw: unknown, ...names: string[]) => {
	const fields = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
	const value = names.map((name) => fields[name]).find((value) => typeof value === 'number');
	return value as number | undefined;
};

async function located(remote: string) {
	const found = (await forges()).parseUrl(remote);
	if (!found) throw new Error('This repository has no origin on a forge Geordi knows.');
	return found;
}

/**
 * A repository's milestones, open and closed: the open ones first, the soonest due first,
 * then the closed ones, the most recently due first. `[]` where the forge has none, or no
 * milestones at all.
 */
export function repositoryMilestones(remote: string): Promise<RepositoryMilestone[]> {
	return lists(remote, async () => {
		const { provider, repo } = await located(remote);
		if (!provider.can('repos.milestones')) return [];
		const page = await provider.repos
			.milestones(repo, { state: 'all', perPage: MILESTONES })
			.page();
		const due = (milestone: RepositoryMilestone) =>
			milestone.dueOn ? Date.parse(milestone.dueOn) : Infinity;
		return page.items
			.map((milestone): RepositoryMilestone => ({
				id: milestone.id,
				title: milestone.title,
				state: milestone.state,
				...(milestone.description?.trim() && { description: milestone.description }),
				...(milestone.dueOn && { dueOn: milestone.dueOn.toISOString() }),
				...(web(milestone.url) && { url: web(milestone.url) }),
				open: count(milestone.raw, 'open_issues', 'open_issues_count'),
				closed: count(milestone.raw, 'closed_issues', 'closed_issues_count')
			}))
			.sort((a, b) =>
				a.state !== b.state
					? a.state === 'open'
						? -1
						: 1
					: a.state === 'open'
						? due(a) - due(b)
						: due(b) - due(a)
			);
	});
}

/** All issues and pull requests of a milestone, open and closed, the most recently updated first. */
export function milestoneItems(remote: string, title: string): Promise<MilestoneItems> {
	return contents(JSON.stringify([remote, title]), async () => {
		const { provider, repo } = await located(remote);
		const threads: Thread[] = [];
		let cursor: Cursor | undefined;
		do {
			const page = await provider.threads
				.list(repo, {
					milestone: title,
					state: 'all',
					sort: 'updated',
					direction: 'desc',
					perPage: PER_PAGE,
					...(cursor && { cursor })
				})
				.page();
			threads.push(...page.items);
			cursor = page.cursor;
		} while (cursor && threads.length < ITEMS);
		const items = threads.flatMap((thread) =>
			thread.ref.kind === 'issue' || thread.ref.kind === 'pull_request'
				? (itemOf(provider, thread) ?? [])
				: []
		);
		return { items, ...(cursor && { truncated: true }) };
	});
}

/** How many open milestones' items are read ahead: the soonest due are the ones people open. */
const AHEAD = 10;

/**
 * Reads a repository's milestones ahead of anyone opening them, and the issues and pull
 * requests of the open ones, the soonest due first: one after another, not all at once.
 */
export async function warmMilestones(remote: string): Promise<void> {
	try {
		const open = (await repositoryMilestones(remote)).filter((each) => each.state === 'open');
		for (const milestone of open.slice(0, AHEAD))
			await milestoneItems(remote, milestone.title).catch(() => {});
	} catch {
		// read when someone opens them
	}
}
