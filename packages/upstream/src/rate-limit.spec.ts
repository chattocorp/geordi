import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRateLimits, isPauseError, pauseUntil } from './rate-limit.ts';

const response = (status: number, headers: Record<string, string> = {}) =>
	new Response('{}', { status, headers });

describe('pauseUntil', () => {
	const now = 1_000_000;

	it('waits as long as the forge says', () => {
		expect(pauseUntil(response(403, { 'retry-after': '30' }), '', now)).toBe(now + 30_000);
		expect(pauseUntil(response(429, { 'retry-after': '5' }), '', now)).toBe(now + 5_000);
	});

	it('waits for a used-up budget to reset, even on a response that succeeded', () => {
		const used = { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '2000' };
		expect(pauseUntil(response(403, used), '', now)).toBe(2_000_000);
		expect(pauseUntil(response(200, used), '', now)).toBe(2_000_000);
	});

	it('knows a secondary limit by what it says', () => {
		const body = 'You have exceeded a secondary rate limit.';
		expect(pauseUntil(response(403), body, now)).toBe(now + 60_000);
		expect(pauseUntil(response(429), '', now)).toBe(now + 60_000);
	});

	it('is nothing for answers and other refusals', () => {
		expect(pauseUntil(response(200, { 'x-ratelimit-remaining': '10' }), '', now)).toBeUndefined();
		expect(pauseUntil(response(403), 'Resource not accessible', now)).toBeUndefined();
		expect(pauseUntil(response(404), '', now)).toBeUndefined();
	});
});

describe('createRateLimits', () => {
	afterEach(() => vi.unstubAllGlobals());

	it('pauses after a refusal, says so once, and resumes when the time is up', async () => {
		let now = 1_000_000;
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		vi.stubGlobal('fetch', async () => response(429, { 'retry-after': '10' }));
		const limits = createRateLimits(() => now);
		expect(limits.paused('api.github.com')).toBeNull();
		await limits.fetch('https://api.github.com/search/issues');
		await limits.fetch('https://api.github.com/search/issues');
		expect(limits.paused('api.github.com')).toBe(now + 10_000);
		expect(warn).toHaveBeenCalledTimes(1);
		expect(warn.mock.calls[0][0]).toContain('api.github.com');
		now += 10_000;
		expect(limits.paused('api.github.com')).toBeNull();
		warn.mockRestore();
	});

	it('pauses only the host that refused us', async () => {
		const now = 1_000_000;
		vi.spyOn(console, 'warn').mockImplementation(() => {});
		vi.stubGlobal('fetch', async () => response(429, { 'retry-after': '10' }));
		const limits = createRateLimits(() => now);
		await limits.fetch('https://gitlab.com/api/v4/projects');
		expect(limits.paused('gitlab.com')).toBe(now + 10_000);
		expect(limits.paused('api.github.com')).toBeNull();
		vi.restoreAllMocks();
	});

	it('does not pause reads for a used-up search budget, but does for the budget they use', async () => {
		const now = 1_000_000;
		vi.spyOn(console, 'warn').mockImplementation(() => {});
		const limits = createRateLimits(() => now);
		const used = (resource: string) => ({
			'x-ratelimit-remaining': '0',
			'x-ratelimit-reset': '2000',
			'x-ratelimit-resource': resource
		});
		vi.stubGlobal('fetch', async () => response(200, used('search')));
		await limits.fetch('https://api.github.com/search/issues');
		expect(limits.paused('api.github.com')).toBeNull();
		vi.stubGlobal('fetch', async () => response(200, used('graphql')));
		await limits.fetch('https://api.github.com/graphql');
		expect(limits.paused('api.github.com')).toBe(2_000_000);
		vi.restoreAllMocks();
	});

	it('gives up on a read as soon as its host refuses us', async () => {
		vi.spyOn(console, 'warn').mockImplementation(() => {});
		vi.stubGlobal('fetch', async () => response(403, { 'retry-after': '60' }));
		const limits = createRateLimits(() => 1_000_000);
		const work = vi.fn(async () => {
			await limits.fetch('https://api.github.com/graphql');
			await new Promise(() => {}); // the library, waiting to try again
		});
		const problem = await limits.read('api.github.com', work).catch((error) => error.message);
		expect(isPauseError(problem)).toBe(true);
		// paused now: not even tried
		await expect(limits.read('api.github.com', work)).rejects.toThrow(/rate limiting us/);
		expect(work).toHaveBeenCalledTimes(1);
		expect(await limits.read('gitlab.com', async () => 'fine')).toBe('fine');
		vi.restoreAllMocks();
	});

	describe('while a host is limiting us', () => {
		const url = 'https://api.github.com/repos/a/b/pulls';
		const secondary = () =>
			Response.json({ message: 'You have exceeded a secondary rate limit.' }, { status: 403 });

		function setup(answer: () => Response | Promise<Response>) {
			const time = { now: 1_000_000_000 };
			const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
			const fetch = vi.fn(async () => answer());
			vi.stubGlobal('fetch', fetch);
			return { time, warn, fetch, limits: createRateLimits(() => time.now) };
		}
		afterEach(() => vi.restoreAllMocks());

		it('sends nothing more, and refuses without a time to retry by itself', async () => {
			const { time, warn, fetch, limits } = setup(secondary);
			const first = await limits.fetch(url);
			const second = await limits.fetch('https://api.github.com/graphql', { method: 'POST' });
			expect(fetch).toHaveBeenCalledTimes(1);
			for (const refused of [first, second]) {
				expect(refused.status).toBe(429);
				expect(refused.headers.get('retry-after')).toBeNull();
				expect(refused.headers.get('x-ratelimit-reset')).toBe(String(time.now / 1000 + 60));
			}
			expect(warn.mock.calls[0][0]).toContain('403 for GET /repos/a/b/pulls; too much at once');
			expect(warn.mock.calls[0][0]).toContain('exceeded a secondary rate limit');
			time.now += 60_000;
			await limits.fetch(url);
			expect(fetch).toHaveBeenCalledTimes(2);
		});

		it('pauses longer each time it is refused again, and forgets that after a while', async () => {
			const { time, limits } = setup(secondary);
			const pauses: number[] = [];
			for (let i = 0; i < 6; i++) {
				await limits.fetch(url);
				const until = limits.paused('api.github.com')!;
				pauses.push((until - time.now) / 60_000);
				time.now = until;
			}
			expect(pauses).toEqual([1, 2, 4, 8, 15, 15]);
			time.now += 5 * 60_000;
			await limits.fetch(url);
			expect(limits.paused('api.github.com')).toBe(time.now + 60_000);
		});

		it('counts requests refused together as one refusal', async () => {
			const { time, warn, limits } = setup(secondary);
			await Promise.all([limits.fetch(url), limits.fetch(url), limits.fetch(url)]);
			expect(warn).toHaveBeenCalledTimes(1);
			expect(limits.paused('api.github.com')).toBe(time.now + 60_000);
		});

		it('still uses the budgets that are not used up', async () => {
			const { fetch, limits } = setup(() =>
				response(200, {
					'x-ratelimit-remaining': '0',
					'x-ratelimit-reset': '1000060',
					'x-ratelimit-resource': 'core'
				})
			);
			expect((await limits.fetch(url)).status).toBe(200);
			expect((await limits.fetch(url)).status).toBe(429);
			expect((await limits.fetch('https://api.github.com/graphql')).status).toBe(200);
			expect(fetch).toHaveBeenCalledTimes(2);
		});

		it('sends a few requests at a time, and lets a waiting one be aborted', async () => {
			const held: (() => void)[] = [];
			const { fetch, limits } = setup(
				() => new Promise<Response>((resolve) => held.push(() => resolve(response(200))))
			);
			const running = Array.from({ length: 9 }, () => limits.fetch(url));
			const controller = new AbortController();
			const aborted = limits.fetch(url, { signal: controller.signal });
			await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(8));
			controller.abort(new Error('enough'));
			await expect(aborted).rejects.toThrow('enough');
			held.shift()!();
			await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(9));
			for (const release of held) release();
			await Promise.all(running);
			expect(fetch).toHaveBeenCalledTimes(9);
		});
	});
});
