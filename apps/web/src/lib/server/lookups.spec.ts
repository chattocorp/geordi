import { describe, expect, it, vi } from 'vitest';
import { createLookups, retryAfter, shownOf, type Answer } from './lookups.ts';

type Pull = { title: string };

function setup() {
	const clock = { now: 1_000_000 };
	const tell = vi.fn();
	const warn = vi.fn();
	const lookups = createLookups<{ name: string }, Pull>({
		tell: ({ name }, teams) => tell(name, [...teams]),
		warn: ({ name }, problem) => warn(name, problem),
		now: () => clock.now
	});
	const entry = lookups.entryOf('a', { name: 'a' });
	lookups.want([{ team: 'one', entry }]);
	const answer = (value: Pull | null, failed?: boolean) =>
		lookups.read(entry, async () => ({ value, refreshAfterMs: 60_000, failed }));
	const fail = () => lookups.read(entry, () => Promise.reject(new Error('Offline')));
	return { ...lookups, clock, tell, warn, entry, answer, fail };
}

it('waits longer after each failure, up to ten minutes', () => {
	expect([1, 2, 3, 20].map(retryAfter)).toEqual([20_000, 40_000, 80_000, 600_000]);
});

describe('want', () => {
	it('notes who wants an entry, and says who came and went', () => {
		const { want, entry, entryOf, entries } = setup();
		expect(entryOf('a', { name: 'other' })).toBe(entry);
		const changed = want([
			{ team: 'two', entry },
			{ team: 'three', entry }
		]);
		expect([...entry.teams]).toEqual(['two', 'three']);
		expect(changed.get(entry)).toEqual(new Set(['one', 'two', 'three']));
		want([]);
		expect(entry.teams.size).toBe(0);
		expect(entries.get('a')).toBe(entry);
	});
});

describe('read', () => {
	it('reads once for everyone who asks meanwhile', async () => {
		const { read, entry, isDue } = setup();
		const answer = Promise.withResolvers<Answer<Pull>>();
		const load = vi.fn(() => answer.promise);
		const reads = [read(entry, load), read(entry, load)];
		expect(isDue(entry, 0)).toBe(false);
		answer.resolve({ value: { title: 'Rooms' }, refreshAfterMs: 60_000 });
		await Promise.all(reads);
		expect(load).toHaveBeenCalledOnce();
		expect(shownOf(entry)).toEqual({ title: 'Rooms' });
	});

	it('tells the teams only what is news', async () => {
		const { answer, tell, entry } = setup();
		await answer({ title: 'Rooms' });
		const known = entry.value;
		await answer({ title: 'Rooms' });
		expect(entry.value).toBe(known);
		expect(tell).toHaveBeenCalledExactlyOnceWith('a', ['one']);
		await answer({ title: 'Topics' });
		expect(tell).toHaveBeenCalledTimes(2);
	});

	it('keeps what was known when there is no telling', async () => {
		const { answer, fail, entry, tell, warn } = setup();
		await answer({ title: 'Rooms' });
		await fail();
		await fail();
		await answer(null);
		expect(shownOf(entry)).toEqual({ title: 'Rooms' });
		expect(tell).toHaveBeenCalledOnce();
		expect(warn).toHaveBeenCalledExactlyOnceWith('a', 'Offline');
	});

	it('says that something is unavailable after the second failure', async () => {
		const { fail, entry, tell } = setup();
		await fail();
		expect(shownOf(entry)).toBeUndefined();
		expect(tell).not.toHaveBeenCalled();
		await fail();
		expect(shownOf(entry)).toBeNull();
		expect(tell).toHaveBeenCalledOnce();
	});

	it('is due again after an answer, or later and later after failures', async () => {
		const { answer, fail, entry, isDue, clock } = setup();
		const dueAfter = (ms: number) => {
			const at = clock.now;
			clock.now = at + ms - 1;
			const early = isDue(entry, entry.refreshAfterMs);
			clock.now = at + ms;
			const due = isDue(entry, entry.refreshAfterMs);
			clock.now = at;
			return !early && due;
		};
		await answer({ title: 'Rooms' });
		expect(dueAfter(60_000)).toBe(true);
		await fail();
		expect(dueAfter(20_000)).toBe(true);
		await answer(null, true);
		expect(dueAfter(40_000)).toBe(true);
		await answer(null);
		expect(dueAfter(60_000)).toBe(true);
	});

	it('is stale again if something happens while it is read', async () => {
		const { read, entry } = setup();
		entry.stale = true;
		const reading = read(entry, async () => {
			expect(entry.stale).toBe(false);
			entry.stale = true;
			return { value: null, refreshAfterMs: 0 };
		});
		await reading;
		expect(entry.stale).toBe(true);
	});
});

it('takes what is supplied over a read begun before', async () => {
	const { read, supply, entry, tell } = setup();
	const answer = Promise.withResolvers<Answer<Pull>>();
	const reading = read(entry, () => answer.promise);
	supply(entry, { title: 'New' });
	answer.resolve({ value: { title: 'Old' }, refreshAfterMs: 1 });
	await reading;
	expect(entry).toMatchObject({ value: { title: 'New' }, refreshAfterMs: 0, reading: undefined });
	expect(tell).toHaveBeenCalledOnce();
});
