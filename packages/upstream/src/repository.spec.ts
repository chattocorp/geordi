import type { Thread, ThreadQuery } from 'forges';
import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * The module afresh, with GitHub configured from the environment: never the GitHub CLI
 * of the machine the tests run on, which may take seconds to answer.
 */
async function configured() {
	vi.resetModules();
	vi.stubEnv('FORGES_GITHUB_ENABLED', 'true');
	vi.stubEnv('FORGES_GITHUB_TOKEN', 'fixture');
	return import('./repository.ts');
}

describe('checkForge', () => {
	afterEach(() => vi.unstubAllEnvs());

	it('says how the origin stands upstream and keeps secrets out of the result', async () => {
		vi.stubEnv('FORGES_FORGEJO_BASE_URL', 'https://forge.example.test');
		vi.stubEnv('FORGES_FORGEJO_TOKEN', 'test-token');
		const { checkForge } = await configured();
		expect(await checkForge({ url: null })).toEqual({
			status: 'none',
			summary: 'No origin remote'
		});
		expect(await checkForge({ url: null, problem: 'The repository checkout is missing' })).toEqual({
			status: 'problem',
			summary: 'The repository checkout is missing'
		});
		expect(await checkForge({ url: '/tmp/local.git' })).toMatchObject({ status: 'none' });
		const unknown = await checkForge({
			url: 'https://user:test-token@unknown.example.test/team/widgets.git'
		});
		expect(unknown).toEqual({
			status: 'problem',
			summary: 'No forge set up for unknown.example.test',
			setup: true,
			origin: 'https://unknown.example.test/team/widgets.git'
		});
		const origin = { url: 'https://forge.example.test/team/widgets.git' };
		const fetch = vi.spyOn(globalThis, 'fetch');
		try {
			fetch.mockResolvedValueOnce(
				Response.json({ message: 'sensitive error details' }, { status: 404 })
			);
			const hidden = await checkForge(origin);
			expect(hidden).toMatchObject({ status: 'problem', setup: true });
			expect(JSON.stringify([unknown, hidden])).not.toMatch(/test-token|sensitive error|user/);
			fetch.mockResolvedValueOnce(
				Response.json({
					id: 1,
					name: 'widgets',
					full_name: 'team/widgets',
					owner: { login: 'team' }
				})
			);
			expect(await checkForge(origin)).toEqual({
				status: 'ok',
				summary: 'forge.example.test · signed in',
				origin: 'https://forge.example.test/team/widgets.git',
				forge: 'forgejo',
				access: 'credentials'
			});
		} finally {
			fetch.mockRestore();
		}
	});
});

describe('repositoryOverview', () => {
	afterEach(() => {
		vi.doUnmock('./registry.ts');
		vi.resetModules();
	});

	type Fake = { number: string; kind?: 'issue' | 'pull_request'; [field: string]: unknown };
	const thread = ({ number, kind = 'pull_request', ...rest }: Fake) =>
		({
			ref: { kind, number },
			title: `Item ${number}`,
			url: `https://github.com/acme/widgets/${kind === 'issue' ? 'issues' : 'pull'}/${number}`,
			state: 'open',
			isDraft: false,
			reviewers: [],
			author: { login: 'me' },
			raw: null,
			...rest
		}) as unknown as Thread;

	/** The module with a forge that answers from these threads, as `me` unless anonymous. */
	async function withForge(
		threads: Thread[],
		{
			anonymous = false,
			details = threads,
			pages
		}: {
			anonymous?: boolean;
			details?: Thread[];
			pages?: { items: Thread[]; cursor?: string; etag?: string; notModified?: boolean }[];
		} = {}
	) {
		vi.resetModules();
		const listed: ThreadQuery[] = [];
		const searched: string[] = [];
		const provider = {
			baseUrl: 'https://api.github.com',
			authKind: anonymous ? 'anonymous' : 'token',
			can: () => true,
			forge: 'github',
			urlFor: () => null,
			users: { me: async () => ({ login: 'Me' }) },
			search: {
				threads: (query: { text: string; kind: string }) => {
					searched.push(query.text);
					return {
						page: async () => ({
							items: threads.filter(
								(t) => t.ref.kind === query.kind && t.title.includes(query.text)
							)
						})
					};
				}
			},
			threads: {
				list: (_repo: unknown, query: ThreadQuery) => {
					listed.push(query);
					if (pages) {
						const at = typeof query.cursor === 'string' ? Number(query.cursor) : 0;
						return { page: async () => pages[at] };
					}
					const items = threads.filter(
						(t) =>
							t.ref.kind === query.kind &&
							(!query.assignee || t.assignees?.some((a) => a.login === query.assignee))
					);
					return { page: async () => ({ items }) };
				},
				getMany: async (refs: Thread['ref'][]) =>
					refs.map((ref) => ({
						ok: true,
						thread: details.find((t) => t.ref.number === ref.number)
					}))
			}
		};
		vi.doMock('./registry.ts', () => ({
			limits: { read: (_host: string, work: () => unknown) => work() },
			forges: async () => ({
				parseUrl: () => ({ provider, repo: { owner: 'acme', name: 'widgets' } })
			})
		}));
		const module = await import('./repository.ts');
		return { ...module, listed, searched };
	}

	const numbers = (items: { number: string; why?: string }[]) =>
		items.map(({ number, why }) => (why ? `${number}:${why}` : number));

	it('finds the pull request of each of a workspace’s branches, the open one first', async () => {
		const head = (ref: string, owner = 'acme') => ({
			branches: { head: { ref, repo: { owner, name: 'widgets' } }, base: { ref: 'main' } }
		});
		const remote = 'git@github.com:acme/widgets.git';
		const { branchPulls, listed } = await withForge([
			thread({ number: '1', state: 'closed', ...head('feat/one') }),
			thread({ number: '5', ...head('feat/one') }),
			thread({ number: '2', state: 'merged', ...head('feat/two') }),
			// the same name in a fork is someone else's
			thread({ number: '3', ...head('feat/three', 'fork') }),
			thread({ number: '4', kind: 'issue' })
		]);
		const found = await branchPulls(remote, ['feat/one', 'feat/two', 'feat/three']);
		expect(found.map(({ number, branch, state }) => [number, branch, state])).toEqual([
			['5', 'feat/one', 'open'],
			['2', 'feat/two', 'merged']
		]);
		expect(found[0]).toMatchObject({ title: 'Item 5', base: 'main' });
		expect(listed.at(-1)).toMatchObject({ state: 'all', sort: 'updated' });
		// one listing answers for a moment, unless asked afresh
		await branchPulls(remote, ['feat/one']);
		expect(listed).toHaveLength(1);
		await branchPulls(remote, ['feat/one'], { fresh: true });
		expect(listed).toHaveLength(2);
		expect(await branchPulls(remote, [])).toEqual([]);
	});

	it('asks only for a newer listing of a repository’s pull requests, and keeps an unchanged one', async () => {
		const one = thread({
			number: '1',
			branches: { head: { ref: 'feat/one' }, base: { ref: 'main' } }
		});
		const pages: { items: Thread[]; etag?: string; notModified?: boolean }[] = [
			{ items: [one], etag: '"v1"' }
		];
		const details = [one];
		const { branchPulls, listed } = await withForge([], { pages, details });
		const remote = 'git@github.com:acme/widgets.git';
		await branchPulls(remote, ['feat/one']);
		pages[0] = { items: [], notModified: true };
		for (let i = 0; i < 2; i++) {
			const found = await branchPulls(remote, ['feat/one'], { fresh: true });
			expect(found).toMatchObject([{ number: '1' }]);
			expect(listed.at(-1)).toMatchObject({ cursor: { etag: '"v1"' } });
		}
		// checks that finish don't change the listing: they are read all the same
		details[0] = { ...one, checks: { state: 'success' } } as Thread;
		expect(await branchPulls(remote, ['feat/one'], { fresh: true })).toMatchObject([
			{ checks: { state: 'success' } }
		]);
	});

	it('keeps what it found of a branch whose pull request dropped out of the listing', async () => {
		const pages = [
			{
				items: [
					thread({
						number: '2',
						state: 'merged',
						branches: { head: { ref: 'feat/two' }, base: { ref: 'main' } }
					})
				]
			}
		];
		const { branchPulls } = await withForge([], { pages });
		const remote = 'git@github.com:acme/widgets.git';
		expect(await branchPulls(remote, ['feat/two'])).toHaveLength(1);
		pages[0] = { items: [] };
		expect(await branchPulls(remote, ['feat/two'], { fresh: true })).toMatchObject([
			{ number: '2', state: 'merged', branch: 'feat/two' }
		]);
	});

	it('says what needs the viewer, what waits on others, and their drafts', async () => {
		const checks = (state: string) => ({ checks: { state, total: 1, failed: 0 } });
		const { repositoryOverview } = await withForge([
			thread({ number: '1', ...checks('success') }),
			thread({ number: '2', ...checks('failure') }),
			thread({ number: '3', ...checks('pending') }),
			thread({ number: '4', raw: { reviewDecision: 'CHANGES_REQUESTED' } }),
			thread({ number: '5', raw: { reviewDecision: 'REVIEW_REQUIRED' } }),
			thread({ number: '6', isDraft: true }),
			thread({
				number: '7',
				author: { login: 'alice' },
				reviewers: [{ actor: { login: 'me' }, state: 'pending' }]
			}),
			thread({ number: '8', author: { login: 'bob' } }),
			thread({ number: '9', kind: 'issue', assignees: [{ login: 'Me' }] }),
			thread({ number: '10', kind: 'issue', author: { login: 'carol' } })
		]);
		const overview = await repositoryOverview('git@github.com:acme/widgets.git');
		expect(overview.viewer).toBe('Me');
		expect(numbers(overview.needsYou)).toEqual([
			'7:review-requested',
			'4:changes-requested',
			'2:checks-failing',
			'9:assigned',
			'1:ready'
		]);
		expect(numbers(overview.waiting)).toEqual(['3:checks-running', '5:awaiting-review']);
		expect(numbers(overview.drafts)).toEqual(['6']);
		// what is assigned is already there: not again among the newest
		expect(numbers(overview.newIssues)).toEqual(['10']);
		expect(overview.openPulls).toEqual([]);
	});

	it('lists the open pull requests where it cannot tell whose they are', async () => {
		const { repositoryOverview, listed } = await withForge(
			[thread({ number: '1' }), thread({ number: '2', isDraft: true })],
			{ anonymous: true }
		);
		const overview = await repositoryOverview('git@github.com:acme/widgets.git');
		expect(overview.viewer).toBeNull();
		expect(numbers(overview.openPulls)).toEqual(['1', '2']);
		expect(overview.needsYou).toEqual([]);
		expect(listed.some((query) => query.assignee)).toBe(false);
	});

	it('reads on where the forge lists pull requests among issues', async () => {
		const issue = (number: string) => thread({ number, kind: 'issue' });
		const pulls = Array.from({ length: 29 }, (_, i) => thread({ number: String(100 + i) }));
		const { repositoryList, listed } = await withForge([], {
			pages: [
				{ items: [issue('1'), ...pulls], cursor: '1' },
				{ items: [issue('2'), ...pulls], cursor: '2' },
				{ items: [issue('3')] }
			]
		});
		const page = await repositoryList('git@github.com:acme/widgets.git', 'issue', 'closed');
		expect(numbers(page.items)).toEqual(['1', '2', '3']);
		expect(page.next).toBeUndefined();
		expect(listed).toHaveLength(3);
	});

	it('reads what is open whole, every page of it', async () => {
		const page = (from: number) =>
			Array.from({ length: 3 }, (_, i) => thread({ number: String(from + i) }));
		const { repositoryList, listed } = await withForge([], {
			pages: [{ items: page(1), cursor: '1' }, { items: page(4), cursor: '2' }, { items: page(7) }]
		});
		const list = await repositoryList('git@github.com:acme/widgets.git', 'pull', 'open');
		expect(list.items).toHaveLength(9);
		expect(list.next).toBeUndefined();
		expect(list.truncated).toBeUndefined();
		expect(listed.every((query) => query.perPage === 100 && query.state === 'open')).toBe(true);
	});

	it("looks among what is closed through the forge's search", async () => {
		const { repositoryList, searched } = await withForge([
			thread({ number: '1', title: 'Fix the dock', state: 'closed' }),
			thread({ number: '2', title: 'Tidy settings', state: 'closed' })
		]);
		const found = await repositoryList(
			'git@github.com:acme/widgets.git',
			'pull',
			'closed',
			undefined,
			' dock '
		);
		expect(numbers(found.items)).toEqual(['1']);
		expect(searched).toEqual(['dock']);
	});

	it('pages through a list only with tokens it gave out', async () => {
		const { repositoryList } = await withForge([thread({ number: '1' })]);
		const page = await repositoryList('git@github.com:acme/widgets.git', 'pull', 'closed');
		expect(numbers(page.items)).toEqual(['1']);
		await expect(
			repositoryList('git@github.com:acme/widgets.git', 'pull', 'closed', 'made-up')
		).rejects.toThrow(/Open it again/);
	});
});
