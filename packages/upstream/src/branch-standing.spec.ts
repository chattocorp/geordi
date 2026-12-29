import type { UpstreamBranch } from '@geordi/protocol';
import { afterEach, describe, expect, it, vi } from 'vitest';

const remote = 'git@github.com:acme/widgets.git';
const branch = 'feat/one';
/** What a daemon says of a pushed branch. */
const facts = (patch: Partial<UpstreamBranch> = {}): UpstreamBranch => ({
	remote,
	local: branch,
	branch,
	sha: 'abc',
	tracked: true,
	defaultBranch: 'main',
	...patch
});

type Pull = {
	number: number;
	state: 'open' | 'closed' | 'merged';
	updatedAt: string;
	branch?: string;
	repo?: string;
	owner?: string;
	checks?: 'PENDING' | 'SUCCESS';
	mergeable?: 'MERGEABLE' | 'CONFLICTING' | 'UNKNOWN';
};

/**
 * A GitHub with some pull requests: signed in, it lists the recent ones of several
 * repositories at once, finds them by branch and reads them in full; anonymously, it lists
 * a repository with a validator. `asked` says what it was asked. `paged`: there are more
 * than the listing holds, which is empty. `gone`: a repository that cannot be read.
 */
async function setup(token = 'fixture') {
	vi.resetModules();
	vi.stubEnv('FORGES_GITHUB_ENABLED', 'true');
	vi.stubEnv('FORGES_GITHUB_TOKEN', token);
	const github = {
		pulls: [] as Pull[],
		paged: false,
		limited: false,
		gone: null as string | null,
		asked: [] as string[]
	};
	const recent = (repo: string) =>
		github.pulls
			.filter((pull) => (pull.repo ?? 'widgets') === repo)
			.toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt));
	const listed = (pull: Pull) => ({
		title: `Pull ${pull.number}`,
		mergeable: pull.mergeable,
		reviewDecision: 'CHANGES_REQUESTED',
		isDraft: true,
		baseRefName: 'main',
		url: `https://github.com/acme/widgets/pull/${pull.number}`,
		number: pull.number,
		state: pull.state.toUpperCase(),
		updatedAt: pull.updatedAt,
		headRefName: pull.branch ?? branch,
		headRefOid: 'abc',
		headRepositoryOwner: { login: pull.owner ?? 'acme' },
		headRepository: { name: pull.repo ?? 'widgets' },
		statusCheckRollup: pull.checks ? { state: pull.checks } : null
	});
	const inFull = (pull: Pull) => ({
		__typename: 'PullRequest',
		id: `PR_${pull.number}`,
		number: pull.number,
		title: `Pull ${pull.number}`,
		url: `https://github.com/acme/widgets/pull/${pull.number}`,
		state: pull.state.toUpperCase(),
		updatedAt: pull.updatedAt,
		headRefName: pull.branch ?? branch,
		baseRefName: 'main',
		...(pull.checks && {
			commits: {
				nodes: [
					{
						commit: {
							statusCheckRollup: {
								state: pull.checks,
								contexts: {
									totalCount: 1,
									checkRunCountsByState: [
										{ state: pull.checks === 'PENDING' ? 'IN_PROGRESS' : 'SUCCESS', count: 1 }
									],
									statusContextCountsByState: []
								}
							}
						}
					}
				]
			}
		}),
		...(pull.mergeable && {
			mergeable: pull.mergeable,
			mergeStateStatus: { MERGEABLE: 'CLEAN', CONFLICTING: 'DIRTY', UNKNOWN: 'UNKNOWN' }[
				pull.mergeable
			]
		})
	});
	vi.stubGlobal('fetch', async (input: string | URL, init?: RequestInit) => {
		const url = new URL(String(input));
		if (github.limited) {
			github.asked.push('refused');
			return Response.json(
				{ message: 'You have exceeded a secondary rate limit.' },
				{ status: 403, headers: { 'retry-after': '3600' } }
			);
		}
		if (url.pathname === '/repos/acme/widgets/pulls') {
			github.asked.push('list');
			return Response.json(
				github.pulls.map((pull) => ({
					number: pull.number,
					title: `Pull ${pull.number}`,
					state: pull.state,
					updated_at: pull.updatedAt,
					created_at: pull.updatedAt,
					user: { login: 'agent' },
					head: { ref: branch, sha: 'abc', repo: { full_name: 'acme/widgets', name: 'widgets' } },
					base: { ref: 'main' }
				}))
			);
		}
		if (url.pathname !== '/graphql') {
			const number = Number(/\/pulls\/(\d+)$/.exec(url.pathname)?.[1]);
			const pull = github.pulls.find((pull) => pull.number === number);
			if (!pull && number) return Response.json({ message: 'Not Found' }, { status: 404 });
			if (!pull) return Response.json({ total_count: 0, check_runs: [], statuses: [] });
			github.asked.push(`read ${number}`);
			return Response.json({
				number,
				title: 'Pull',
				state: pull.state,
				updated_at: pull.updatedAt,
				created_at: pull.updatedAt,
				user: { login: 'agent' },
				head: { ref: branch, sha: 'abc', repo: { full_name: 'acme/widgets', name: 'widgets' } },
				base: { ref: 'main' }
			});
		}
		const { operationName, variables } = JSON.parse(String(init?.body));
		const named = (prefix: string) =>
			Object.keys(variables)
				.filter((name) => new RegExp(`^${prefix}\\d+$`).test(name))
				.map((name) => ({ i: name.slice(1), value: variables[name] }));
		if (operationName === 'RecentPulls') {
			const repos = named('n');
			github.asked.push(`recent ${repos.map(({ value }) => value).join(' ')}`);
			if (repos.some(({ value }) => value === github.gone))
				return Response.json({
					data: null,
					errors: [{ type: 'NOT_FOUND', message: `Could not resolve ${github.gone}` }]
				});
			const data = repos.map(({ i, value }) => [
				`r${i}`,
				{
					pullRequests: {
						pageInfo: { hasNextPage: github.paged },
						nodes: github.paged ? [] : recent(value).map(listed)
					}
				}
			]);
			return Response.json({ data: Object.fromEntries(data) });
		}
		if (operationName === 'BranchPulls') {
			github.asked.push(
				`find ${named('b')
					.map(({ value }) => value)
					.join(' ')}`
			);
			const data = named('b').map(({ i, value }) => {
				const offset = Number(variables[`a${i}`] ?? 0);
				const pulls = recent(variables[`n${i}`]).filter(
					(pull) => (pull.branch ?? branch) === value
				);
				const nodes = pulls.slice(offset, offset + 10).map(listed);
				const end = offset + nodes.length;
				return [
					`r${i}`,
					variables[`n${i}`] === github.gone
						? null
						: {
								pullRequests: {
									nodes,
									pageInfo: { hasNextPage: end < pulls.length, endCursor: String(end) }
								}
							}
				];
			});
			return Response.json({ data: Object.fromEntries(data) });
		}
		github.asked.push(
			`read ${named('k')
				.map(({ value }) => value)
				.join(' ')}`
		);
		const data = named('k').map(({ i, value }) => {
			const pull = github.pulls.find((pull) => pull.number === value);
			return [`t${i}`, { issueOrPullRequest: pull ? inFull(pull) : null }];
		});
		return Response.json({ data: Object.fromEntries(data) });
	});
	const module = await import('./branch-standing.ts');
	/** What was asked since the last time. */
	const asked = () => github.asked.splice(0);
	const changes: [string, string[]][] = [];
	module.onPullsChanged((repo, branches) => changes.push([repo, branches]));
	return { ...module, github, asked, changes };
}

afterEach(() => {
	vi.unstubAllGlobals();
	vi.unstubAllEnvs();
	vi.restoreAllMocks();
});

const day = (hour: number) => `2026-11-18T${String(hour).padStart(2, '0')}:00:00Z`;

describe('sidebar summaries', () => {
	it('uses summaries for earlier branches and refreshes them on an explicit read', async () => {
		const { github, asked, branchPulls } = await setup();
		github.paged = true;
		github.pulls = [
			{ number: 4, state: 'open', updatedAt: day(1), branch: 'old', mergeable: 'CONFLICTING' }
		];
		expect(await branchPulls(remote, ['old', 'gone'], { sidebar: true })).toMatchObject([
			{ number: '4', conflicts: true }
		]);
		expect(asked()).toEqual(['recent widgets', 'find old gone']);
		await branchPulls(remote, ['old'], { fresh: true, sidebar: true });
		expect(asked()).toContain('read 4');
	});

	it('combines repositories and reads the full thread only when opened', async () => {
		const { github, asked, branchStanding } = await setup();
		github.pulls = [
			{ number: 1, state: 'open', updatedAt: day(1), checks: 'PENDING', mergeable: 'CONFLICTING' },
			{ number: 2, state: 'merged', updatedAt: day(2), repo: 'other' }
		];
		const [one, two] = await Promise.all([
			branchStanding('one', facts(), { initial: true }),
			branchStanding('two', facts({ remote: 'git@github.com:acme/other.git' }), { initial: true })
		]);
		expect(one?.pull).toMatchObject({
			number: '1',
			checks: { state: 'pending' },
			review: 'changes_requested',
			conflicts: true
		});
		expect(two?.pull).toMatchObject({ number: '2', mergedHead: 'abc' });
		expect(asked()).toEqual(['recent widgets other', 'find feat/one feat/one']);
		await branchStanding('one', facts(), { includeChecks: true });
		expect(asked()).toContain('read 1');
	});
});

describe('archiveStanding', () => {
	it('checks all branches together without reading reviews or CI', async () => {
		const { github, asked, archiveStanding } = await setup();
		github.pulls = [
			{ number: 1, state: 'closed', updatedAt: day(1) },
			{ number: 2, state: 'open', owner: 'fork', updatedAt: day(2) },
			{ number: 3, state: 'open', branch: 'old', updatedAt: day(1) },
			{ number: 4, state: 'merged', branch: 'old', updatedAt: day(2) }
		];
		expect(await archiveStanding(facts(), ['old', 'linked'], false)).toMatchObject({
			pull: { number: '1', state: 'closed', title: 'Pull 1' },
			others: [{ branch: 'old', number: '3', state: 'open', draft: true }]
		});
		expect(asked()).toEqual(['find feat/one old linked']);
	});

	it('finds an older open pull and refuses an unreadable repository', async () => {
		const { github, archiveStanding } = await setup();
		for (let number = 1; number <= 11; number++)
			github.pulls.push({
				number,
				state: number === 1 ? 'open' : 'closed',
				updatedAt: day(number)
			});
		expect((await archiveStanding(facts(), [], false))?.pull?.number).toBe('1');
		github.gone = 'widgets';
		await expect(archiveStanding(facts(), [], false)).rejects.toThrow(/read/);
	});

	it('skips a never pushed branch but checks a deleted tracked branch', async () => {
		const { asked, archiveStanding } = await setup();
		await archiveStanding(facts({ sha: null, tracked: false }), [], false);
		expect(asked()).toEqual([]);
		await archiveStanding(facts({ sha: null }), [], false);
		expect(asked()).toEqual(['find feat/one']);
	});
});

describe('branchStanding', () => {
	it('finds none where pull requests are not from branches (SourceHut), and does not fail', async () => {
		vi.resetModules();
		const patch = {
			ref: { kind: 'pull_request', number: '7' },
			title: 'A patch from the mailing list',
			state: 'merged',
			reviewers: [],
			raw: null
		};
		const provider = {
			forge: 'sourcehut',
			authKind: 'token',
			baseUrl: 'https://git.sr.ht',
			can: (verb: string) => verb === 'threads.list',
			urlFor: () => undefined,
			threads: {
				list: () => ({
					page: async () => ({ items: [patch], cursor: { token: 'more' } }),
					async *[Symbol.asyncIterator]() {
						yield patch;
					}
				})
			}
		};
		vi.doMock('./registry.ts', () => ({
			limits: { read: (_host: string, work: () => unknown) => work(), paused: () => false },
			forges: async () => ({
				parseUrl: () => ({ provider, repo: { owner: '~acme', name: 'widgets' } })
			})
		}));
		try {
			const { branchStanding, branchPulls } = await import('./branch-standing.ts');
			// as asked before a team is archived: a failure here would refuse that
			for (const fresh of [false, true])
				expect(await branchStanding('w', facts(), { fresh })).toMatchObject({
					forge: 'sourcehut',
					pushed: true,
					pull: null
				});
			expect(await branchPulls(remote, [branch], { fresh: true })).toEqual([]);
		} finally {
			vi.doUnmock('./registry.ts');
			vi.resetModules();
		}
	});

	it('follows a branch through the listing, reading its pull request only when it changed', async () => {
		const { branchStanding, pollPulls, github, asked, changes } = await setup();
		const none = await branchStanding('w', facts(), {}, 1000);
		expect(none).toMatchObject({ pull: null, pushed: true, refreshAfterMs: 300_000 });
		expect(none?.createUrl).toContain('/compare/main...feat');
		expect(asked()).toEqual(['recent widgets']);

		github.pulls.push({ number: 42, state: 'open', updatedAt: day(10) });
		await pollPulls(11_000);
		expect(changes.splice(0)).toEqual([['https://github.com/acme/widgets', [branch]]]);
		const opened = await branchStanding('w', facts(), {}, 11_001);
		expect(opened).toMatchObject({ pull: { number: '42' }, createUrl: null });
		expect(opened?.refreshAfterMs).toBe(60_000);
		expect(asked()).toEqual(['recent widgets', 'read 42']);

		// nothing changed: nobody is told, and it is not read again until a minute on
		await pollPulls(21_000);
		expect(changes).toEqual([]);
		await branchStanding('w', facts(), {}, 21_001);
		expect(asked()).toEqual(['recent widgets']);
		await pollPulls(71_000);
		await branchStanding('w', facts(), {}, 71_002);
		expect(asked()).toEqual(['recent widgets', 'read 42']);

		Object.assign(github.pulls[0], { state: 'merged', updatedAt: day(11) });
		await pollPulls(81_000);
		expect(changes).toHaveLength(1);
		const merged = await branchStanding('w', facts({ sha: null }), {}, 81_001);
		expect(merged).toMatchObject({ pull: { state: 'merged' }, refreshAfterMs: 300_000 });
	});

	it('notices that checks began or ended, and looks often while they run', async () => {
		const { branchStanding, pollPulls, github, asked, changes } = await setup();
		github.pulls.push({ number: 42, state: 'open', updatedAt: day(10), checks: 'PENDING' });
		const pending = await branchStanding('w', facts(), {}, 1000);
		expect(pending?.refreshAfterMs).toBe(10_000);
		asked();
		await branchStanding('w', facts(), {}, 11_000);
		expect(asked()).toEqual(['read 42']);
		github.pulls[0].checks = 'SUCCESS';
		await pollPulls(21_000);
		expect(changes).toHaveLength(1);
		const done = await branchStanding('w', facts(), {}, 21_001);
		expect(done).toMatchObject({ pull: { checks: { state: 'success' } }, refreshAfterMs: 60_000 });
	});

	it('reads an open pull request again when asked, and after a push, whatever the listing says', async () => {
		const { branchStanding, github, asked } = await setup();
		github.pulls.push({ number: 42, state: 'open', updatedAt: day(10) });
		await branchStanding('w', facts(), {}, 1000);
		asked();
		await branchStanding('w', facts(), { fresh: true }, 2000);
		expect(asked()).toEqual(['recent widgets', 'read 42']);
		await branchStanding('w', facts({ sha: 'def' }), {}, 3000);
		expect(asked()).toEqual(['read 42']);
		await branchStanding('w', facts({ sha: 'def' }), {}, 4000);
		expect(asked()).toEqual([]);
	});

	it('keeps what it knew of conflicts while GitHub works it out, and asks again a few times', async () => {
		const { branchStanding, github, asked } = await setup();
		const pull: Pull = { number: 42, state: 'open', updatedAt: day(10), mergeable: 'CONFLICTING' };
		github.pulls.push(pull);
		const look = (at: number) => branchStanding('w', facts(), {}, at);
		expect((await look(1000))?.pull?.conflicts).toBe(true);
		Object.assign(pull, { mergeable: 'UNKNOWN', updatedAt: day(11) });
		const soon: (number | undefined)[] = [];
		asked();
		for (const at of [22_000, 32_000, 43_000, 53_000, 64_000]) {
			const standing = await look(at);
			expect(standing?.pull?.conflicts).toBe(true);
			soon.push(standing?.refreshAfterMs);
		}
		// read at the change and at the next three looks; then as usual, a minute on
		expect(asked().filter((what) => what === 'read 42')).toHaveLength(4);
		expect(soon).toEqual([10_000, 10_000, 10_000, 60_000, 60_000]);
		pull.mergeable = 'MERGEABLE';
		expect((await look(114_000))?.pull?.conflicts).toBe(false);
	});

	it('looks for branches older than the listing with one request', async () => {
		const { branchStanding, github, asked } = await setup();
		github.paged = true;
		github.pulls.push(
			{ number: 41, state: 'merged', updatedAt: day(9) },
			{ number: 42, state: 'open', updatedAt: day(8) },
			{ number: 43, state: 'open', updatedAt: day(10), branch: 'feat/two' }
		);
		const [one, two] = await Promise.all([
			branchStanding('a', facts(), {}, 1000),
			branchStanding('b', facts({ local: 'feat/two', branch: 'feat/two' }), {}, 1000)
		]);
		// the open one, though another was updated since
		expect([one?.pull?.number, two?.pull?.number]).toEqual(['42', '43']);
		expect(asked()).toEqual(['recent widgets', 'find feat/one feat/two', 'read 42 43']);
	});

	it('finds a pull request the listing does not have yet when asked to look now', async () => {
		const { branchStanding, github, asked } = await setup();
		github.paged = true;
		await branchStanding('w', facts(), {}, 1000);
		github.pulls.push({ number: 42, state: 'open', updatedAt: day(10) });
		expect((await branchStanding('w', facts(), {}, 2000))?.pull).toBeNull();
		asked();
		expect((await branchStanding('w', facts(), { fresh: true }, 3000))?.pull?.number).toBe('42');
		expect(asked()).toEqual(['recent widgets', 'find feat/one', 'read 42']);
	});

	it('shares a lookup under way, but not with a call asked to look afresh', async () => {
		const { branchStanding } = await setup();
		const [a, b, c] = await Promise.all([
			branchStanding('w', facts(), {}, 1000),
			branchStanding('w', facts(), {}, 1000),
			branchStanding('w', facts(), { fresh: true }, 1000)
		]);
		expect(b).toBe(a);
		expect(c).not.toBe(a);
	});

	it('keeps what it knew while rate limited, and asks nothing until that is over', async () => {
		const { branchStanding, pollPulls, github, asked } = await setup();
		vi.spyOn(console, 'warn').mockImplementation(() => {});
		github.pulls.push({ number: 42, state: 'merged', updatedAt: day(10) });
		const merged = await branchStanding('w', facts(), {}, 1000);
		asked();
		github.limited = true;
		expect(await branchStanding('w', facts(), {}, 100_000)).toBe(merged);
		expect(await branchStanding('w', facts(), { fresh: true }, 200_000)).toBe(merged);
		await pollPulls(300_000);
		expect(asked()).toEqual(['refused']);
	});

	it('looks only now and then without credentials', async () => {
		const { branchStanding, pollPulls, github, asked } = await setup('');
		github.pulls.push({ number: 42, state: 'open', updatedAt: day(10) });
		const open = await branchStanding('w', facts(), {}, 1000);
		expect(open).toMatchObject({ pull: { number: '42' }, refreshAfterMs: 300_000 });
		asked();
		expect(await branchStanding('w', facts(), { fresh: true }, 200_000)).toBe(open);
		await pollPulls(200_000);
		expect(asked()).toEqual([]);
	});

	it('asks nothing about a branch that is not pushed, or on a forge we do not know', async () => {
		const { branchStanding, pollPulls, asked } = await setup();
		const unpushed = facts({ sha: null, tracked: false });
		expect(await branchStanding('w', unpushed, {}, 123)).toEqual({
			localBranch: branch,
			defaultBranch: 'main',
			checkedAt: 123,
			forge: 'github',
			repo: 'acme/widgets',
			repoUrl: 'https://github.com/acme/widgets',
			branch,
			pushed: false,
			createUrl: null,
			pull: null
		});
		expect(
			await branchStanding('x', facts({ remote: 'git@git.example.invalid:a/b.git' }))
		).toBeNull();
		await pollPulls(1000);
		expect(asked()).toEqual([]);
	});
});

describe('pollPulls', () => {
	const other = 'git@github.com:acme/gadgets.git';

	it('lists every repository in use with one request, for as long as they are', async () => {
		const { branchStanding, branchPulls, pollPulls, github, asked, changes } = await setup();
		await branchStanding('w', facts(), {}, 1000);
		await branchPulls(other, ['feat/two'], {}, 1000);
		asked();
		github.pulls.push({
			number: 7,
			state: 'open',
			updatedAt: day(10),
			repo: 'gadgets',
			branch: 'feat/two'
		});
		await pollPulls(11_000);
		expect(asked()).toEqual(['recent widgets gadgets']);
		expect(changes).toEqual([['https://github.com/acme/gadgets', ['feat/two']]]);
		await branchStanding('w', facts(), {}, 1_000_000);
		asked();
		await pollPulls(1_300_000);
		expect(asked()).toEqual(['recent widgets']);
	});

	it('leaves a repository that cannot be read out of the others’ request for a while', async () => {
		const { branchStanding, pollPulls, github, asked } = await setup();
		github.gone = 'gadgets';
		await branchStanding('w', facts(), {}, 1000);
		await expect(branchStanding('x', facts({ remote: other }), {}, 1000)).rejects.toThrow(
			'gadgets'
		);
		asked();
		await pollPulls(11_000);
		expect(asked()).toEqual(['recent widgets']);
		// asked about together after a while: the one that can be read is, all the same
		await pollPulls(400_000);
		expect(asked()).toEqual(['recent widgets gadgets', 'recent widgets', 'recent gadgets']);
		await pollPulls(411_000);
		expect(asked()).toEqual(['recent widgets']);
	});
});

describe('branchPulls', () => {
	it('finds the pull request of each branch, the open one first, never a fork’s', async () => {
		const { branchPulls, github, asked } = await setup();
		github.pulls.push(
			{ number: 1, state: 'closed', updatedAt: day(11) },
			{ number: 5, state: 'open', updatedAt: day(10) },
			{ number: 2, state: 'merged', updatedAt: day(9), branch: 'feat/two' },
			{ number: 3, state: 'open', updatedAt: day(8), branch: 'feat/three', owner: 'fork' }
		);
		const branches = [branch, 'feat/two', 'feat/three'];
		const found = await branchPulls(remote, branches, {}, 1000);
		expect(found.map(({ number, branch, state }) => [number, branch, state])).toEqual([
			['5', branch, 'open'],
			['2', 'feat/two', 'merged']
		]);
		expect(found[0]).toMatchObject({ title: 'Pull 5', base: 'main' });
		expect(asked()).toEqual(['recent widgets', 'read 5 2']);
		await branchPulls(remote, branches, {}, 2000);
		expect(asked()).toEqual([]);
		// as of now: only what may have changed is read again
		await branchPulls(remote, branches, { fresh: true }, 3000);
		expect(asked()).toEqual(['recent widgets', 'read 5']);
		expect(await branchPulls(remote, [])).toEqual([]);
	});

	it('looks once for a branch older than the listing goes back, and remembers it', async () => {
		const { branchPulls, github, asked } = await setup();
		github.paged = true;
		github.pulls.push({ number: 2, state: 'merged', updatedAt: day(9), branch: 'feat/two' });
		const look = (at: number) => branchPulls(remote, ['feat/two', 'feat/none'], {}, at);
		expect(await look(1000)).toMatchObject([{ number: '2', branch: 'feat/two' }]);
		expect(asked()).toEqual(['recent widgets', 'find feat/two feat/none', 'read 2']);
		expect(await look(30_000)).toHaveLength(1);
		expect(asked()).toEqual(['recent widgets']);
	});
});

describe('numberedPull', () => {
	it('reads those asked about together at once, and has the repository polled', async () => {
		const { numberedPull, pollPulls, github, asked, changes } = await setup();
		github.pulls.push(
			{ number: 1, state: 'open', updatedAt: day(9), branch: 'feat/two' },
			{ number: 2, state: 'merged', updatedAt: day(8) },
			{ number: 3, state: 'open', updatedAt: day(7), checks: 'PENDING' }
		);
		const found = await Promise.all(['1', '2', '3'].map((n) => numberedPull(remote, n, 1000)));
		expect(asked()).toEqual(['recent widgets', 'read 1 2 3']);
		expect(found.map(({ pull }) => [pull?.number, pull?.state, pull?.branch])).toEqual([
			['1', 'open', 'feat/two'],
			['2', 'merged', branch],
			['3', 'open', branch]
		]);
		expect(found[2].refreshAfterMs).toBeLessThan(found[0].refreshAfterMs);
		await pollPulls(11_000);
		github.pulls[0].state = 'merged';
		await pollPulls(21_000);
		expect(asked()).toEqual(['recent widgets', 'recent widgets']);
		expect(changes).toEqual([['https://github.com/acme/widgets', ['feat/two']]]);
	});

	it('notices a finished one reopened, however long ago it was read', async () => {
		const { numberedPull, pollPulls, github, asked, changes } = await setup();
		const pull: Pull = { number: 1, state: 'closed', updatedAt: day(8) };
		github.pulls.push(pull);
		const look = async (at: number) => (await numberedPull(remote, '1', at)).pull?.state;
		const { refreshAfterMs } = await numberedPull(remote, '1', 0);
		asked();
		// Asked about as often as it says, the repository stays polled, and nothing is read.
		let at = 0;
		for (let i = 0; i < 10; i++) {
			expect(await look((at += refreshAfterMs))).toBe('closed');
			await pollPulls(at + 10_000);
		}
		expect(new Set(asked())).toEqual(new Set(['recent widgets']));
		Object.assign(pull, { state: 'open', updatedAt: day(9) });
		await pollPulls(at + 20_000);
		expect(changes).toEqual([['https://github.com/acme/widgets', [branch]]]);
		expect(await look(at + 21_000)).toBe('open');
		expect(asked()).toEqual(['recent widgets', 'read 1']);
	});

	it('notices one reopened before any listing had it', async () => {
		const { numberedPull, github, asked, changes } = await setup();
		const pull: Pull = { number: 1, state: 'closed', updatedAt: day(8) };
		github.pulls.push(pull);
		// Older than the listing goes back.
		github.paged = true;
		expect((await numberedPull(remote, '1', 0)).pull?.state).toBe('closed');
		github.paged = false;
		Object.assign(pull, { state: 'open', updatedAt: day(9), owner: 'fork' });
		asked();
		expect((await numberedPull(remote, '1', 300_000)).pull?.state).toBe('open');
		expect(asked()).toEqual(['recent widgets', 'read 1']);
		// A fork's: no branch of ours is said to have changed.
		expect(changes).toEqual([]);
	});

	it('goes by what a worktree or a branch learnt since, once nobody else knows it', async () => {
		for (const by of ['worktree', 'branch'] as const) {
			const { branchStanding, branchPulls, numberedPull, github, asked } = await setup();
			const pull: Pull = { number: 1, state: 'closed', updatedAt: day(8) };
			github.pulls.push(pull);
			const look = async (at: number) => (await numberedPull(remote, '1', at)).pull?.state;
			expect(await look(0)).toBe('closed');
			Object.assign(pull, { state: 'open', updatedAt: day(9) });
			const learnt =
				by === 'worktree'
					? (await branchStanding('w', facts(), {}, 30_000))?.pull
					: (await branchPulls(remote, [branch], {}, 30_000))[0];
			expect(learnt?.state).toBe('open');
			// Then others were updated, and the listing no longer goes back to it.
			github.paged = true;
			asked();
			expect(await look(60_000)).toBe('open');
			expect(asked()).toEqual(['recent widgets']);
			expect(await look(360_000)).toBe('open');
			Object.assign(pull, { state: 'merged' });
			expect(await look(720_000)).toBe('merged');
		}
	});

	it('does not let a read that began earlier replace what was learnt since', async () => {
		const { branchStanding, numberedPull, github } = await setup();
		const pull: Pull = { number: 1, state: 'closed', updatedAt: day(8) };
		github.pulls.push(pull);
		const answer = globalThis.fetch;
		let release = () => {};
		const held = new Promise<void>((resolve) => (release = resolve));
		let began = () => {};
		const reading = new Promise<void>((resolve) => (began = resolve));
		vi.stubGlobal('fetch', async (...args: Parameters<typeof fetch>) => {
			const response = await answer(...args);
			if (!String(args[1]?.body).includes('RecentPulls') && pull.state === 'closed') {
				began();
				await held;
			}
			return response;
		});
		const early = numberedPull(remote, '1', 0);
		await reading;
		Object.assign(pull, { state: 'open', updatedAt: day(9) });
		expect((await branchStanding('w', facts(), {}, 30_000))?.pull?.state).toBe('open');
		release();
		await early;
		github.paged = true;
		expect((await numberedPull(remote, '1', 60_000)).pull?.state).toBe('open');
	});

	it('tells one that is not there from a forge that cannot be asked', async () => {
		const { numberedPull, github } = await setup();
		vi.spyOn(console, 'warn').mockImplementation(() => {});
		expect((await numberedPull(remote, '9', 1000)).pull).toBeNull();
		expect((await numberedPull('git@example.com:a/b.git', '9', 1000)).pull).toBeNull();
		github.limited = true;
		await expect(numberedPull(remote, '9', 2000)).rejects.toThrow('rate limiting');
	});

	it('takes a finished one from the listing without credentials', async () => {
		const { numberedPull, github, asked } = await setup('');
		github.pulls.push({ number: 2, state: 'closed', updatedAt: day(8) });
		expect((await numberedPull(remote, '2', 1000)).pull).toMatchObject({ number: '2' });
		expect(asked()).toEqual(['list']);
		// Where nothing is polled, asking again is what finds a change.
		Object.assign(github.pulls[0], { state: 'open', updatedAt: day(9) });
		expect((await numberedPull(remote, '2', 300_000)).pull?.state).toBe('open');
		expect(asked()).toEqual(['list', 'read 2']);
	});
});
