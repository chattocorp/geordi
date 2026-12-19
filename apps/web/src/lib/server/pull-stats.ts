import { isDeepStrictEqual } from 'node:util';
import type { PullRequest } from '@geordi/protocol';

export type PullStats = NonNullable<PullRequest['stats']>;

/** How long a failed read stands before it is tried again. */
const RETRY_MS = 60_000;
/** How long an answer stands before it is read again (one without a revision can change). */
const KEEP_MS = 10 * 60_000;
/** How long an answer nobody asked for is kept. */
const UNUSED_MS = 60 * 60_000;

export function complete(stats: PullRequest['stats']): boolean {
	return (
		stats?.files !== undefined && stats.additions !== undefined && stats.deletions !== undefined
	);
}

/** Counts from a listing, with what the forge read itself where the listing has none. */
export function withRead(listed: PullRequest['stats'], read: PullStats): PullStats {
	return {
		...read,
		...Object.fromEntries(Object.entries(listed ?? {}).filter(([, count]) => count !== undefined))
	};
}

/**
 * The counts of pull requests that a listing left out (GitHub's REST list has none), read
 * by the forge itself and kept, so that a view can send them with the rest. Live data:
 * kept in memory, one answer per revision, and the last one shown while it is read again.
 * Whoever follows hears when an answer changes, and when a failed read may be tried again.
 */
export function createPullStats(
	read: (repoId: string, number: string, revision: string) => Promise<PullStats | undefined>
) {
	const known = new Map<string, { stats?: PullStats; due: number; used: number }>();
	const asking = new Set<string>();
	const followers = new Set<() => void>();
	const notify = () => {
		for (const follower of followers) follower();
	};

	function ask(key: string, repoId: string, number: string, revision: string) {
		asking.add(key);
		read(repoId, number, revision)
			.catch(() => undefined)
			.then((stats) => {
				asking.delete(key);
				const answer = known.get(key);
				if (!answer) return;
				const now = Date.now();
				answer.due = now + (stats ? KEEP_MS : RETRY_MS);
				if (!stats) setTimeout(notify, RETRY_MS).unref?.();
				else if (!isDeepStrictEqual(stats, answer.stats)) {
					answer.stats = stats;
					notify();
				}
				// Only answers nobody has asked for in a long while go.
				for (const [other, { used }] of known)
					if (now - used >= UNUSED_MS && !asking.has(other)) known.delete(other);
			});
	}

	return {
		/** What is known of a pull request's counts; asks for them when they are due. */
		get(repoId: string, number: string, revision: string): PullStats | undefined {
			const key = JSON.stringify([repoId, number, revision]);
			const now = Date.now();
			let answer = known.get(key);
			if (!answer) known.set(key, (answer = { due: now, used: now }));
			answer.used = now;
			if (now >= answer.due && !asking.has(key)) ask(key, repoId, number, revision);
			return answer.stats;
		},
		subscribe(follower: () => void) {
			followers.add(follower);
			return () => void followers.delete(follower);
		}
	};
}
