import { expect, it } from 'vitest';

// Both 204 and 500 trigger a picture's fallback. Check the HTTP response too:
// a 500 means the browser test reached the real forge.
it.each([
	'/repos/site/icon',
	'/repos/site/icon?daemon=0',
	'/workspaces/Ada/picture?file&v=1&path=src%2Ficon.svg'
])('returns no picture for %s without a daemon', async (path) => {
	expect((await fetch(path)).status).toBe(204);
});
