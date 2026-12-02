import type { RepositoryOverview } from '@geordi/upstream';

/**
 * What a repository's home page shows (FDR-013): what is happening upstream, read from the
 * forge its `origin` is on. `overview` is `undefined` until first known; `problem` says why
 * the last look failed, while what was known stays.
 */
export type RepositoryHome = {
	overview?: RepositoryOverview;
	problem?: string;
	/** A look is under way. */
	looking: boolean;
};

/** An answer younger than this is shown without looking again. */
const FRESH_MS = 30_000;
/** How often to look again while someone has the page open. */
const REFRESH_MS = 60_000;
/** How often every repository is looked at, so that its page is ready before anyone opens it. */
const BACKGROUND_MS = 5 * 60_000;

type Sources = {
	/** The repositories there are, to look at in the background. */
	repositories: () => string[];
	/** Where the repository's `origin` points; `problem` where the daemon could not say. */
	origin: (repoId: string) => Promise<{ url: string | null; problem?: string }>;
	overview: (remote: string) => Promise<RepositoryOverview>;
};

/**
 * Each repository's home page, kept in memory (live data: never stored). Every repository is
 * looked at in the background (`warm`, and every few minutes), so that its page has an answer
 * before anyone opens it. The last answer is shown at once and looked at again when someone
 * opens the page and it is not fresh, and every minute while anyone has it open.
 */
export function createRepositoryHomes(sources: Sources, now = () => Date.now()) {
	type Known = RepositoryHome & {
		at?: number;
		listeners: Set<() => void>;
		timer?: NodeJS.Timeout;
		/** The look under way, which callers that arrive meanwhile share. */
		under?: Promise<void>;
	};
	const homes = new Map<string, Known>();

	const homeOf = (repoId: string) => {
		let home = homes.get(repoId);
		if (!home) {
			home = { looking: false, listeners: new Set() };
			homes.set(repoId, home);
		}
		return home;
	};
	const changed = (home: Known) => {
		for (const listener of home.listeners) listener();
	};

	function look(repoId: string): Promise<void> {
		const home = homeOf(repoId);
		if (home.under) return home.under;
		home.looking = true;
		changed(home);
		const upstream = sources
			.origin(repoId)
			.then(({ url, problem }) => {
				if (problem) throw new Error(problem);
				if (!url) throw new Error('This repository has no origin remote.');
				return sources.overview(url);
			})
			.then(
				(overview) => {
					home.overview = overview;
					home.problem = undefined;
				},
				(reason) => {
					home.problem =
						reason instanceof Error ? reason.message : 'Could not read the repository.';
				}
			);
		home.under = upstream.then(() => {
			home.at = now();
			home.looking = false;
			home.under = undefined;
			changed(home);
		});
		return home.under;
	}

	/** Looks at every repository whose answer is older than `age`, one after another. */
	async function warm(age = BACKGROUND_MS) {
		for (const repoId of sources.repositories()) {
			const { at } = homeOf(repoId);
			if (at === undefined || now() - at >= age) await look(repoId).catch(() => {});
		}
	}
	const background = setInterval(() => void warm(), BACKGROUND_MS);
	background.unref?.();

	return {
		read(repoId: string): RepositoryHome {
			const { overview, problem, looking } = homeOf(repoId);
			return { overview, problem, looking };
		},
		/** Someone has the page open: look now if what is known is not fresh, and on a timer. */
		follow(repoId: string, listener: () => void) {
			const home = homeOf(repoId);
			home.listeners.add(listener);
			if (home.at === undefined || now() - home.at >= FRESH_MS) void look(repoId);
			if (!home.timer) {
				home.timer = setInterval(() => void look(repoId), REFRESH_MS);
				home.timer.unref?.();
			}
			return () => {
				home.listeners.delete(listener);
				if (home.listeners.size === 0) {
					clearInterval(home.timer);
					home.timer = undefined;
				}
			};
		},
		/** Look again now, at someone's asking. */
		refresh: (repoId: string) => look(repoId),
		/** Looks at every repository not looked at for a while: when a daemon (re)connects. */
		warm,
		/** Stops looking in the background (tests, and a module reloaded in development). */
		stop: () => clearInterval(background)
	};
}
