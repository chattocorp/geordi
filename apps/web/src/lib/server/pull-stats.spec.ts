import { afterEach, describe, expect, it, vi } from 'vitest';
import { complete, createPullStats, withRead } from './pull-stats.ts';

const settled = () => new Promise((resolve) => setTimeout(resolve));
const counts = { files: 60, additions: 474, deletions: 104 };

afterEach(() => void vi.useRealTimers());

describe('createPullStats', () => {
	it('asks once per revision and tells its followers when the answer comes', async () => {
		const read = vi.fn(async () => counts);
		const stats = createPullStats(read);
		const follower = vi.fn();
		stats.subscribe(follower);

		expect(stats.get('chatto', '4081', 'a')).toBeUndefined();
		expect(stats.get('chatto', '4081', 'a')).toBeUndefined();
		await settled();

		expect(read).toHaveBeenCalledTimes(1);
		expect(follower).toHaveBeenCalledTimes(1);
		expect(stats.get('chatto', '4081', 'a')).toEqual(counts);
		expect(read).toHaveBeenCalledTimes(1);

		stats.get('chatto', '4081', 'b');
		expect(read).toHaveBeenCalledTimes(2);
	});

	it('tries a failed read again only after a while', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		const read = vi.fn().mockRejectedValue(new Error('rate limited'));
		const stats = createPullStats(read);
		stats.get('chatto', '1', '');
		await settled();
		stats.get('chatto', '1', '');
		expect(read).toHaveBeenCalledTimes(1);

		vi.setSystemTime(Date.now() + 60_000);
		stats.get('chatto', '1', '');
		expect(read).toHaveBeenCalledTimes(2);
	});

	it('reads an answer again after a while, shows the last one meanwhile, and retries a failure soon', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		const read = vi
			.fn()
			.mockResolvedValueOnce(counts)
			.mockRejectedValueOnce(new Error('offline'))
			.mockResolvedValue(counts);
		const stats = createPullStats(read);
		const follower = vi.fn();
		stats.subscribe(follower);
		stats.get('chatto', '1', '');
		await settled();

		vi.setSystemTime(Date.now() + 10 * 60_000);
		expect(stats.get('chatto', '1', '')).toEqual(counts);
		await settled();
		expect(stats.get('chatto', '1', '')).toEqual(counts);
		expect(read).toHaveBeenCalledTimes(2);

		vi.setSystemTime(Date.now() + 60_000);
		stats.get('chatto', '1', '');
		await settled();
		expect(read).toHaveBeenCalledTimes(3);
		// the same counts again: nothing to tell
		expect(follower).toHaveBeenCalledTimes(1);
	});

	it('keeps what is still asked for, however many there are', async () => {
		const read = vi.fn(async () => counts);
		const stats = createPullStats(read);
		for (let i = 0; i < 1000; i++) stats.get('chatto', String(i), '');
		await settled();
		for (let i = 0; i < 1000; i++) stats.get('chatto', String(i), '');
		expect(read).toHaveBeenCalledTimes(1000);
	});
});

describe('withRead', () => {
	it('fills only the counts the listing lacks', () => {
		expect(withRead({ files: 2, additions: undefined }, counts)).toEqual({
			files: 2,
			additions: 474,
			deletions: 104
		});
		expect(withRead(undefined, counts)).toEqual(counts);
	});
});

describe('complete', () => {
	it('needs all three counts', () => {
		expect(complete({ files: 2, additions: 0, deletions: 0 })).toBe(true);
		expect(complete({ files: 2 })).toBe(false);
		expect(complete(undefined)).toBe(false);
	});
});
