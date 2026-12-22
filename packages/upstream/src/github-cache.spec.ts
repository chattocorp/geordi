import { afterEach, expect, it, vi } from 'vitest';
import { createRateLimits } from './rate-limit.ts';

const url = 'https://api.github.com/repos/acme/widgets/commits/abc/check-runs';
const headers = { authorization: 'Bearer fixture' };
afterEach(() => vi.unstubAllGlobals());

it('revalidates checks and keeps pagination, replaces changed results and honours the latest budget', async () => {
	const fetch = vi
		.fn()
		.mockResolvedValueOnce(Response.json([1], { headers: { etag: '"a"', link: 'next' } }))
		.mockResolvedValueOnce(new Response(null, { status: 304 }))
		.mockResolvedValueOnce(Response.json([2], { headers: { etag: '"b"' } }))
		.mockResolvedValueOnce(
			new Response(null, {
				status: 304,
				headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '2000' }
			})
		);
	vi.stubGlobal('fetch', fetch);
	const limits = createRateLimits(() => 1000);
	const read = () => limits.fetch(url, { headers });
	expect(await (await read()).json()).toEqual([1]);
	const again = await read();
	expect(fetch.mock.calls[1][1].headers.get('if-none-match')).toBe('"a"');
	expect(again.headers.get('link')).toBe('next');
	expect(await again.json()).toEqual([1]);
	expect(await (await read()).json()).toEqual([2]);
	expect(await (await read()).json()).toEqual([2]);
	expect(fetch.mock.calls[3][1].headers.get('if-none-match')).toBe('"b"');
	expect(limits.paused('api.github.com')).toBe(2000000);
});

it('keeps pages, credentials and representations separate and leaves writes alone', async () => {
	const fetch = vi.fn(async (_input: unknown, init?: RequestInit) => {
		expect(new Headers(init?.headers).has('if-none-match')).toBe(false);
		return Response.json([], { headers: { etag: '"a"' } });
	});
	vi.stubGlobal('fetch', fetch);
	const limits = createRateLimits();
	await limits.fetch(url, { headers });
	await limits.fetch(url + '?page=2', { headers });
	await limits.fetch(url, { headers: { authorization: 'Bearer another' } });
	await limits.fetch(url, { headers: { ...headers, accept: 'other' } });
	await limits.fetch(url, { headers, method: 'POST' });
	expect(fetch).toHaveBeenCalledTimes(5);
});
