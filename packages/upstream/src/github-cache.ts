import { createHash } from 'node:crypto';

// Keep only the JSON pages we poll. GitHub does not charge authenticated
// conditional GETs against the primary limit when it answers 304.
const polled =
	/^\/repos\/[^/]+\/[^/]+\/(?:pulls|issues|milestones|commits\/[^/]+\/(?:check-runs|status))$/;
const MAX_BYTES = 16 * 1024 * 1024;
type Page = { body: ArrayBuffer; headers: Headers; etag: string };

export function createGitHubCache() {
	const pages = new Map<string, Page>();
	let bytes = 0;

	function remove(key: string) {
		const page = pages.get(key);
		if (page) bytes -= page.body.byteLength;
		pages.delete(key);
	}

	return async function fetchPage(input: string | URL | Request, init?: RequestInit) {
		const request = input instanceof Request ? input : undefined;
		const url = new URL(request?.url ?? String(input));
		if (
			url.origin !== 'https://api.github.com' ||
			!polled.test(url.pathname) ||
			(init?.method ?? request?.method ?? 'GET').toUpperCase() !== 'GET'
		)
			return globalThis.fetch(input, init);

		const headers = new Headers(init?.headers ?? request?.headers);
		if (
			!headers.has('authorization') ||
			headers.has('if-none-match') ||
			headers.has('if-modified-since')
		)
			return globalThis.fetch(input, init);

		// Separate credentials and representations without retaining the token.
		const key = createHash('sha256')
			.update(JSON.stringify([url.href, ...headers]))
			.digest('hex');
		const page = pages.get(key);
		if (page) headers.set('if-none-match', page.etag);
		const response = await globalThis.fetch(input, { ...init, headers });
		if (page && response.status === 304) {
			// Keep pagination links from the original page and use the latest rate limits.
			const merged = new Headers(page.headers);
			for (const [name, value] of response.headers) merged.set(name, value);
			return new Response(page.body, { headers: merged });
		}
		if (response.status !== 200) return response;
		const etag = response.headers.get('etag');
		if (!etag || response.headers.get('cache-control')?.includes('no-store')) {
			remove(key);
			return response;
		}
		const body = await response.arrayBuffer();
		remove(key);
		if (body.byteLength && body.byteLength <= MAX_BYTES) {
			for (const oldest of pages.keys()) {
				if (bytes + body.byteLength <= MAX_BYTES && pages.size < 256) break;
				remove(oldest);
			}
			const saved = new Headers(response.headers);
			for (const name of response.headers.keys())
				if (name.startsWith('x-ratelimit-')) saved.delete(name);
			pages.set(key, { body, headers: saved, etag });
			bytes += body.byteLength;
		}
		return new Response(body, { headers: response.headers });
	};
}
