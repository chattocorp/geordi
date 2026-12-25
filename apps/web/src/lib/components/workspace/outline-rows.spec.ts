import { expect, it } from 'vitest';
import { pullRow, pullSection, releaseRow } from './outline-rows.ts';

const pull = { number: '7', title: 'Rooms', state: 'open' as const };

it('leads to an open pull request without unfolding the finished ones', () => {
	expect(pullRow(pull)).toEqual(['Pull Requests', 'pull:#7']);
});

it.each(['merged', 'closed'] as const)('leads to a %s pull request through Done', (state) => {
	const finished = { ...pull, state, repoId: 'website' };
	const row = ['Pull Requests', 'pulls:done', 'pull:website#7'];
	expect(pullRow(finished)).toEqual(row);
	expect(pullSection(finished, 'checks')).toEqual([...row, 'checks:pull:website#7']);
	expect(releaseRow('Ada', finished)).toEqual([...row, 'release:Ada']);
});
