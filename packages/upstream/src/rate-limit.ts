/**
 * Notices when a forge refuses us for asking too much, and says until when to leave it be.
 * The `forges` library waits out a short refusal itself and retries once; meanwhile every
 * other read would run into the same wall, and keep the limit going. So the first refusal
 * pauses background reads of that host (ADR-006: upstream state is asked on demand, and
 * can wait).
 */

/** How long to pause when a refusal names no time. */
const DEFAULT_PAUSE_MS = 60_000;

/**
 * Until when a response says to stop asking, or `undefined` if it is no rate limit. `body`
 * is needed for GitHub's secondary limits, which may be a plain 403 that only says so.
 */
export function pauseUntil(response: Response, body = '', now = Date.now()): number | undefined {
	const header = (name: string) => {
		const value = Number(response.headers.get(name) ?? NaN);
		return Number.isFinite(value) ? value : undefined;
	};
	// the budget used up (GitHub also says so with a 200, for GraphQL)
	if (header('x-ratelimit-remaining') === 0) {
		const reset = header('x-ratelimit-reset');
		return reset !== undefined ? Math.max(reset * 1000, now) : now + DEFAULT_PAUSE_MS;
	}
	if (response.status !== 403 && response.status !== 429) return undefined;
	const retryAfter = header('retry-after');
	if (retryAfter !== undefined) return now + retryAfter * 1000;
	if (response.status === 429 || SECONDARY.test(body)) return now + DEFAULT_PAUSE_MS;
	return undefined;
}

/** What a read is refused with while its host is paused. */
const pauseError = (host: string, until: number) =>
	new Error(`${host} is rate limiting us until ${new Date(until).toISOString()}`);

/** Whether a lookup failed for a rate limit, going by its message: a daemon's errors arrive as text. */
export const isPauseError = (message: string) => message.includes(' is rate limiting us until ');

const SECONDARY = /secondary rate limit|abuse detection/i;

/**
 * A `fetch` that notes rate limits it sees, and tells of them in the log. `paused(host)` is
 * the time until which nothing should be asked of that host that can wait, if any.
 *
 * Each host's budgets are kept apart, by bucket where the forge names one (GitHub keeps
 * `core`, `graphql` and `search` apart). Reads do not wait for GitHub's search budget, used
 * up by a search that still succeeded: they have budgets of their own, and searching is
 * only a fallback (a refused search fails that one lookup).
 */
export function createRateLimits(now = () => Date.now()) {
	/** Until when, by host and then by bucket (`''`: all of the host's). */
	const pauses = new Map<string, Map<string, number>>();
	/** Reads to give up on when their host refuses us. */
	const reads = new Set<{ host: string; refuse(until: number): void }>();
	/** Until when reads of `host` are paused, if they are. */
	const paused = (host: string) => {
		let until = 0;
		for (const [bucket, time] of pauses.get(host) ?? [])
			if (bucket !== 'search') until = Math.max(until, time);
		return until > now() ? until : null;
	};
	return {
		fetch: async (input: string | URL | Request, init?: RequestInit) => {
			const response = await globalThis.fetch(input, init);
			const body = response.status === 403 ? await response.clone().text() : '';
			const pause = pauseUntil(response, body, now());
			if (pause === undefined) return response;
			const host = new URL(input instanceof Request ? input.url : input).host;
			const bucket = response.headers.get('x-ratelimit-resource') ?? '';
			const buckets = pauses.get(host) ?? new Map<string, number>();
			pauses.set(host, buckets);
			const until = buckets.get(bucket) ?? 0;
			if (pause > until) {
				if (until <= now())
					console.warn(
						`[upstream] ${host} rate limited us (${response.status}); pausing ${bucket || 'all'} requests until ${new Date(pause).toISOString()}`
					);
				buckets.set(bucket, pause);
			}
			// a budget used up by an answer that still came does not spoil that answer
			if (!response.ok && bucket !== 'search')
				for (const read of reads) if (read.host === host) read.refuse(pause);
			return response;
		},
		paused,
		/**
		 * Reads from `host`, unless it is paused. Rejects as soon as the host refuses us: the
		 * library would wait up to a minute before it tries again, and whoever asked with it.
		 */
		async read<T>(host: string, work: () => Promise<T>): Promise<T> {
			const until = paused(host);
			if (until) throw pauseError(host, until);
			const refused = Promise.withResolvers<never>();
			const read = { host, refuse: (time: number) => refused.reject(pauseError(host, time)) };
			reads.add(read);
			try {
				return await Promise.race([work(), refused.promise]);
			} finally {
				reads.delete(read);
			}
		}
	};
}
