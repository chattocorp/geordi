import { afterEach, expect, it, vi } from 'vitest';
import { createReadAhead } from './ahead.ts';

afterEach(() => vi.useRealTimers());

it('can show the cached answer while waiting for an update shared with prefetch', async () => {
	vi.useFakeTimers();
	const cached = createReadAhead<string>();
	const read = vi.fn().mockResolvedValueOnce('before').mockResolvedValueOnce('after');
	await expect(cached('issue', read)).resolves.toBe('before');
	await vi.advanceTimersByTimeAsync(30_000);

	const prefetch = cached('issue', read);
	const onStale = vi.fn();
	const next = cached('issue', read, { onStale });
	expect(onStale).toHaveBeenCalledWith('before');
	await expect(prefetch).resolves.toBe('before');
	await expect(next).resolves.toBe('after');
	expect(read).toHaveBeenCalledTimes(2);
});

it('forces an upstream read even with a fresh cached answer', async () => {
	const cached = createReadAhead<string>();
	const read = vi.fn().mockResolvedValueOnce('before').mockResolvedValueOnce('after');
	await expect(cached('issue', read)).resolves.toBe('before');
	await expect(cached('issue', read, { force: true })).resolves.toBe('after');
});
