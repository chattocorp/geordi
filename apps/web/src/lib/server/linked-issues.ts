import { error } from '@sveltejs/kit';
import type { ItemAddress, LookedUpIssue } from '@geordi/upstream';
import { retryAfter } from './standings.ts';
import { FOREIGN_ISSUE, type createWorkspaces, type IssueLink } from './workspaces.ts';

/** An issue a team works on, with how it stands where its forge has said. */
export type LinkedIssue = IssueLink & {
	title?: string;
	state?: 'open' | 'closed';
	/** Its forge was asked and could not say, not even earlier. Absent while it is yet to be asked. */
	unavailable?: true;
};

type Known = {
	url: string;
	teams: Set<string>;
	at: number;
	/** `undefined` until its forge answered; `null` if there is no such issue to read. */
	issue?: LookedUpIssue['issue'];
	refreshAfterMs: number;
	failures: number;
	reading: boolean;
	/** Something happened in its repository that may have closed it. */
	stale: boolean;
};

/** What is due sooner because something happened there still waits a tenth of its time. */
const STALE_FACTOR = 0.1;

const reason = (cause: unknown) => (cause instanceof Error ? cause.message : String(cause));

/**
 * The issues teams work on (FDR-031): linking them, and how they stand upstream. The links
 * are events (`workspaces`); titles and states are asked of the forge, kept in memory for
 * everyone, and never stored (ADR-003). No listing says when an issue changes, so all that
 * is due is read together, now and then, and sooner when pull requests of its repository
 * changed: merging one is how most issues are closed.
 */
export function createLinkedIssues(options: {
	workspaces: Pick<
		ReturnType<typeof createWorkspaces>,
		'issueRepos' | 'issueLinks' | 'linkIssue' | 'unlinkIssue'
	>;
	/** What a URL leads to on its forge; `null` if to no issue or pull request we know of. */
	locate: (url: string) => Promise<ItemAddress | null>;
	/** Where a repository is on its forge; `null` if on none. Rejects if there is no telling. */
	address: (repoId: string) => Promise<string | null>;
	/** Reads an issue. Rejects if its forge could not be asked. */
	load: (url: string) => Promise<LookedUpIssue>;
	warn?: (problem: string) => void;
	now?: () => number;
}) {
	const { workspaces, locate, address, load, warn = () => {}, now = Date.now } = options;
	const known = new Map<string, Known>();
	const listeners = new Set<(team: string) => void>();

	/** The issue at `url`, in one of these repositories. Rejects with what to tell whoever named it. */
	async function find(url: string, repoIds: string[]): Promise<IssueLink> {
		const item = await locate(url.trim());
		if (!item) error(400, 'This is not the URL of an issue on a forge Geordi knows.');
		if (item.kind === 'pull') error(400, 'This is a pull request. Only issues can be linked.');
		const repoUrl = item.repoUrl.toLowerCase();
		let unsure = false;
		for (const repoId of repoIds) {
			const at = await address(repoId).catch(() => void (unsure = true));
			if (at && at.replace(/\/$/, '').toLowerCase() === repoUrl)
				return { url: item.url, number: item.number, repoId };
		}
		if (unsure) error(503, 'Could not check which repository this issue is in. Try again.');
		error(400, FOREIGN_ISSUE);
	}

	/** What the pages and agents are shown of a linked issue. */
	function describe(link: IssueLink): LinkedIssue {
		const entry = known.get(link.url);
		if (entry?.issue) return { ...link, ...entry.issue };
		// once may be a hiccup; twice is worth saying
		return entry?.issue === null || (entry?.failures ?? 0) > 1
			? { ...link, unavailable: true }
			: link;
	}

	/** Forgets what nobody links any more, and notes what is new. */
	function note() {
		const wanted = new Map<string, Set<string>>();
		for (const { team, urls } of workspaces.issueLinks())
			for (const url of urls) wanted.set(url, (wanted.get(url) ?? new Set()).add(team));
		for (const url of known.keys()) if (!wanted.has(url)) known.delete(url);
		for (const [url, teams] of wanted) {
			const entry = known.get(url);
			if (entry) entry.teams = teams;
			else
				known.set(url, {
					url,
					teams,
					at: -Infinity,
					refreshAfterMs: 0,
					failures: 0,
					reading: false,
					stale: false
				});
		}
	}

	function isDue(entry: Known) {
		if (entry.reading) return false;
		const wait = entry.failures
			? retryAfter(entry.failures)
			: entry.refreshAfterMs * (entry.stale ? STALE_FACTOR : 1);
		return now() - entry.at >= wait;
	}

	async function read(entry: Known) {
		const before = JSON.stringify(describe({ url: entry.url, number: '', repoId: '' }));
		entry.reading = true;
		entry.stale = false;
		try {
			const { issue, refreshAfterMs } = await load(entry.url);
			// One that was there and cannot be read now has not become another.
			if (issue || !entry.issue) entry.issue = issue;
			entry.refreshAfterMs = refreshAfterMs;
			// It may just have been opened: asked for again soon, like what could not be asked.
			entry.failures = issue ? 0 : entry.failures + 1;
		} catch (cause) {
			entry.failures++;
			if (entry.failures === 1) warn(`${entry.url}: ${reason(cause)}`);
		}
		entry.reading = false;
		entry.at = now();
		if (JSON.stringify(describe({ url: entry.url, number: '', repoId: '' })) === before) return;
		for (const team of entry.teams) for (const listener of listeners) listener(team);
	}

	/** Reads what is due, all at once: a forge that can answers for many with one request. */
	async function tick() {
		note();
		await Promise.all([...known.values()].filter(isDue).map(read));
	}

	return {
		describe,
		tick,

		/** Links the issue at `url` to the team of a workspace, or of one of its sessions. */
		async link(id: string, url: string, actor: string) {
			const issue = await find(url, workspaces.issueRepos(id));
			workspaces.linkIssue(id, issue, actor);
			void tick();
		},

		async unlink(id: string, url: string, actor: string) {
			// also while its forge is no longer set up: then only the address as it was linked will do
			const item = await locate(url.trim()).catch(() => null);
			workspaces.unlinkIssue(id, item?.url ?? url.trim(), actor);
		},

		/**
		 * The issue a new workspace is started from. `undefined` if it is not one of the chosen
		 * repository, or there is no telling: that never keeps a workspace from starting.
		 */
		async forNew(repoId: string, url: string): Promise<IssueLink | undefined> {
			try {
				return await find(url, [repoId]);
			} catch (cause) {
				const problem = (cause as { body?: { message?: string } }).body?.message ?? reason(cause);
				if (problem !== FOREIGN_ISSUE) warn(`${url}: ${problem}`);
				return undefined;
			}
		},

		/** Pull requests of a repository changed: one may have closed an issue. */
		pullsChanged(repoUrl: string) {
			const prefix = `${repoUrl.replace(/\/$/, '')}/`.toLowerCase();
			for (const entry of known.values())
				if (entry.url.toLowerCase().startsWith(prefix)) entry.stale = true;
		},

		/** Calls `listener` with a team when more is known of an issue of its. Returns how to stop that. */
		subscribe(listener: (team: string) => void) {
			listeners.add(listener);
			return () => listeners.delete(listener);
		}
	};
}
