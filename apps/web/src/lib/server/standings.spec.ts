import type { Changes, Upstream } from '@geordi/protocol';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createStandings, type Local, type ReportedPull, type Reports } from './standings.ts';

/** Lets pending loads settle. */
const settled = () => new Promise((resolve) => setTimeout(resolve));

const changes = (patch: Partial<Changes> = {}): Changes => ({
	branch: 'geordi/w',
	files: [],
	uncommitted: 0,
	unpushed: 0,
	landed: false,
	...patch
});

const upstream = (patch: Partial<Upstream> = {}): Upstream => ({
	forge: 'github',
	repo: 'a/b',
	repoUrl: null,
	branch: 'geordi/w',
	localBranch: 'geordi/w',
	pushed: true,
	createUrl: null,
	pull: null,
	...patch
});

function setup(ids: string[], { busy = [] as string[], open = [] as string[] } = {}) {
	const state = {
		now: 0,
		connected: true,
		asked: [] as string[],
		local: { changes: changes(), unavailable: null, missing: false } as Local,
		upstream: null as Upstream | null,
		/** Why the forge cannot be asked, if it cannot. */
		offline: null as string | null,
		/** Answers held back until released. */
		held: [] as (() => void)[],
		hold: false,
		watched: [] as string[][],
		warned: [] as string[],
		told: [] as string[]
	};
	const wait = () =>
		state.hold ? new Promise<void>((resolve) => state.held.push(resolve)) : Promise.resolve();
	const standings = createStandings({
		worktrees: () => ids,
		connected: () => state.connected,
		loadLocal: async (id) => {
			state.asked.push(id);
			const answer = state.local;
			await wait();
			return answer;
		},
		loadUpstream: async (id, fresh, branches) => {
			state.asked.push(`${id} upstream${fresh ? '!' : ''}${branches.length ? ` ${branches}` : ''}`);
			const answer = state.upstream && { checkedAt: state.now, ...state.upstream };
			const offline = state.offline;
			await wait();
			if (offline) throw new Error(offline);
			return answer;
		},
		busy: (id) => busy.includes(id),
		open: (id) => open.includes(id),
		watch: (ids) => state.watched.push([...ids]),
		warn: (id, problem) => state.warned.push(`${id}: ${problem}`),
		now: () => state.now
	});
	standings.subscribe((id) => state.told.push(id));
	const release = async () => {
		for (const resolve of state.held.splice(0)) resolve();
		await settled();
	};
	return { standings, state, release };
}

describe('standings', () => {
	it('requires fresh local and upstream answers to validate a queued action', async () => {
		const { standings, state } = setup(['a']);
		state.upstream = upstream();
		expect(await standings.forQueuedAction('a')).toMatchObject({
			changes: { branch: 'geordi/w' },
			upstream: { branch: 'geordi/w' }
		});
		expect(state.asked).toEqual(['a', 'a upstream!']);
		expect(await standings.forQueuedAction('a')).toBeUndefined();
		state.offline = 'Offline';
		expect(await standings.forQueuedAction('a')).toBeUndefined();
		state.offline = null;
		state.local = { changes: null, unavailable: 'No daemon', missing: false };
		expect(await standings.forQueuedAction('a')).toBeUndefined();
	});

	it('checks the latest known branches before archiving a team and refuses a stale answer', async () => {
		const { standings, state } = setup(['a']);
		state.local.changes = changes({ branches: ['old'], extraBranches: ['linked'] });
		state.upstream = upstream();
		await standings.forTeamArchive('a');
		expect(state.asked).toContain('a upstream! old,linked');
		state.now += 30_000;
		state.offline = 'Forge unavailable';
		await expect(standings.forTeamArchive('a')).rejects.toThrow(/verify/);
		state.offline = null;
		state.local = { changes: null, unavailable: 'Daemon offline', missing: false };
		await expect(standings.forTeamArchive('a')).rejects.toThrow(/branches/);
	});

	it('reuses a check for some seconds, unless the branch moved', async () => {
		const { standings, state } = setup(['a']);
		const asked = () => state.asked.filter((each) => each.startsWith('a upstream!')).length;
		state.local.changes = changes({ head: 'one' });
		state.upstream = upstream();
		await standings.forTeamArchive('a');
		await standings.forTeamArchive('a');
		expect(asked()).toBe(1);
		state.now += 1000;
		state.local = { ...state.local, changes: changes({ head: 'two' }) };
		await standings.forTeamArchive('a');
		expect(asked()).toBe(2);
		state.now += 30_000;
		await standings.forTeamArchive('a');
		expect(asked()).toBe(3);
	});

	it('does not reuse a check once a later look found something else', async () => {
		const { standings, state } = setup(['a']);
		state.upstream = upstream();
		await standings.forTeamArchive('a');
		state.now += 1000;
		const pull = { number: '1', state: 'open' } as Upstream['pull'];
		state.upstream = upstream({ pull });
		await standings.look('a', { fresh: true });
		state.now += 1000;
		expect((await standings.forTeamArchive('a')).upstream?.pull).toEqual(pull);
	});

	it('does not ask the forge about merged work, unless there is more than was merged', async () => {
		const { standings, state } = setup(['a']);
		const merged = { number: '1', state: 'merged', mergedHead: 'one' } as Upstream['pull'];
		state.local.changes = changes({ head: 'one' });
		state.upstream = upstream({ pull: merged });
		await standings.look('a', { fresh: true });
		await settled();
		state.offline = 'Forge unavailable';
		expect((await standings.forTeamArchive('a')).upstream?.pull).toEqual(merged);
		state.local = { ...state.local, changes: changes({ head: 'two' }) };
		await expect(standings.forTeamArchive('a')).rejects.toThrow(/verify/);
		state.local = { ...state.local, changes: changes({ head: 'one', branches: ['old'] }) };
		await expect(standings.forTeamArchive('a')).rejects.toThrow(/verify/);
	});

	it('says when the forge limits requests, also if a daemon answers with what it knew', async () => {
		const { standings, state } = setup(['a']);
		state.offline = 'api.github.com is rate limiting us until 2026-12-21T20:11:56.605Z';
		await expect(standings.forTeamArchive('a')).rejects.toThrow(/limiting/);
		state.offline = null;
		state.upstream = upstream({ checkedAt: 7 });
		await standings.forTeamArchive('a');
		state.now += 30_000;
		await expect(standings.forTeamArchive('a')).rejects.toThrow(/limiting/);
	});

	it('stops waiting for a slow forge, and picks up its answer when tried again', async () => {
		const { standings, state, release } = setup(['a']);
		await standings.look('a', { fresh: true });
		await settled();
		vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
		try {
			state.now += 1000;
			state.upstream = upstream();
			const first = expect(standings.forTeamArchive('a')).rejects.toThrow(/taking long/);
			// local Git answers at once, the forge does not
			state.hold = true;
			await vi.advanceTimersByTimeAsync(5_000);
			await first;
		} finally {
			vi.useRealTimers();
		}
		state.hold = false;
		const asked = state.asked.filter((each) => each === 'a upstream!').length;
		const second = standings.forTeamArchive('a');
		await release();
		expect((await second).upstream).toMatchObject({ branch: 'geordi/w' });
		expect(state.asked.filter((each) => each === 'a upstream!')).toHaveLength(asked);
	});

	it('keeps summaries out of file views and gets full data on open and archive', async () => {
		const reads: string[] = [];
		const standings = createStandings({
			worktrees: () => ['a', 'b', 'c'],
			open: (id) => id === 'c',
			loadLocal: async (id, sidebar) => {
				reads.push(id + (sidebar ? ' summary' : ' full'));
				const { files, ...rest } = changes();
				return {
					changes: sidebar ? null : { ...rest, files },
					summary: sidebar ? { ...rest, hasFiles: true, hasOutgoing: false } : undefined,
					missing: false,
					unavailable: null
				};
			},
			loadUpstream: async () => null
		});
		await standings.tick(true);
		expect(standings.sidebar('a')?.changes).toMatchObject({ hasFiles: true });
		expect(standings.state('a')?.changes).toBeNull();
		expect(standings.get('a')?.changes).toBeNull();
		await standings.look('a');
		expect(standings.state('a')?.changes).toEqual(changes());
		await standings.forTeamArchive('b');
		expect(reads).toEqual(['c full', 'a summary', 'b summary', 'a full', 'b full']);
	});

	it('waits for the daemon before starting background worktree reads', async () => {
		const { standings, state } = setup(['a']);
		state.connected = false;
		await standings.tick();
		expect(state.asked).toEqual([]);
		state.connected = true;
		await standings.tick(true);
		expect(state.asked).toEqual(['a', 'a upstream']);
	});

	it('keeps reading branches while the forge is still answering the first batch', async () => {
		const ids = Array.from({ length: 70 }, (_, i) => String(i));
		const branches: (() => void)[] = [];
		const forge = Promise.withResolvers<null>();
		const standings = createStandings({
			worktrees: () => ids,
			loadLocal: async () => ({ changes: changes(), unavailable: null, missing: false }),
			loadUpstream: async (_id, _fresh, _branches, _archive, branchRead) => {
				branches.push(branchRead!);
				return forge.promise;
			}
		});
		const tick = standings.tick();
		expect(branches).toHaveLength(8);
		// Git has answered, but no network request has completed yet.
		branches[0]();
		expect(branches).toHaveLength(9);
		for (const done of branches) done();
		expect(branches).toHaveLength(64);
		forge.resolve(null);
		await tick;
		await settled();
		expect(branches).toHaveLength(ids.length);
		expect(ids.every((id) => standings.get(id))).toBe(true);
	});

	it('checks the open PR first and drains a large startup queue without waiting for ticks', async () => {
		const ids = Array.from({ length: 111 }, (_, i) => String(i));
		const { standings, state, release } = setup(ids, { open: ['110'] });
		state.hold = true;
		void standings.tick(true);
		const reads = () => state.asked.filter((entry) => entry.endsWith(' upstream'));
		expect(reads()).toHaveLength(8);
		expect(reads()[0]).toBe('110 upstream');
		// Completing one PR frees one slot, even without another tick.
		state.held.splice(state.asked.indexOf('110 upstream'), 1)[0]();
		await settled();
		expect(reads()).toHaveLength(9);
		state.hold = false;
		await release();
		expect(reads()).toHaveLength(ids.length);
		expect(ids.every((id) => standings.get(id))).toBe(true);
	});

	it('looks at everything at first: local Git a few at a time, upstream all at once', async () => {
		const { standings, state, release } = setup(['a', 'b', 'c', 'd']);
		expect(standings.get('a')).toBeNull();

		state.hold = true;
		void standings.tick();
		await settled();
		expect(state.asked).toEqual([
			'a',
			'b',
			'c',
			'a upstream',
			'b upstream',
			'c upstream',
			'd upstream'
		]);
		// a look done: the next one starts at once, not on the next tick
		state.hold = false;
		await release();
		expect(state.asked.slice(7)).toEqual(['d']);
		expect(standings.get('a')).toEqual({ changes: changes(), upstream: null });
		expect(standings.state('d')).toMatchObject({ version: 1, checking: false });
		expect(new Set(state.told)).toEqual(new Set(['a', 'b', 'c', 'd']));
		await standings.tick();
		expect(state.asked).toHaveLength(8); // all known, and fresh
	});

	it('asks for the pull requests of the other branches a worktree has been on, again when they change', async () => {
		const { standings, state } = setup(['a']);
		state.local = { ...state.local, changes: changes({ branches: ['feat/one'] }) };
		await standings.tick();
		await settled();
		// the first look upstream went before local Git said
		expect(state.asked).toEqual(['a', 'a upstream', 'a upstream feat/one']);
		state.local = { ...state.local, changes: changes({ branches: ['feat/two', 'feat/one'] }) };
		standings.changed('a');
		await settled();
		await settled();
		expect(state.asked.slice(3)).toEqual(['a', 'a upstream feat/two,feat/one']);
		state.local = {
			...state.local,
			changes: changes({
				branches: ['feat/two', 'feat/one'],
				extraBranches: ['feat/one', 'feat/three']
			})
		};
		standings.changed('a');
		await settled();
		await settled();
		expect(state.asked.slice(5)).toEqual(['a', 'a upstream feat/two,feat/one,feat/three']);
	});

	it('shows local changes whatever the forge does, and says when it cannot be asked', async () => {
		const { standings, state } = setup(['a']);
		state.upstream = upstream({ refreshAfterMs: 10_000 });
		await standings.tick();
		const known = standings.get('a')?.upstream;
		expect(known).toMatchObject({ pushed: true });

		state.offline = 'GitHub is down';
		state.local = { ...state.local, changes: changes({ uncommitted: 2 }) };
		standings.changed('a');
		state.now = 10_000;
		await standings.tick();
		// once may be a hiccup
		expect(standings.state('a')).toMatchObject({
			changes: { uncommitted: 2 },
			upstream: known,
			upstreamProblem: null
		});
		state.now = 20_000;
		await standings.tick();
		expect(standings.state('a')).toMatchObject({
			upstream: known,
			upstreamProblem: 'GitHub is down'
		});
		state.now = 30_000;
		await standings.tick();
		expect(state.warned).toEqual(['a: GitHub is down']);

		state.offline = null;
		state.now = 40_000;
		await standings.tick();
		expect(standings.state('a')).toMatchObject({ upstream: known, upstreamProblem: null });
	});

	it('is not left checking by a forge that never answers, and asks again soon', async () => {
		const { standings, state } = setup(['a']);
		state.offline = 'offline';
		await standings.tick();
		expect(standings.state('a')).toMatchObject({ checking: false, upstream: null });
		state.now = 19_999;
		await standings.tick();
		expect(state.asked).toHaveLength(2);
		state.now++;
		await standings.tick();
		expect(state.asked.slice(2)).toEqual(['a upstream']);
	});

	it('keeps what it knew locally when nobody can say, and asks again soon', async () => {
		const { standings, state } = setup(['a']);
		state.local = { changes: null, unavailable: 'No daemon connected', missing: false };
		await standings.tick();
		expect(standings.state('a')).toMatchObject({
			changes: null,
			unavailable: 'No daemon connected'
		});
		state.now = 5000;
		// a daemon is there: at once
		state.local = { changes: changes({ uncommitted: 1 }), unavailable: null, missing: false };
		await standings.tick(true);
		expect(standings.get('a')?.changes?.uncommitted).toBe(1);

		state.local = { changes: null, unavailable: 'No daemon connected', missing: false };
		state.now = 70_000;
		await standings.tick();
		expect(standings.state('a')).toMatchObject({ changes: { uncommitted: 1 }, version: 2 });
	});

	it('asks nothing upstream about a worktree that is not there', async () => {
		const { standings, state } = setup(['a']);
		state.local = { changes: null, unavailable: 'gone', missing: true };
		await standings.tick();
		await standings.tick();
		expect(state.asked).toEqual(['a', 'a upstream']);
		state.now = 30_000;
		await standings.tick();
		expect(state.asked).toHaveLength(2);
		expect(standings.state('a')).toMatchObject({ missing: true, checking: false });
		// made: the forge is asked at once
		state.local = { changes: changes(), unavailable: null, missing: false };
		standings.changed('a');
		await settled();
		expect(state.asked.slice(2)).toEqual(['a', 'a upstream']);
	});

	it('asks upstream again when what it knows is old: as soon as the daemon says', async () => {
		const { standings, state } = setup(['a']);
		await standings.tick();
		state.now = 2 * 60_000 - 1;
		await standings.tick();
		expect(state.asked.filter((asked) => asked.endsWith('upstream'))).toHaveLength(1);
		state.upstream = upstream({ refreshAfterMs: 10_000 });
		state.now++;
		await standings.tick();
		state.now += 9_999;
		await standings.tick();
		expect(state.asked.filter((asked) => asked.endsWith('upstream'))).toHaveLength(2);
		state.now++;
		await standings.tick();
		expect(state.asked.filter((asked) => asked.endsWith('upstream'))).toHaveLength(3);
	});

	it('keeps a slow batch of looks upstream within its budget across overlapping ticks', async () => {
		const ids = Array.from({ length: 25 }, (_, index) => `w${index}`);
		const { standings, state, release } = setup(ids);
		state.upstream = upstream({ refreshAfterMs: 10_000 });
		for (let round = 0; round < 12; round++) await standings.tick();
		const asked = () => state.asked.filter((entry) => entry.endsWith('upstream')).length;
		expect(asked()).toBe(25);

		state.now = 10_000;
		state.hold = true;
		void standings.tick();
		void standings.tick();
		await settled();
		expect(asked()).toBe(45);
		await release();
		state.now = 19_999;
		void standings.tick();
		await settled();
		expect(asked()).toBe(45);
		state.now = 20_000;
		void standings.tick();
		await settled();
		expect(asked()).toBe(65);
		await release();
	});

	it('looks upstream less often where an agent is at work, unless someone has it open', async () => {
		const { standings, state } = setup(['a', 'b'], { busy: ['a', 'b'], open: ['b'] });
		state.upstream = upstream({ refreshAfterMs: 10_000 });
		await standings.tick();
		state.now = 10_000;
		await standings.tick();
		expect(state.asked.filter((asked) => asked.endsWith('upstream'))).toEqual([
			'b upstream',
			'a upstream',
			'b upstream'
		]);
		state.now = 30_000;
		await standings.tick();
		expect(state.asked.filter((asked) => asked === 'a upstream')).toHaveLength(2);
	});

	it('looks at once at a worktree that changed, and every 15s at one with an agent at work', async () => {
		const { standings, state } = setup(['a', 'b', 'c'], { busy: ['b', 'c'], open: ['c'] });
		await standings.tick();
		const local = () => state.asked.slice(6).filter((asked) => !asked.endsWith('upstream'));

		standings.changed('a');
		standings.changed('b');
		// someone is looking: at once, whoever is at work
		standings.changed('c');
		await settled();
		expect(local()).toEqual(['a', 'c']);
		state.now = 14_999;
		await standings.tick();
		expect(local()).toEqual(['a', 'c']);
		state.now++;
		await standings.tick();
		expect(local()).toEqual(['a', 'c', 'b']);
		// what a daemon missed shows a minute later
		state.now = 60_000;
		await standings.tick();
		// the one someone has open first
		expect(local()).toEqual(['a', 'c', 'b', 'c', 'a', 'b']);
	});

	it('looks first at a worktree someone has open when a daemon connects', async () => {
		const ids = ['a', 'b', 'c', 'd', 'e'];
		const { standings, state, release } = setup(ids, { open: ['e'] });
		// no daemon yet: the open one was tried last
		state.local = { changes: null, unavailable: 'No daemon connected', missing: false };
		await standings.tick();
		await standings.tick();
		state.now = 1000;
		await standings.look('e');
		state.asked = [];

		state.local = { changes: changes(), unavailable: null, missing: false };
		state.hold = true;
		void standings.tick(true);
		await settled();
		const local = () => state.asked.filter((asked) => !asked.includes('upstream'));
		expect(local()).toEqual(['e', 'a', 'b']);
		// one at a time as each finishes, never more than three
		state.held.shift()?.();
		await settled();
		expect(local()).toEqual(['e', 'a', 'b', 'c']);
		state.hold = false;
		await release();
		expect(local()).toEqual(['e', 'a', 'b', 'c', 'd']);
		expect(ids.every((id) => standings.state(id)?.changes)).toBe(true);
	});

	it('follows a look in flight with another when the worktree changes meanwhile', async () => {
		const { standings, state, release } = setup(['a'], { open: ['a'] });
		await standings.tick();
		state.hold = true;
		standings.changed('a');
		standings.changed('a');
		standings.changed('a');
		await settled();
		expect(state.asked.slice(2)).toEqual(['a']);
		state.hold = false;
		await release();
		expect(state.asked.slice(2)).toEqual(['a', 'a']);
		expect(standings.state('a')?.version).toBe(3);
	});

	it('asks upstream at once after a push, and as of now on another branch', async () => {
		const { standings, state, release } = setup(['a'], { open: ['a'] });
		state.local = { ...state.local, changes: changes({ unpushed: 1 }) };
		state.upstream = upstream();
		await standings.tick();
		expect(standings.get('a')?.upstream).toMatchObject({ localBranch: 'geordi/w' });

		state.local = { ...state.local, changes: changes({ unpushed: 0 }) };
		standings.changed('a');
		await settled();
		expect(state.asked.slice(2)).toEqual(['a', 'a upstream']);

		// on another branch: what is known is not about it
		state.local = { ...state.local, changes: changes({ branch: 'other' }) };
		state.hold = true;
		standings.changed('a');
		await settled();
		state.upstream = upstream({ localBranch: 'other', branch: 'other' });
		await release();
		expect(standings.state('a')).toMatchObject({ upstream: null, checking: true });
		expect(state.asked.slice(4)).toEqual(['a', 'a upstream!']);
		state.hold = false;
		await release();
		expect(standings.state('a')).toMatchObject({ upstream: { branch: 'other' }, checking: false });
	});

	it('keeps the pull requests of branches it left while the forge is asked about a new one', async () => {
		const { standings, state, release } = setup(['a'], { open: ['a'] });
		const pull = (number: string, merged = false) => ({
			number,
			title: `#${number}`,
			url: null,
			state: merged ? ('merged' as const) : ('open' as const),
			draft: false,
			base: 'main',
			checks: null,
			review: null
		});
		state.upstream = upstream({
			pull: pull('2', true),
			others: [{ ...pull('1', true), branch: 'old' }]
		});
		await standings.tick();

		state.local = { ...state.local, changes: changes({ branch: 'next' }) };
		state.hold = true;
		standings.changed('a');
		await release();
		const switched = standings.get('a');
		expect(switched).toMatchObject({ changes: null, upstream: null });
		expect(switched?.earlier?.map((p) => [p.number, p.branch])).toEqual([
			['2', 'geordi/w'],
			['1', 'old']
		]);

		// back on a branch it left: that one is no longer earlier
		state.local = { ...state.local, changes: changes({ branch: 'old' }) };
		standings.changed('a');
		await release();
		expect(standings.get('a')?.earlier?.map((p) => p.number)).toEqual(['2']);

		state.hold = false;
		state.upstream = upstream({ localBranch: 'old', branch: 'old', pull: pull('1', true) });
		await standings.look('a', { fresh: true });
		expect(standings.get('a')).toMatchObject({ upstream: { branch: 'old' } });
		expect(standings.get('a')).not.toHaveProperty('earlier');
	});

	it('looks as of now when something may have happened upstream, and says so meanwhile', async () => {
		const { standings, state, release } = setup(['a']);
		state.upstream = upstream({ refreshAfterMs: 10_000 });
		await standings.tick();
		const before = standings.get('a')?.upstream;

		// an ordinary look is under way when the turn ends: its answer no longer counts
		state.hold = true;
		state.now = 10_000;
		void standings.tick();
		await settled();
		const stale = state.held.splice(0);
		state.upstream = upstream({
			refreshAfterMs: 10_000,
			pull: { number: '7' } as Upstream['pull']
		});
		const looked = standings.look('a', { fresh: true, announce: true });
		await settled();
		expect(standings.state('a')).toMatchObject({ checking: true, upstream: before });
		expect(state.asked.at(-1)).toBe('a upstream!');
		state.hold = false;
		await release();
		await looked;
		expect(standings.state('a')).toMatchObject({
			checking: false,
			upstream: { pull: { number: '7' } }
		});
		for (const resolve of stale) resolve();
		await settled();
		expect(standings.get('a')?.upstream?.pull?.number).toBe('7');
	});

	it('shows a merge at once, and drops a look that began before it', async () => {
		const { standings, state, release } = setup(['a']);
		const pull = {
			number: '7',
			title: 'Work',
			url: null,
			state: 'open' as const,
			draft: false,
			base: 'main',
			checks: null,
			review: null
		};
		state.upstream = upstream({ pull });
		await standings.tick();
		// a look already under way when the merge lands, with what was true before it
		state.hold = true;
		state.now = 200_000;
		void standings.tick();
		state.told = [];
		standings.merged('a', '7');
		expect(standings.get('a')?.upstream?.pull?.state).toBe('merged');
		expect(state.told).toEqual(['a']);
		await release();
		expect(standings.get('a')?.upstream?.pull?.state).toBe('merged');
		// another pull request than the one merged is left as it is
		state.told = [];
		standings.merged('a', '8');
		expect(state.told).toEqual([]);
	});

	it('tells nobody of an answer that says nothing new', async () => {
		const { standings, state } = setup(['a']);
		state.upstream = upstream({ refreshAfterMs: 10_000 });
		await standings.tick();
		const known = standings.get('a')?.upstream;
		state.told = [];
		state.now = 10_000;
		await standings.tick();
		expect(state.asked.at(-1)).toBe('a upstream');
		expect(state.told).toEqual([]);
		expect(standings.get('a')?.upstream).toBe(known);
		// still due again a whole interval later, not at once
		state.now = 19_999;
		await standings.tick();
		expect(state.asked.filter((asked) => asked.endsWith('upstream'))).toHaveLength(2);
	});

	it('does not keep asking a daemon that has nothing newer to say', async () => {
		const { standings, state } = setup(['a'], { open: ['a'] });
		state.local = { ...state.local, changes: changes({ unpushed: 1 }) };
		state.upstream = upstream({ refreshAfterMs: 10_000 });
		await standings.tick();
		const asked = () => state.asked.filter((entry) => entry.endsWith('upstream')).length;

		// the daemon's earlier answer again, after a push: due when that one was
		state.upstream = upstream({ refreshAfterMs: 10_000, checkedAt: 0 });
		state.now = 6000;
		state.local = { ...state.local, changes: changes({ unpushed: 0 }) };
		standings.changed('a');
		await settled();
		expect(asked()).toBe(2);
		state.now = 10_000;
		await standings.tick();
		expect(asked()).toBe(3);
		// rate limited: still its old answer, so not again until another interval has passed
		state.now = 12_000;
		await standings.tick();
		expect(asked()).toBe(3);
		state.now = 20_000;
		await standings.tick();
		expect(asked()).toBe(4);
	});

	it('has the worktrees in use watched, again when they change or a daemon reconnects', async () => {
		const ids = ['a', 'b'];
		const { standings, state } = setup(ids);
		await standings.tick();
		await standings.tick();
		expect(state.watched).toEqual([['a', 'b']]);
		ids.push('c');
		await standings.tick();
		await standings.tick(true);
		expect(state.watched).toEqual([
			['a', 'b'],
			['a', 'b', 'c'],
			['a', 'b', 'c']
		]);
	});

	it('forgets worktrees that are no longer in use', async () => {
		const ids = ['a', 'b'];
		const { standings } = setup(ids);
		await standings.tick();
		ids.pop();
		await standings.tick();
		expect(standings.get('a')).not.toBeNull();
		expect(standings.get('b')).toBeNull();
	});
});

describe('toolSaid', () => {
	const repoUrl = 'https://github.com/a/b';

	async function known(patch: Partial<Upstream> = {}) {
		const all = setup(['w']);
		all.state.upstream = upstream({ repoUrl, ...patch });
		await all.standings.look('w');
		all.state.asked = [];
		return all;
	}

	it('looks at once, and once, for a pull request a tool names', async () => {
		const { standings, state } = await known();
		standings.toolSaid('w', `Creating pull request\n${repoUrl}/pull/12\n`);
		await settled();
		expect(state.asked).toContain('w upstream!');
		state.asked = [];
		standings.toolSaid('w', `${repoUrl}/pull/12`);
		await settled();
		expect(state.asked).toEqual([]);
	});

	it('leaves other repositories, and a pull request that is known, alone', async () => {
		const other = await known();
		other.standings.toolSaid('w', 'https://github.com/a/other/pull/12');
		const open = await known({ pull: { number: '12', state: 'open' } as Upstream['pull'] });
		open.standings.toolSaid('w', `${repoUrl}/pull/13`);
		await settled();
		expect([...other.state.asked, ...open.state.asked]).toEqual([]);
	});
});

describe('pullsChanged', () => {
	const repoUrl = 'https://github.com/a/b';
	const looks = (asked: string[]) => asked.filter((entry) => entry.includes('upstream'));

	it('looks at the worktrees that are or were on a branch whose pull request changed', async () => {
		const { standings, state } = setup(['w']);
		state.upstream = upstream({ repoUrl, refreshAfterMs: 300_000 });
		state.local = { ...state.local, changes: changes({ branches: ['geordi/before'] }) };
		await standings.look('w');
		state.asked = [];
		standings.pullsChanged('https://github.com/a/other', ['geordi/w']);
		standings.pullsChanged(repoUrl, ['someone/else']);
		expect(state.asked).toEqual([]);
		standings.pullsChanged(repoUrl, ['geordi/w']);
		await settled();
		expect(looks(state.asked)).toHaveLength(1);
		standings.pullsChanged(repoUrl, ['geordi/before']);
		await settled();
		expect(looks(state.asked)).toHaveLength(2);
	});

	it('leaves a look under way alone, and follows it with another', async () => {
		const { standings, state, release } = setup(['w']);
		state.upstream = upstream({ repoUrl, refreshAfterMs: 300_000 });
		await standings.look('w');
		state.asked = [];
		state.hold = true;
		void standings.look('w', { fresh: true });
		standings.pullsChanged(repoUrl, ['geordi/w']);
		expect(looks(state.asked)).toHaveLength(1);
		state.hold = false;
		await release();
		await standings.tick();
		expect(looks(state.asked)).toHaveLength(2);
		await standings.tick();
		expect(looks(state.asked)).toHaveLength(2);
	});
});

describe('reported pull requests', () => {
	const origin = 'https://github.com/a/b';
	const pull = (number: string, state: 'open' | 'merged' | 'unknown', more = {}) =>
		({ number, state, title: number, branch: 'feat/' + number, ...more }) as ReportedPull;

	function setup(numbers: string[], worktrees: string[] = []) {
		const state = {
			now: 0,
			address: origin as string | null | undefined | Error,
			pulls: new Map<string, ReportedPull>(),
			offline: false,
			/** What a read of a pull request, or the address of the repository `slow`, waits for. */
			held: undefined as Promise<void> | undefined,
			slow: undefined as Promise<void> | undefined,
			asked: [] as string[],
			told: [] as string[],
			worktrees,
			upstream: null as Upstream | null,
			teams: [
				{ team: 't', repoIds: ['r'], pulls: numbers.map((number) => ({ origin, number })) }
			] as Reports[]
		};
		const standings = createStandings({
			worktrees: () => state.worktrees,
			loadLocal: async () => ({ changes: changes(), unavailable: null, missing: false }),
			loadUpstream: async () => state.upstream,
			reports: () => state.teams,
			loadAddress: async (repoId) => {
				if (repoId === 'slow') await state.slow;
				if (state.address instanceof Error) throw state.address;
				return state.address;
			},
			loadPull: async (at, number) => {
				state.asked.push(at === origin ? number : at + number);
				const { offline } = state;
				const found = state.pulls.get(number) ?? null;
				await state.held;
				if (offline) throw new Error('Forge unavailable');
				return { pull: found, refreshAfterMs: 60_000 };
			},
			now: () => state.now
		});
		standings.subscribe((id) => state.told.push(id));
		const tick = async (after = 0) => {
			state.now += after;
			await standings.tick();
			return state.asked.splice(0);
		};
		return { standings, state, tick, read: (n: string) => standings.reported(origin, n) };
	}

	it('includes known reported PRs in reference titles and leaves out unknown states', async () => {
		const { standings, state, tick } = setup(['1', '2']);
		const listed = [{ id: 't', worktreeId: 't', repoId: 'r' }];
		state.pulls.set('1', pull('1', 'merged')).set('2', pull('2', 'unknown'));
		expect(standings.referencePulls(listed)).toEqual([]);
		await tick();
		expect(standings.referencePulls(listed)).toEqual([
			expect.objectContaining({ repoId: 'r', number: '1', state: 'merged' })
		]);
	});

	it('looks them up in the background, the latest first, and once for all teams', async () => {
		const { state, tick, read } = setup(['1', '2']);
		state.pulls.set('1', pull('1', 'merged')).set('2', pull('2', 'open'));
		state.teams.push({ ...state.teams[0], team: 'other' });
		expect(read('1')).toBeUndefined();
		expect(await tick()).toEqual(['2', '1']);
		expect(read('1')?.state).toBe('merged');
		expect(read('2')?.state).toBe('open');
		expect(new Set(state.told)).toEqual(new Set(['t', 'other']));
		// Then now and then. Nobody is told of the same answer twice.
		state.told = [];
		expect(await tick(59_000)).toEqual([]);
		expect(await tick(1000)).toEqual(['2', '1']);
		expect(state.told).toEqual([]);
	});

	it('looks at one again when its branch is listed as changed, finished or not', async () => {
		const { standings, state, tick, read } = setup(['1', '2']);
		state.pulls.set('1', pull('1', 'merged')).set('2', pull('2', 'open'));
		await tick();
		state.pulls.set('1', pull('1', 'open'));
		standings.pullsChanged('https://github.com/other/b', ['feat/2']);
		standings.pullsChanged(origin, ['feat/1']);
		expect(await tick(2000)).toEqual(['1']);
		expect(read('1')?.state).toBe('open');
	});

	it('does not know a repository until someone can say, and asks for nothing elsewhere', async () => {
		const { standings, state, tick, read } = setup(['1']);
		state.pulls.set('1', pull('1', 'open'));
		state.teams[0].pulls.push({ origin: 'https://github.com/other/b', number: '1' });
		// No daemon yet, for however long.
		state.address = undefined;
		for (let i = 0; i < 5; i++) expect(await tick(60_000)).toEqual([]);
		expect(standings.address('r')).toBeUndefined();
		state.address = origin;
		expect(await tick(2000)).toEqual(['1']);
		expect(standings.address('r')).toBe(origin);
		expect(read('1')?.state).toBe('open');
		expect(standings.reported('https://github.com/other/b', '1')).toBeUndefined();
		// What was known of it stands while it cannot be said.
		state.address = new Error('git failed');
		for (let i = 0; i < 3; i++) await tick(3_600_000);
		expect(standings.address('r')).toBe(origin);
	});

	it('does not take a repository for one on no forge, however often asking fails', async () => {
		const { standings, state, tick } = setup(['1']);
		state.address = new Error('git failed');
		for (let i = 0; i < 4; i++) await tick(3_600_000);
		expect(standings.address('r')).toBeUndefined();
		state.address = null;
		await tick(3_600_000);
		expect(standings.address('r')).toBeNull();
	});

	it('keeps what it knew when a lookup fails, and says so only of what it never knew', async () => {
		const { state, tick, read } = setup(['1']);
		state.offline = true;
		await tick();
		// Once may be a hiccup.
		expect(read('1')).toBeUndefined();
		expect(await tick(2000)).toEqual([]);
		await tick(20_000);
		expect(read('1')).toBeNull();
		expect(state.told).toContain('t');
		// Asked less and less often, and there once the forge is.
		expect(await tick(20_000)).toEqual([]);
		state.offline = false;
		state.pulls.set('1', pull('1', 'open'));
		expect(await tick(20_000)).toEqual(['1']);
		expect(read('1')?.state).toBe('open');
		state.offline = true;
		for (let i = 0; i < 3; i++) await tick(3_600_000);
		expect(read('1')?.state).toBe('open');
	});

	it('keeps the last known state while the forge gives none, and asks again', async () => {
		const { state, tick, read } = setup(['1']);
		state.pulls.set('1', pull('1', 'open'));
		await tick();
		state.pulls.set('1', pull('1', 'unknown'));
		expect(await tick(60_000)).toEqual(['1']);
		expect(read('1')?.state).toBe('open');
		state.pulls.set('1', pull('1', 'merged'));
		expect(await tick(20_000)).toEqual(['1']);
		expect(read('1')?.state).toBe('merged');
	});

	it('says at once when the repository has no such pull request', async () => {
		const { tick, read } = setup(['1']);
		await tick();
		expect(read('1')).toBeNull();
	});

	it('leaves those of a worktree to its standing, and keeps them once it is archived', async () => {
		const { state, tick, read } = setup(['1'], ['w']);
		state.upstream = upstream({ repoUrl: origin, pull: pull('1', 'open'), branch: 'feat/1' });
		state.pulls.set('1', pull('1', 'open'));
		await tick();
		await tick(2000);
		expect(await tick(3_600_000)).toEqual([]);
		expect(read('1')).toMatchObject({ state: 'open', branch: 'feat/1' });
		state.worktrees = [];
		state.offline = true;
		await tick(2000);
		expect(read('1')).toMatchObject({ state: 'open' });
	});

	it.each([
		['an older answer', false],
		['a failure', true]
	])('does not let %s replace what a worktree said meanwhile', async (_, offline) => {
		const { state, tick, read } = setup(['1']);
		const { promise, resolve } = Promise.withResolvers<void>();
		state.held = promise;
		state.offline = offline;
		state.pulls.set('1', pull('1', 'open'));
		state.upstream = upstream({ repoUrl: origin, pull: pull('1', 'merged'), branch: 'feat/1' });
		const first = tick();
		await settled();
		expect(state.asked).toEqual(['1']);
		// A worktree's standing is adopted, then forgotten, while the read is still under way.
		state.worktrees = ['w'];
		for (let i = 0; i < 2; i++) {
			void tick(2000);
			await settled();
		}
		expect(read('1')?.state).toBe('merged');
		// Dropped with the first tick, no longer counted on with the second.
		state.worktrees = [];
		for (let i = 0; i < 2; i++) {
			void tick(2000);
			await settled();
		}
		resolve();
		await first;
		await settled();
		expect(read('1')?.state).toBe('merged');
		// Nor is it due again for that.
		state.asked = [];
		expect(await tick(20_000)).toEqual([]);
	});

	it('keeps what a later tick learnt when an earlier one ends after it', async () => {
		const { state, tick, read } = setup(['1']);
		state.pulls.set('1', pull('1', 'open')).set('2', pull('2', 'merged'));
		await tick();
		const { promise, resolve } = Promise.withResolvers<void>();
		state.slow = promise;
		const [team] = state.teams;
		state.teams = [team, { team: 'other', repoIds: ['slow'], pulls: [] }];
		const slow = tick(2000);
		await settled();
		state.teams = [{ ...team, pulls: [...team.pulls, { origin, number: '2' }] }, state.teams[1]];
		expect(await tick(2000)).toEqual(['2']);
		resolve();
		await slow;
		expect(read('2')?.state).toBe('merged');
		expect(await tick(2000)).toEqual([]);
	});
});

describe('reported pull requests, read from a forge', () => {
	afterEach(() => {
		vi.unstubAllGlobals();
		vi.unstubAllEnvs();
	});

	it('keeps one that a worktree saw reopened, after the worktree is gone', async () => {
		vi.resetModules();
		vi.stubEnv('FORGES_GITHUB_ENABLED', 'true');
		vi.stubEnv('FORGES_GITHUB_TOKEN', 'fixture');
		const github = { state: 'CLOSED', updatedAt: '2026-11-18T08:00:00Z', listed: true };
		const reads: string[] = [];
		vi.stubGlobal('fetch', async (_: unknown, init?: RequestInit) => {
			const { operationName, variables } = JSON.parse(String(init?.body));
			const { listed, ...changing } = github;
			const pull = { number: 1, headRefName: 'feat/1', headRefOid: 'abc', ...changing };
			const ours = { headRepositoryOwner: { login: 'a' }, headRepository: { name: 'b' } };
			if (operationName === 'RecentPulls') {
				const nodes = listed ? [{ ...pull, ...ours }] : [];
				const pullRequests = { pageInfo: { hasNextPage: !listed }, nodes };
				return Response.json({ data: { r0: { pullRequests } } });
			}
			reads.push(github.state);
			const full = { __typename: 'PullRequest', id: 'PR_1', title: 'One', baseRefName: 'main' };
			const url = 'https://github.com/a/b/pull/1';
			const alias = Object.keys(variables)
				.find((name) => /^k\d+$/.test(name))!
				.slice(1);
			return Response.json({
				data: { [`t${alias}`]: { issueOrPullRequest: { ...full, url, ...pull } } }
			});
		});
		const { branchStanding, numberedPull } = await import('@geordi/upstream');

		const origin = 'https://github.com/a/b';
		let time = 0;
		let worktrees: string[] = [];
		const standings = createStandings({
			worktrees: () => worktrees,
			loadLocal: async () => ({ changes: changes(), unavailable: null, missing: false }),
			loadUpstream: (id, fresh) =>
				branchStanding(
					id,
					{
						remote: origin,
						local: 'feat/1',
						branch: 'feat/1',
						sha: 'abc',
						tracked: true,
						defaultBranch: 'main'
					},
					{ fresh },
					time
				),
			reports: () => [{ team: 't', repoIds: ['r'], pulls: [{ origin, number: '1' }] }],
			loadAddress: async () => origin,
			loadPull: (at, number) => numberedPull(at, number, time),
			now: () => time
		});
		const tick = async (after: number) => {
			time += after;
			await standings.tick();
			await standings.tick();
			return standings.reported(origin, '1')?.state;
		};
		expect(await tick(0)).toBe('closed');
		worktrees = ['w'];
		Object.assign(github, { state: 'OPEN', updatedAt: '2026-11-18T09:00:00Z' });
		expect(await tick(60_000)).toBe('open');
		// Others were updated since: the listing no longer goes back to it.
		github.listed = false;
		expect(await tick(60_000)).toBe('open');
		worktrees = [];
		for (let i = 0; i < 5; i++) expect(await tick(300_000)).toBe('open');
		expect(reads[0]).toBe('CLOSED');
		github.state = 'MERGED';
		expect(await tick(300_000)).toBe('merged');
	});
});
