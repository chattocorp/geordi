import { expect, it } from 'vitest';
import type { PullRequest } from '@geordi/protocol';
import type { WorktreeStanding } from './standings.ts';
import { reviewable, teamStanding } from './team-standing.ts';

const pull = (number: string, rest: Partial<PullRequest> = {}): PullRequest => ({
	number,
	title: 'Changes',
	base: 'main',
	draft: false,
	url: null,
	state: 'open',
	checks: null,
	review: null,
	...rest
});

const tree = (current: PullRequest | null, others: PullRequest[] = []): WorktreeStanding => ({
	changes: { branch: 'current', files: [], uncommitted: 0, unpushed: 0, landed: false },
	checking: false,
	missing: false,
	unavailable: null,
	upstreamProblem: null,
	version: 1,
	upstream: {
		forge: 'github',
		repo: 'a/b',
		repoUrl: null,
		branch: 'current',
		createUrl: null,
		pushed: true,
		pull: current,
		others: others.map((pr) => ({ ...pr, branch: 'old' }))
	}
});

const merged = tree(pull('4064', { state: 'merged' }));
const ready = pull('4065');
const failing = pull('4066', { checks: { state: 'failure', failed: 1, total: 4, url: null } });

it('counts open PRs once across current, earlier and linked branches', () => {
	const current = tree(ready, [failing]);
	const previous = tree(null, [ready]);
	for (const trees of [
		[current, previous],
		[previous, current]
	]) {
		expect(teamStanding(trees, false)).toMatchObject({
			teamOpenPulls: 2,
			attentionPull: { number: '4066' },
			pull: null,
			actions: [],
			standing: { label: '#4066 · Checks failing', tone: 'danger' }
		});
	}
	expect(teamStanding([merged, previous], false)).toMatchObject({
		teamOpenPulls: 1,
		pull: { number: '4065', branch: 'old' },
		actions: []
	});
	expect(teamStanding([previous, tree(ready)], false)).toMatchObject({
		teamOpenPulls: 1,
		pull: { number: '4065', branch: 'current' },
		actions: []
	});
});

it('counts identical numbers in two repositories separately', () => {
	const other = tree(pull(ready.number, { checks: failing.checks }));
	other.upstream!.repo = 'a/client';
	expect(teamStanding([other, tree(ready)], false)).toMatchObject({
		teamOpenPulls: 2,
		pull: null,
		standing: { tone: 'danger' }
	});
});

it('treats a draft as open and keeps branch-specific actions off the team row', () => {
	const draft = tree(pull('4066', { draft: true }));
	expect(teamStanding([tree(ready), draft], false)).toMatchObject({
		teamOpenPulls: 2,
		standing: { tone: 'neutral' },
		actions: []
	});
	expect(teamStanding([tree(ready)], false)).toMatchObject({
		standing: { tone: 'ok' },
		actions: []
	});
});

it('waits for all checkouts to settle before offering Archive', () => {
	const dirty = tree(null);
	dirty.changes!.uncommitted = 1;
	const unpublished = tree(null);
	unpublished.changes!.unpushed = 1;
	const local = tree(pull('4064', { state: 'merged' }));
	local.changes!.unpushed = null;
	local.changes!.outgoing = { commits: 1, files: [] };
	for (const other of [
		null,
		dirty,
		unpublished,
		local,
		{ ...merged, checking: true },
		{ ...merged, upstreamProblem: 'Offline' },
		tree(pull('7', { state: 'unknown' })),
		tree(null, [pull('7', { state: 'unknown' })])
	]) {
		expect(teamStanding([merged, other], false).actions).toEqual([]);
	}
	expect(teamStanding([merged, tree(null)], true).actions).toEqual([]);
	expect(teamStanding([merged, tree(null)], false, 'failed').actions).toEqual([]);
	expect(teamStanding([merged, tree(null)], false).actions).toMatchObject([{ id: 'archive' }]);
});

it('retains the repository of a single PR in another checkout', () => {
	expect(teamStanding([{ ...tree(ready), repoId: 'client' }], false).pull).toMatchObject({
		number: '4065',
		repoId: 'client'
	});
});

it('tells an interrupted agent, which waits to be resumed, from one that failed', () => {
	expect(teamStanding([merged], false, 'failed').standing).toMatchObject({ tone: 'danger' });
	expect(teamStanding([merged], false, 'interrupted')).toMatchObject({
		standing: { label: 'Interrupted', tone: 'neutral' },
		actions: []
	});
});

it('offers local review only for settled changes that have not landed', () => {
	const local = tree(null);
	expect(reviewable(local)).toBe(false);
	local.changes!.files.push({ path: 'file', status: 'modified', added: 1, removed: 0 });
	expect(reviewable(local)).toBe(true);
	expect(reviewable({ ...local, checking: true })).toBe(false);
	expect(reviewable({ ...local, upstreamProblem: 'Offline' })).toBe(false);
	local.changes!.landed = true;
	expect(reviewable(local)).toBe(false);
	local.changes!.uncommitted = 1;
	expect(reviewable(local)).toBe(true);
});
