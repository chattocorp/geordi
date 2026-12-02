import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RepositoryOverview } from '@geordi/upstream';
import { createRepositoryHomes } from './repository-home.ts';

const overview = (viewer: string): RepositoryOverview => ({
	viewer,
	webUrl: 'https://github.com/acme/widgets',
	forge: 'github',
	milestones: 0,
	needsYou: [],
	waiting: [],
	drafts: [],
	openPulls: [],
	newIssues: []
});

describe('repository homes', () => {
	const made: { stop(): void }[] = [];
	beforeEach(() => vi.useFakeTimers());
	afterEach(() => {
		for (const homes of made.splice(0)) homes.stop();
		vi.useRealTimers();
	});

	function homes(overviewOf: (remote: string) => Promise<RepositoryOverview>) {
		const sources = {
			repositories: vi.fn(() => ['widgets', 'gadgets']),
			origin: vi.fn(async () => ({ url: 'git@github.com:acme/widgets.git' })),
			overview: vi.fn(overviewOf)
		};
		const homes = createRepositoryHomes(sources, () => Date.now());
		made.push(homes);
		return { sources, homes };
	}

	it('looks when someone opens the page, shows the last answer at once, and looks again only when it is old', async () => {
		const { homes: all, sources } = homes(async () => overview('me'));
		const changed = vi.fn();
		const stop = all.follow('widgets', changed);
		await vi.advanceTimersByTimeAsync(0);
		expect(all.read('widgets')).toMatchObject({
			overview: { viewer: 'me' },
			looking: false
		});
		expect(changed).toHaveBeenCalled();
		stop();

		// back within half a minute: what is known will do
		all.follow('widgets', () => {})();
		expect(sources.overview).toHaveBeenCalledTimes(1);
		await vi.advanceTimersByTimeAsync(30_000);
		const again = all.follow('widgets', () => {});
		expect(all.read('widgets').overview).toBeDefined();
		await vi.advanceTimersByTimeAsync(0);
		expect(sources.overview).toHaveBeenCalledTimes(2);
		again();
	});

	it('looks again every minute while followed, and stops when nobody follows', async () => {
		const { homes: all, sources } = homes(async () => overview('me'));
		const stop = all.follow('widgets', () => {});
		await vi.advanceTimersByTimeAsync(2 * 60_000);
		expect(sources.overview).toHaveBeenCalledTimes(3);
		stop();
		// (short of the background look at every repository, every five minutes)
		await vi.advanceTimersByTimeAsync(2 * 60_000);
		expect(sources.overview).toHaveBeenCalledTimes(3);
	});

	it('keeps what was known when a look fails, and says why', async () => {
		let fail = false;
		const { homes: all } = homes(async () => {
			if (fail) throw new Error('github.com is rate limiting us');
			return overview('me');
		});
		all.follow('widgets', () => {});
		await vi.advanceTimersByTimeAsync(0);
		fail = true;
		await all.refresh('widgets');
		expect(all.read('widgets')).toMatchObject({
			overview: { viewer: 'me' },
			problem: 'github.com is rate limiting us'
		});
		fail = false;
		await all.refresh('widgets');
		expect(all.read('widgets').problem).toBeUndefined();
	});

	it('looks at every repository before anyone opens one, and again every few minutes', async () => {
		const { homes: all, sources } = homes(async () => overview('me'));
		await all.warm();
		expect(all.read('gadgets').overview).toBeDefined();
		expect(sources.overview).toHaveBeenCalledTimes(2);
		// a daemon that connects again soon after: what is known will do
		await all.warm();
		expect(sources.overview).toHaveBeenCalledTimes(2);
		await vi.advanceTimersByTimeAsync(5 * 60_000);
		expect(sources.overview).toHaveBeenCalledTimes(4);
	});

	it('says why where a repository is on no forge', async () => {
		const { homes: all, sources } = homes(async () => overview('me'));
		sources.origin.mockResolvedValue({ url: null } as never);
		await all.refresh('widgets');
		expect(all.read('widgets')).toMatchObject({
			problem: 'This repository has no origin remote.'
		});
		expect(all.read('widgets').overview).toBeUndefined();
	});
});
