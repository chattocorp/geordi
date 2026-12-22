import { createGitHubCache } from './github-cache.ts';

/**
 * Notices when a forge refuses us for asking too much, and leaves it be until it may be
 * asked again. Every request sent meanwhile would run into the same wall and keep the limit
 * going, so the first refusal pauses all of them (ADR-006: upstream state is asked on
 * demand, and can wait).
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

/** The longest pause for a forge that names no time, however often it refuses us. */
const MAX_BACKOFF_MS = 15 * 60_000;
/** Refused again this soon after a pause: it was too short, and the next one is longer. */
const REPEAT_MS = 5 * 60_000;
/** How many requests a host is sent at a time: forges take many at once for abuse. */
const AT_ONCE = 8;

/** The budget a request counts towards, as GitHub names them. */
function bucketOf(url: URL) {
	if (/^(\/api)?\/graphql$/.test(url.pathname)) return 'graphql';
	return /^(\/api\/v3)?\/search\//.test(url.pathname) ? 'search' : 'core';
}

/**
 * What a refused request is answered with. It names when the limit resets, but has no
 * `retry-after`: `forges` would wait that out and send again, all waiting requests at once.
 */
const refusal = (until: number, message: string) =>
	Response.json(
		{ message },
		{
			status: 429,
			headers: {
				'x-ratelimit-remaining': '0',
				'x-ratelimit-reset': String(Math.ceil(until / 1000))
			}
		}
	);

/** What a forge says of a refusal, on one line for the log. */
function messageOf(body: string) {
	let message = body;
	try {
		message = String(JSON.parse(body).message ?? body);
	} catch {
		// not JSON: as it is
	}
	return message.replace(/\s+/g, ' ').trim().slice(0, 200);
}

/** Lets `AT_ONCE` requests run at a time. The others wait their turn, or until aborted. */
function createSlots() {
	let running = 0;
	const waiting = new Set<() => void>();
	return {
		async take(signal?: AbortSignal | null) {
			signal?.throwIfAborted();
			if (running < AT_ONCE) return void running++;
			await new Promise<void>((resolve, reject) => {
				const abort = () => {
					waiting.delete(go);
					reject(signal!.reason);
				};
				// the slot is handed over: `running` stays as it is
				const go = () => {
					signal?.removeEventListener('abort', abort);
					resolve();
				};
				signal?.addEventListener('abort', abort, { once: true });
				waiting.add(go);
			});
		},
		free() {
			const [next] = waiting;
			if (!next) return void running--;
			waiting.delete(next);
			next();
		}
	};
}

/**
 * A `fetch` that notes rate limits it sees, tells of them in the log, and sends nothing
 * more until they are over: such requests are refused here. `paused(host)` is the time
 * until which reads of that host have to wait, if any.
 *
 * Each host's budgets are kept apart, by bucket where the forge names one (GitHub keeps
 * `core`, `graphql` and `search` apart). Reads do not wait for GitHub's search budget, used
 * up by a search that still succeeded: they have budgets of their own, and searching is
 * only a fallback (a refused search fails that one lookup). A refusal while there is budget
 * left (GitHub's secondary limits) is for all of the host, and pauses longer each time it
 * is repeated.
 */
export function createRateLimits(now = () => Date.now()) {
	const fetchPage = createGitHubCache();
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
	/** How many times in a row a host refused us with budget left. */
	const refusals = new Map<string, number>();
	const slots = new Map<string, ReturnType<typeof createSlots>>();

	/** Notes what a response says of limits. Returns until when, if it was itself refused. */
	async function note(response: Response, url: URL, method: string) {
		const refused = response.status === 403 || response.status === 429;
		const body = refused ? await response.clone().text() : '';
		const time = now();
		let pause = pauseUntil(response, body, time);
		if (pause === undefined) return;
		const { host } = url;
		const usedUp = response.headers.get('x-ratelimit-remaining') === '0';
		const bucket = usedUp ? (response.headers.get('x-ratelimit-resource') ?? '') : '';
		const buckets = pauses.get(host) ?? new Map<string, number>();
		pauses.set(host, buckets);
		const until = buckets.get(bucket) ?? 0;
		// requests under way when the first was refused are refused too: that is one refusal
		if (until <= time) {
			if (!usedUp) {
				const count = time - until < REPEAT_MS ? (refusals.get(host) ?? 0) + 1 : 1;
				refusals.set(host, count);
				if (count > 1)
					pause = Math.max(
						pause,
						time + Math.min(DEFAULT_PAUSE_MS * 2 ** (count - 1), MAX_BACKOFF_MS)
					);
			}
			const limit = response.headers.get('x-ratelimit-limit');
			const details = [
				`${response.status} for ${method} ${url.pathname}`,
				usedUp ? `budget${limit ? ` of ${limit}` : ''} used up` : 'too much at once',
				messageOf(body)
			];
			console.warn(
				`[upstream] ${host} rate limited us (${details.filter(Boolean).join('; ')}); pausing ${bucket || 'all'} requests for ${Math.ceil((pause - time) / 1000)}s, until ${new Date(pause).toISOString()}`
			);
		}
		buckets.set(bucket, Math.max(until, pause));
		// a budget used up by an answer that still came does not spoil that answer
		if (refused && bucket !== 'search')
			for (const read of reads) if (read.host === host) read.refuse(Math.max(until, pause));
		return refused ? { until: Math.max(until, pause), message: messageOf(body) } : undefined;
	}

	return {
		fetch: async (input: string | URL | Request, init?: RequestInit) => {
			const request = input instanceof Request ? input : undefined;
			const url = new URL(request?.url ?? String(input));
			const { host } = url;
			const slot = slots.get(host) ?? createSlots();
			slots.set(host, slot);
			await slot.take(init?.signal ?? request?.signal);
			try {
				const known = pauses.get(host);
				const until = Math.max(known?.get('') ?? 0, known?.get(bucketOf(url)) ?? 0);
				if (until > now()) return refusal(until, pauseError(host, until).message);
				const response = await fetchPage(input, init);
				const refused = await note(response, url, init?.method ?? request?.method ?? 'GET');
				return refused ? refusal(refused.until, refused.message) : response;
			} finally {
				slot.free();
			}
		},
		paused,
		/**
		 * Reads from `host`, unless it is paused. Rejects as soon as the host refuses us,
		 * and says until when (`isPauseError`).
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
