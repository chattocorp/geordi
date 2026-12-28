import { setTimeout as delay } from 'node:timers/promises';
import { error } from '@sveltejs/kit';
import type { IssueBudget, ItemAddress, LookedUpIssue } from '@geordi/upstream';
import { retryAfter } from './standings.ts';
import { FOREIGN_ISSUE, issueKey, type createWorkspaces, type IssueLink } from './workspaces.ts';

/** An issue a team works on, with how it stands where its forge has said. */
export type LinkedIssue = IssueLink & {
	title?: string;
	state?: 'open' | 'closed';
	/**
	 * Its forge was asked and could not say, not even earlier, or its repository is no longer
	 * in Geordi. Absent while it is yet to be asked.
	 */
	unavailable?: true;
};

type Known = {
	url: string;
	teams: Set<string>;
	at: number;
	/** `undefined` until its forge answered; `null` if there is no such issue to read. */
	issue?: LookedUpIssue['issue'];
	refreshAfterMs: number;
	staleAfterMs: number;
	failures: number;
	reading: boolean;
	/** Something happened in its repository that may have closed it. */
	stale: boolean;
};

const HOUR_MS = 60 * 60_000;
/** How long linking waits for the forge to say that this is an issue. */
const CHECK_WAIT_MS = 5_000;
/** Of a forge that cannot be told. Reading then says why. */
const UNKNOWN: IssueBudget = { host: '', atOnce: 1, perHour: Infinity };
const PULL = 'This is a pull request. Only issues can be linked.';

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
		'issueRepos' | 'isRegistered' | 'issueLinks' | 'linkIssue' | 'unlinkIssue'
	>;
	/** What a URL leads to on its forge; `null` if to no issue or pull request we know of. */
	locate: (url: string) => Promise<ItemAddress | null>;
	/** Where a repository is on its forge; `null` if on none. Rejects if there is no telling. */
	address: (repoId: string) => Promise<string | null>;
	/** Reads an issue. Rejects if its forge could not be asked. */
	load: (url: string) => Promise<LookedUpIssue>;
	/** How much may be asked of its forge. */
	budget: (url: string) => Promise<IssueBudget>;
	warn?: (problem: string) => void;
	now?: () => number;
}) {
	const { workspaces, locate, address, load, budget, warn = () => {}, now = Date.now } = options;
	/** By `issueKey`: forges write the same address in more than one case. */
	const known = new Map<string, Known>();
	const listeners = new Set<(team: string) => void>();

	/** The issue at `url`, in one of these repositories. Rejects with what to tell whoever named it. */
	async function find(url: string, repoIds: string[]): Promise<IssueLink> {
		const item = await locate(url.trim());
		if (!item) error(400, 'This is not the URL of an issue on a forge Geordi knows.');
		if (item.kind === 'pull') error(400, PULL);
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
		if (!workspaces.isRegistered(link.repoId)) return { ...link, unavailable: true };
		const entry = known.get(issueKey(link.url));
		return { ...link, ...(entry && standing(entry)) };
	}
	function standing({ issue, failures }: Known): Omit<LinkedIssue, keyof IssueLink> {
		if (issue) return issue;
		// once may be a hiccup; twice is worth saying
		return issue === null || failures > 1 ? { unavailable: true } : {};
	}

	function tell({ url, teams }: Known) {
		for (const team of teams)
			for (const listener of listeners)
				try {
					listener(team);
				} catch (cause) {
					warn(`${url}: ${reason(cause)}`);
				}
	}

	/** Forgets what nobody links any more, and notes what is new. */
	function note() {
		const wanted = new Map<string, { url: string; teams: Set<string> }>();
		for (const { team, urls } of workspaces.issueLinks())
			for (const url of urls) {
				const issue = wanted.get(issueKey(url)) ?? { url, teams: new Set() };
				wanted.set(issueKey(url), issue);
				issue.teams.add(team);
			}
		for (const [key, entry] of known)
			if (!wanted.has(key)) {
				known.delete(key);
				// its repository may be gone, and with it the issue's page here
				tell(entry);
			}
		for (const [key, { url, teams }] of wanted) {
			const entry = known.get(key);
			if (entry) entry.teams = teams;
			else
				known.set(key, {
					url,
					teams,
					at: 0,
					refreshAfterMs: 0,
					staleAfterMs: 0,
					failures: 0,
					reading: false,
					stale: false
				});
		}
	}

	function isDue(entry: Known) {
		if (entry.reading) return false;
		// A merged pull request closes an issue. It does not bring a missing one about.
		const next = entry.stale && entry.issue ? entry.staleAfterMs : entry.refreshAfterMs;
		return now() - entry.at >= (entry.failures ? retryAfter(entry.failures) : next);
	}

	/** Notes what is now known of an issue, and tells its teams if that is news. */
	function settle(entry: Known, answer: LookedUpIssue | null) {
		const before = JSON.stringify(standing(entry));
		entry.at = now();
		if (answer) {
			// One that was there and cannot be read now has not become another.
			if (answer.issue || !entry.issue) entry.issue = answer.issue;
			entry.refreshAfterMs = answer.refreshAfterMs;
			entry.staleAfterMs = answer.staleAfterMs;
			entry.failures = 0;
		} else entry.failures++;
		if (JSON.stringify(standing(entry)) !== before) tell(entry);
	}

	/** What is being asked of each forge, and when it was asked in the last hour. */
	const hosts = new Map<string, { running: number; starts: number[] }>();
	function hostOf({ host, perHour }: IssueBudget) {
		const asked = hosts.get(host) ?? { running: 0, starts: [] };
		hosts.set(host, asked);
		if (perHour < Infinity) asked.starts = asked.starts.filter((at) => now() - at < HOUR_MS);
		return asked;
	}
	async function ask(url: string, limit: IssueBudget) {
		const asked = hostOf(limit);
		asked.running++;
		if (limit.perHour < Infinity) asked.starts.push(now());
		try {
			return await load(url);
		} finally {
			asked.running--;
		}
	}

	async function read(entry: Known, limit: IssueBudget) {
		entry.reading = true;
		entry.stale = false;
		try {
			settle(entry, await ask(entry.url, limit));
		} catch (cause) {
			if (!entry.failures) warn(`${entry.url}: ${reason(cause)}`);
			settle(entry, null);
		} finally {
			entry.reading = false;
		}
	}

	/**
	 * Reads what is due, the longest waiting first. A forge that can answers for many with one
	 * request; of others no more is asked than leaves room for everything else.
	 */
	async function tick() {
		note();
		const due = [...known.values()].filter(isDue).sort((a, b) => a.at - b.at);
		const limits = await Promise.all(due.map(({ url }) => budget(url).catch(() => UNKNOWN)));
		await Promise.all(
			due.map((entry, i) => {
				const { running, starts } = hostOf(limits[i]);
				if (running >= limits[i].atOnce || starts.length >= limits[i].perHour) return;
				// another tick may have come to it meanwhile
				if (isDue(entry)) return read(entry, limits[i]);
			})
		);
	}

	/** What the forge says of an issue about to be linked; nothing if it does not say in time. */
	async function check(url: string) {
		if (known.get(issueKey(url))?.issue) return;
		const answer = ask(url, await budget(url).catch(() => UNKNOWN)).catch(() => undefined);
		return Promise.race([answer, delay(CHECK_WAIT_MS, undefined, { ref: false })]);
	}

	return {
		describe,
		tick,

		/** Links the issue at `url` to the team of a workspace, or of one of its sessions. */
		async link(id: string, url: string, actor: string) {
			const issue = await find(url, workspaces.issueRepos(id, actor));
			// GitHub has issues and pull requests under each other's addresses.
			const answer = await check(issue.url);
			if (answer?.pull) error(400, PULL);
			workspaces.linkIssue(id, issue, actor);
			note();
			const entry = known.get(issueKey(issue.url));
			if (answer && entry) settle(entry, answer);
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
