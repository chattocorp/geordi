import { describe, expect, it, vi } from 'vitest';
import { builtOn, createAncestry, type Placed } from './ancestry.ts';

// commits as single letters; each history lists what it holds
const history: Record<string, string[]> = {
	main: ['main'], // #4014 was squash-merged: main doesn't hold its commit
	a: ['a'], // #4014's last commit
	b: ['a', 'b'], // #4016's branch, on #4014's
	c: ['a', 'b', 'c'], // #4017's branch, on #4016's
	x: ['main', 'x'] // an unrelated pull request, from main
};
const isAncestor = (_repoId: string, below: string, above: string) =>
	history[above]?.includes(below) ?? false;
const pull = (branch: string, base: string, state: string, tip: string): Placed => ({
	repoId: 'chatto',
	branch,
	base,
	state,
	tip,
	baseSha: 'main'
});

describe('builtOn', () => {
	it('finds the merged pull request a stack built on, after the forge moved its base', () => {
		const merged = pull('room-views', 'main', 'merged', 'a');
		const backend = pull('backend', 'main', 'open', 'b');
		const frontend = pull('frontend', 'backend', 'open', 'c');
		const other = pull('other', 'main', 'open', 'x');
		const found = builtOn([merged, backend, frontend, other], isAncestor);
		expect([...found.values()]).toEqual(['room-views']);
		expect(found.get(backend)).toBe('room-views');
	});

	it('picks the nearest of several merged ones', () => {
		const first = pull('first', 'main', 'merged', 'a');
		const second = pull('second', 'main', 'merged', 'b');
		const third = pull('third', 'main', 'open', 'c');
		const found = builtOn([third, first, second], isAncestor);
		expect(found.get(third)).toBe('second');
		expect(found.get(second)).toBe('first');
	});

	it('leaves one alone whose base already holds the merged one (a merge commit)', () => {
		const merged = pull('room-views', 'main', 'merged', 'a');
		const later = { ...pull('later', 'main', 'open', 'b'), baseSha: 'b' };
		expect(builtOn([merged, later], isAncestor).size).toBe(0);
	});

	it('draws no rail while Git has not said whether the base holds the merged one', () => {
		const merged = pull('room-views', 'main', 'merged', 'a');
		const backend = pull('backend', 'main', 'open', 'b');
		const pending = (repoId: string, below: string, above: string) =>
			above === 'main' ? undefined : isAncestor(repoId, below, above);
		expect(builtOn([merged, backend], pending).size).toBe(0);
		expect(builtOn([merged, { ...backend, baseSha: undefined }], isAncestor).size).toBe(0);
	});

	it('finds the merged one when it is listed twice', () => {
		const merged = pull('room-views', 'main', 'merged', 'a');
		const backend = pull('backend', 'main', 'open', 'b');
		const found = builtOn([merged, { ...merged }, backend], isAncestor);
		expect(found.get(backend)).toBe('room-views');
	});

	it('says nothing while Git has not answered', () => {
		const merged = pull('room-views', 'main', 'merged', 'a');
		const backend = pull('backend', 'main', 'open', 'b');
		expect(builtOn([merged, backend], () => undefined).size).toBe(0);
	});
});

describe('createAncestry', () => {
	it('asks once per repository, keeps the answers and says when they came', async () => {
		const ask = vi.fn(async (_repoId: string, pairs: [string, string][]) =>
			pairs.map(([below, above]) => below < above)
		);
		const ancestry = createAncestry({ ask });
		const changed = vi.fn();
		ancestry.subscribe(changed);
		expect(ancestry.isAncestor('r', 'a', 'b')).toBeUndefined();
		expect(ancestry.isAncestor('r', 'b', 'a')).toBeUndefined();
		ancestry.flush();
		ancestry.flush();
		await vi.waitFor(() => expect(changed).toHaveBeenCalled());
		expect(ask).toHaveBeenCalledTimes(1);
		expect(ask).toHaveBeenCalledWith('r', [
			['a', 'b'],
			['b', 'a']
		]);
		expect(ancestry.isAncestor('r', 'a', 'b')).toBe(true);
		expect(ancestry.isAncestor('r', 'b', 'a')).toBe(false);
	});

	it('waits a minute before asking a repository again after it failed', async () => {
		let time = 0;
		const ask = vi.fn(async () => {
			throw new Error('daemon gone');
		});
		const ancestry = createAncestry({ ask, now: () => time });
		ancestry.isAncestor('r', 'a', 'b');
		ancestry.flush();
		await vi.waitFor(() => expect(ask).toHaveBeenCalledTimes(1));
		await Promise.resolve();
		ancestry.isAncestor('r', 'a', 'b');
		ancestry.flush();
		expect(ask).toHaveBeenCalledTimes(1);
		time = 60_000;
		ancestry.isAncestor('r', 'a', 'b');
		ancestry.flush();
		expect(ask).toHaveBeenCalledTimes(2);
	});

	it('keeps no answer Git could not give, and asks again a minute later', async () => {
		let time = 0;
		const ask = vi.fn(async (_repoId: string, pairs: [string, string][]) => pairs.map(() => null));
		const ancestry = createAncestry({ ask, now: () => time });
		const changed = vi.fn();
		ancestry.subscribe(changed);
		ancestry.isAncestor('r', 'a', 'b');
		ancestry.flush();
		await vi.waitFor(() => expect(changed).toHaveBeenCalled());
		await Promise.resolve();
		expect(ancestry.isAncestor('r', 'a', 'b')).toBeUndefined();
		ancestry.flush();
		expect(ask).toHaveBeenCalledTimes(1);
		time = 60_000;
		ancestry.isAncestor('r', 'a', 'b');
		ancestry.flush();
		expect(ask).toHaveBeenCalledTimes(2);
	});
});
