import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { IssueBudget, ItemAddress, LookedUpIssue } from '@geordi/upstream';
import { describe, expect, it, vi } from 'vitest';
import { EventStore, type GeordiEvent } from './events/index.ts';
import { createLinkedIssues } from './linked-issues.ts';
import { createRepos } from './repos.ts';
import { createWorkspaces } from './workspaces.ts';

/** The forge's part of `itemAddress`, for tests that need none. */
async function locate(url: string): Promise<ItemAddress | null> {
	const match = /^(https:\/\/forge\.test\/[\w-]+\/[\w-]+)\/(issues|pull)\/(\d+)/i.exec(url);
	if (!match) return null;
	const [canonical, repoUrl, path, number] = match;
	return { kind: path === 'pull' ? 'pull' : 'issue', number, url: canonical, repoUrl };
}
/** When to ask again, signed in and not. */
const SOON = { refreshAfterMs: 600_000, staleAfterMs: 60_000 };
const ANONYMOUS = { refreshAfterMs: 3_600_000, staleAfterMs: 3_600_000 };
const issue = (number: number, repo = 'app') => `https://forge.test/acme/${repo}/issues/${number}`;

function setup() {
	const store = new EventStore<GeordiEvent>(':memory:');
	const repos = createRepos(store);
	const register = () => {
		const path = mkdtempSync(join(tmpdir(), 'geordi-repo-'));
		execFileSync('git', ['init', '-q', path]);
		return repos.register(path).id;
	};
	const [app, site] = [register(), register()];
	const addresses: Record<string, string | null | Error> = {
		[app]: 'https://forge.test/Acme/app/',
		[site]: 'https://forge.test/acme/site'
	};
	const workspaces = createWorkspaces(store, repos, () => true);
	const clock = { now: 1_000_000 };
	const load = vi.fn<(url: string) => Promise<LookedUpIssue>>(async () => ({
		issue: { title: 'Too slow', state: 'open' },
		...SOON
	}));
	const budget: IssueBudget = { host: 'forge.test', atOnce: Infinity, perHour: Infinity };
	const warn = vi.fn();
	const issues = createLinkedIssues({
		workspaces,
		locate,
		address: async (repoId) => {
			const at = addresses[repoId];
			if (at instanceof Error) throw at;
			return at;
		},
		load,
		budget: async () => budget,
		warn,
		now: () => clock.now
	});
	const team = (options: Partial<Parameters<typeof workspaces.create>[0]> = {}) =>
		workspaces.create({
			repoId: app,
			agent: 'claude',
			teamChat: true,
			prompt: '',
			roster: ['Ada', 'Linus'].map((label) => ({
				name: label.toLowerCase(),
				label,
				agent: 'claude' as const,
				description: label
			})),
			...options
		});
	const linked = (id: string, domain = workspaces) =>
		(domain.workspaceChat(id)?.issues ?? []).map(({ url }) => url);
	const link = { url: issue(12), number: '12', repoId: app };
	return {
		link,
		store,
		repos,
		workspaces,
		issues,
		load,
		budget,
		warn,
		clock,
		addresses,
		app,
		site,
		team,
		linked
	};
}

describe('linking', () => {
	it('records links on the team, once each, and replays them', async () => {
		const { store, repos, workspaces, issues, team, linked, app } = setup();
		const lead = team();
		const other = team();
		const member = workspaces.workspaceChat(lead)!.members[1].id;
		await issues.link(lead, issue(12), 'person');
		await issues.link(member, issue(7) + '#comment', member);
		await issues.link(other, issue(12), 'person');
		// the same again, in another case
		await issues.link(lead, issue(12).replace('acme', 'ACME'), 'person');
		expect(linked(lead)).toEqual([issue(12), issue(7)]);
		expect(linked(other)).toEqual([issue(12)]);
		const events = store.readType('workspace.issueLinked');
		expect(events.map(({ actor, data }) => [actor, data])).toEqual([
			['person', { id: lead, url: issue(12), number: '12', repoId: app }],
			[member, { id: lead, url: issue(7), number: '7', repoId: app }],
			['person', { id: other, url: issue(12), number: '12', repoId: app }]
		]);

		await issues.unlink(member, issue(12), member);
		await issues.unlink(lead, issue(12), 'person');
		await issues.unlink(lead, 'nonsense', 'person');
		expect(store.readType('workspace.issueUnlinked')).toHaveLength(1);
		const replayed = createWorkspaces(store, repos, () => true);
		expect(linked(lead, replayed)).toEqual([issue(7)]);
		expect(linked(other, replayed)).toEqual([issue(12)]);
	});

	it('links to a classic workspace, also from a conversation beside its own', async () => {
		const { workspaces, issues, app, linked } = setup();
		const id = workspaces.create({ repoId: app, agent: 'claude', prompt: 'Classic' });
		const aide = workspaces.join(id);
		await issues.link(aide, issue(12), aide);
		expect(linked(id)).toEqual([issue(12)]);
	});

	it('refuses what is no issue of a repository the team works in', async () => {
		const { store, workspaces, issues, team, site, addresses, app, linked } = setup();
		const lead = team();
		const link = (url: string) => issues.link(lead, url, 'person');
		const refusal = (message: RegExp, status = 400) => ({
			status,
			body: { message: expect.stringMatching(message) }
		});
		await expect(link('issue 12')).rejects.toMatchObject(refusal(/not the URL of an issue/));
		await expect(link('https://forge.test/acme/app/pull/3')).rejects.toMatchObject(
			refusal(/pull request/)
		);
		await expect(link(issue(1, 'site'))).rejects.toMatchObject(refusal(/not in a repository/));

		// once an agent of the team works there, its issues are the team's too
		const child = workspaces.agents.start(lead, {
			prompt: 'Update the site',
			repository: site,
			worktree: 'own'
		} as never);
		expect(child).toBeTruthy();
		await link(issue(1, 'site'));
		expect(linked(lead)).toEqual([issue(1, 'site')]);

		addresses[app] = new Error('No daemon is connected');
		await expect(link(issue(12))).rejects.toMatchObject(refusal(/Try again/, 503));
		workspaces.archive(workspaces.workspaceChat(lead)!.members[1].id);
		expect(store.readType('workspace.issueLinked')).toHaveLength(1);
	});

	it('refuses a pull request at the address of an issue, and links what cannot be asked', async () => {
		const { store, issues, load, team, linked, link } = setup();
		const lead = team();
		load.mockResolvedValueOnce({ issue: null, pull: true, ...SOON });
		await expect(issues.link(lead, issue(14), 'person')).rejects.toMatchObject({
			status: 400,
			body: { message: expect.stringMatching(/pull request/) }
		});
		expect(store.readType('workspace.issueLinked')).toEqual([]);
		load.mockResolvedValueOnce({ issue: null, ...SOON });
		await issues.link(lead, issue(12), 'person');
		load.mockRejectedValueOnce(new Error('offline'));
		await issues.link(lead, issue(13), 'person');
		expect(linked(lead)).toEqual([issue(12), issue(13)]);
		expect(issues.describe(link)).toEqual({ ...link, unavailable: true });
	});

	it('leaves out a repository removed meanwhile, until it is registered again', async () => {
		const { store, repos, workspaces, issues, load, team, site, linked } = setup();
		const lead = team();
		const child = workspaces.agents.start(lead, {
			prompt: 'Update the site',
			repository: site,
			worktree: 'own'
		} as never) as { id: string };
		await issues.link(lead, issue(1, 'site'), 'person');
		const link = { url: issue(1, 'site'), number: '1', repoId: site };
		expect(issues.describe(link).title).toBe('Too slow');

		const told: string[] = [];
		issues.subscribe((id) => told.push(id));
		const { promise, resolve } = Promise.withResolvers<LookedUpIssue>();
		load.mockReturnValueOnce(promise);
		const linking = issues.link(lead, issue(2, 'site'), 'person');
		await vi.waitFor(() => expect(load).toHaveBeenCalledTimes(2));
		workspaces.record(child.id, { kind: 'turn.completed' });
		workspaces.archive(child.id);
		const { path } = repos.get(site);
		repos.remove(site);
		resolve({ issue: { title: 'Late', state: 'open' }, ...SOON });
		await expect(linking).rejects.toMatchObject({ status: 409 });
		expect(store.readType('workspace.issueLinked')).toHaveLength(1);

		await issues.tick();
		expect(told).toEqual([lead]);
		expect(issues.describe(link)).toEqual({ ...link, unavailable: true });
		expect(load).toHaveBeenCalledTimes(2);
		repos.register(path);
		await issues.tick();
		expect(issues.describe(link).title).toBe('Too slow');

		repos.remove(site);
		await issues.unlink(lead, issue(1, 'site'), 'person');
		expect(linked(lead)).toEqual([]);
	});

	it('refuses an agent whose access was revoked meanwhile, but not the person', async () => {
		const { store, workspaces, issues, load, app, linked } = setup();
		const { access, agents } = workspaces;
		const client = agents.authenticate(access.issue('Client', [app]))!;
		const { id } = agents.start(client, { prompt: 'Work', repository: app } as never) as {
			id: string;
		};
		await issues.link(id, issue(1), id);
		const { promise, resolve } = Promise.withResolvers<LookedUpIssue>();
		load.mockReturnValueOnce(promise);
		const linking = issues.link(id, issue(2), id);
		await vi.waitFor(() => expect(load).toHaveBeenCalledTimes(2));
		const unlinking = issues.unlink(id, issue(1), id);
		access.revoke(client);
		resolve({ issue: { title: 'Late', state: 'open' }, ...SOON });
		await expect(linking).rejects.toMatchObject({ status: 404 });
		await expect(unlinking).rejects.toMatchObject({ status: 404 });
		expect(store.readType('workspace.issueLinked')).toHaveLength(1);
		expect(store.readType('workspace.issueUnlinked')).toEqual([]);
		await issues.unlink(id, issue(1), 'person');
		expect(linked(id)).toEqual([]);
	});

	it('refuses an archived workspace, and unlinks where the repository cannot be asked', async () => {
		const { issues, workspaces, team, addresses, app, linked } = setup();
		const lead = team();
		await issues.link(lead, issue(12), 'person');
		addresses[app] = null;
		await issues.unlink(lead, issue(12), 'person');
		expect(linked(lead)).toEqual([]);
		workspaces.archive(lead);
		await expect(issues.link(lead, issue(12), 'person')).rejects.toMatchObject({ status: 409 });
	});
});

describe('starting a workspace from an issue', () => {
	it('links it with the creation, in a repository that has it', async () => {
		const { store, issues, team, app, linked } = setup();
		const from = await issues.forNew(app, issue(12));
		const lead = team({ issue: from, prompt: 'Something else entirely' });
		expect(linked(lead)).toEqual([issue(12)]);
		expect(store.readType('workspace.issueLinked')).toHaveLength(1);
	});

	it('starts without it where it is a pull request after all', async () => {
		const { store, issues, load, team, app } = setup();
		load.mockResolvedValue({ issue: null, pull: true, ...SOON });
		expect(await issues.forNew(app, issue(12))).toBeUndefined();
		team({ issue: await issues.forNew(app, issue(12)) });
		expect(store.readType('workspace.issueLinked')).toEqual([]);
		expect(load).toHaveBeenCalledTimes(1);
		// one that cannot be read is linked
		load.mockResolvedValue({ issue: null, ...SOON });
		expect(await issues.forNew(app, issue(13))).toMatchObject({ number: '13' });
	});

	it('starts without it where another repository was picked, or nobody can tell', async () => {
		const { issues, team, site, app, addresses, linked } = setup();
		expect(await issues.forNew(site, issue(12))).toBeUndefined();
		addresses[app] = new Error('No daemon is connected');
		expect(await issues.forNew(app, issue(12))).toBeUndefined();
		expect(await issues.forNew(app, 'nonsense')).toBeUndefined();
		// a number or address in the prompt never links
		expect(linked(team({ prompt: `Fix #12, ${issue(12)}` }))).toEqual([]);
	});
});

describe('how linked issues stand', () => {
	it('asks once for every team, and again when due, telling only of news', async () => {
		const { link, issues, load, clock, team } = setup();
		const [one, two] = [team(), team()];
		const told: string[] = [];
		issues.subscribe((id) => told.push(id));
		expect(issues.describe(link)).toEqual(link);
		await issues.link(one, issue(12), 'person');
		await issues.link(two, issue(12), 'person');
		await issues.tick();
		expect(load).toHaveBeenCalledTimes(1);
		expect(issues.describe(link)).toEqual({ ...link, title: 'Too slow', state: 'open' });

		told.length = 0;
		await issues.tick();
		expect(load).toHaveBeenCalledTimes(1);
		clock.now += 600_000;
		await issues.tick();
		expect(load).toHaveBeenCalledTimes(2);
		expect(told).toEqual([]);
		load.mockResolvedValue({ issue: { title: 'Fast', state: 'closed' }, ...SOON });
		clock.now += 600_000;
		await issues.tick();
		expect(told).toEqual([one, two]);
	});

	it('asks sooner once pull requests of its repository changed', async () => {
		const { link, issues, load, clock, team } = setup();
		await issues.link(team(), issue(12), 'person');
		await vi.waitFor(() => expect(issues.describe(link).state).toBe('open'));
		load.mockResolvedValue({
			issue: { title: 'Too slow', state: 'closed' },
			...SOON
		});
		clock.now += 60_000;
		issues.pullsChanged('https://forge.test/acme/app-two');
		await issues.tick();
		expect(load).toHaveBeenCalledTimes(1);
		issues.pullsChanged('https://forge.test/Acme/app');
		await issues.tick();
		expect(issues.describe(link).state).toBe('closed');
	});

	it('asks about a missing issue no sooner than its forge says, whatever happens there', async () => {
		const { link, issues, load, clock, team } = setup();
		load.mockResolvedValue({ issue: null, ...ANONYMOUS });
		await issues.link(team(), issue(12), 'person');
		for (let minute = 0; minute < 59; minute++) {
			clock.now += 60_000;
			issues.pullsChanged('https://forge.test/acme/app');
			await issues.tick();
		}
		expect(load).toHaveBeenCalledTimes(1);
		expect(issues.describe(link)).toEqual({ ...link, unavailable: true });
		clock.now += 60_000;
		await issues.tick();
		expect(load).toHaveBeenCalledTimes(2);
	});

	it('asks once, however often a missing issue or a pull request is linked', async () => {
		const { issues, load, team } = setup();
		const lead = team();
		load.mockResolvedValue({ issue: null, ...ANONYMOUS });
		for (let i = 0; i < 28; i++) await issues.link(lead, issue(12), 'person');
		expect(load).toHaveBeenCalledTimes(1);
		load.mockResolvedValue({ issue: null, pull: true, ...ANONYMOUS });
		for (let i = 0; i < 3; i++)
			await expect(issues.link(lead, issue(13), 'person')).rejects.toMatchObject({ status: 400 });
		expect(load).toHaveBeenCalledTimes(2);
	});

	it('links without waiting long, and takes the answer when it comes', async () => {
		const { issues, load, team, link, linked } = setup();
		const lead = team();
		const late = Promise.withResolvers<LookedUpIssue>();
		load.mockReturnValueOnce(late.promise);
		load.mockRejectedValue(new Error('offline'));
		vi.useFakeTimers();
		try {
			const linking = issues.link(lead, issue(12), 'person');
			await vi.advanceTimersByTimeAsync(5_000);
			await linking;
		} finally {
			vi.useRealTimers();
		}
		expect(linked(lead)).toEqual([issue(12)]);
		await issues.tick();
		expect(load).toHaveBeenCalledTimes(1);
		const told: string[] = [];
		issues.subscribe((id) => told.push(id));
		late.resolve({ issue: { title: 'Late', state: 'open' }, ...SOON });
		await vi.waitFor(() => expect(issues.describe(link).title).toBe('Late'));
		expect(told).toEqual([lead]);
		expect(load).toHaveBeenCalledTimes(1);
	});

	it('asks anonymously no sooner after a pull request changed', async () => {
		const { issues, load, clock, team } = setup();
		load.mockResolvedValue({ issue: { title: 'Too slow', state: 'open' }, ...ANONYMOUS });
		await issues.link(team(), issue(12), 'person');
		clock.now += 3_000_000;
		issues.pullsChanged('https://forge.test/acme/app');
		await issues.tick();
		expect(load).toHaveBeenCalledTimes(1);
	});

	it('works off a backlog within the budget of its forge, in turn', async () => {
		const { store, repos, workspaces, load, budget, clock, team, app } = setup();
		const lead = team();
		for (let number = 1; number <= 8; number++)
			workspaces.linkIssue(
				lead,
				{ url: issue(number), number: `${number}`, repoId: app },
				'person'
			);
		Object.assign(budget, { atOnce: 2, perHour: 5 });
		// as after a restart
		const issues = createLinkedIssues({
			workspaces: createWorkspaces(store, repos, () => true),
			locate,
			address: async () => null,
			load,
			budget: async () => budget,
			now: () => clock.now
		});
		load.mockResolvedValue({ issue: { title: 'Too slow', state: 'open' }, ...ANONYMOUS });
		const calls = [];
		for (let i = 0; i < 5; i++) {
			await issues.tick();
			calls.push(load.mock.calls.length);
		}
		expect(calls).toEqual([2, 4, 5, 5, 5]);
		clock.now += 3_600_000;
		await issues.tick();
		await issues.tick();
		const asked = load.mock.calls.map(([url]) => Number(url.split('/').at(-1)));
		// those never asked about come before those asked about an hour ago
		expect(asked.slice(0, 8).toSorted()).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
	});

	it('reads one issue once, however its address is written, and survives a listener that throws', async () => {
		const { issues, load, team, warn } = setup();
		issues.subscribe(() => {
			throw new Error('broken');
		});
		await issues.link(team(), issue(12), 'person');
		await issues.link(team(), issue(12).replace('acme', 'ACME'), 'person');
		await issues.tick();
		expect(load).toHaveBeenCalledTimes(1);
		expect(warn).toHaveBeenCalledWith(expect.stringContaining('broken'));
	});

	it('keeps what was known when a lookup fails, and says so only where nothing is', async () => {
		const { link, issues, load, clock, team } = setup();
		load.mockRejectedValueOnce(new Error('offline'));
		await issues.link(team(), issue(12), 'person');
		await issues.tick();
		// once may be a hiccup
		expect(issues.describe(link)).toEqual(link);
		load.mockRejectedValueOnce(new Error('offline'));
		clock.now += 20_000;
		await issues.tick();
		expect(issues.describe(link)).toEqual({ ...link, unavailable: true });
		clock.now += 40_000;
		await issues.tick();
		const known = { ...link, title: 'Too slow', state: 'open' };
		expect(issues.describe(link)).toEqual(known);

		load.mockResolvedValue({ issue: null, ...SOON });
		clock.now += 600_000;
		await issues.tick();
		expect(load).toHaveBeenCalledTimes(4);
		expect(issues.describe(link)).toEqual(known);
	});

	it('does not ask for what is no longer linked, or archived', async () => {
		const { issues, load, clock, team, workspaces } = setup();
		const lead = team();
		await issues.link(lead, issue(12), 'person');
		await issues.tick();
		for (const { id } of workspaces.workspaceChat(lead)!.members.toReversed())
			workspaces.archive(id);
		clock.now += 600_000;
		await issues.tick();
		expect(load).toHaveBeenCalledTimes(1);
	});
});
