import { execFileSync } from 'node:child_process';
import { mkdtempSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Thread } from 'forges';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { github, MergeMethodRequiredError, type MergeOptions } from 'forges';
import { conflictsOf, summarise } from '@geordi/upstream';
import { countChecks } from '@geordi/protocol';
import { markDraftReady, merge } from './upstream.ts';
import { ensureWorktree } from './worktree.ts';

/** A pull request as `forges` reports it, with only the fields we read. */
const pull = (overrides: Partial<Thread> = {}) =>
	({
		ref: { number: '42' },
		title: 'Add the thing',
		url: 'https://github.com/acme/widgets/pull/42',
		state: 'open',
		isDraft: false,
		reviewers: [],
		branches: { head: { ref: 'geordi/abc' }, base: { ref: 'main' } },
		...overrides
	}) as Thread;

const reviewer = (state: string) => ({ state }) as Thread['reviewers'][number];

describe('summarise', () => {
	it.each([
		[{ mergeStateStatus: 'UNSTABLE' }, true],
		[{ mergeable_state: 'clean' }, true],
		[{ mergeStateStatus: 'BLOCKED' }, false],
		[{ mergeStateStatus: 'UNKNOWN' }, false],
		[{}, false]
	] as const)('identifies pending optional checks from %j', (raw, optional) => {
		const checks = { state: 'pending' as const, total: 3 };
		expect(!!summarise(pull({ raw, checks })).checks?.optionalChecksRunning).toBe(optional);
	});

	it('reports state, target branch and checks', () => {
		const checks = { state: 'failure', total: 18, failed: 2, url: 'https://checks' } as const;
		expect(summarise(pull({ checks, body: 'PR description', isDraft: true }))).toEqual({
			number: '42',
			body: 'PR description',
			title: 'Add the thing',
			url: 'https://github.com/acme/widgets/pull/42',
			state: 'open',
			draft: true,
			base: 'main',
			checks,
			review: null
		});
	});

	it('says how many checks stand how, where that is known', () => {
		const checks = { state: 'pending', total: 5 } as const;
		const counts = countChecks([
			{ state: 'success' },
			{ state: 'success' },
			{ state: 'pending' },
			{ state: 'neutral' },
			{ state: 'unknown' }
		]);
		expect(counts).toEqual({ passed: 2, failed: 0, pending: 1, skipped: 2 });
		expect(summarise(pull({ checks }), { counts }).checks?.counts).toEqual(counts);
		expect(summarise(pull({ checks })).checks).not.toHaveProperty('counts');
	});

	it('shows no checks when there are none', () => {
		expect(summarise(pull()).checks).toBeNull();
		expect(summarise(pull({ checks: { state: 'unknown', total: 0 } })).checks).toBeNull();
	});

	it('lets the most decisive review speak', () => {
		const review = (...states: string[]) =>
			summarise(pull({ reviewers: states.map(reviewer) })).review;
		expect(review('pending', 'approved')).toBe('approved');
		expect(review('approved', 'changes_requested', 'pending')).toBe('changes_requested');
		expect(review('pending', 'commented')).toBe('pending');
		expect(review('commented')).toBeNull();
	});

	it('says whether an open pull request conflicts with its base, where the forge says', () => {
		const conflicts = (raw: unknown, state: Thread['state'] = 'open') =>
			conflictsOf(pull({ raw, state }));
		// GitHub: `mergeable_state`, worked out lazily
		expect(conflicts({ mergeable: false, mergeable_state: 'dirty' })).toBe(true);
		expect(conflicts({ mergeable: false, mergeable_state: 'blocked' })).toBe(false);
		expect(conflicts({ mergeable: null, mergeable_state: 'unknown' })).toBeUndefined();
		// GitLab, then Gitea and Forgejo
		expect(conflicts({ has_conflicts: true, mergeable: true })).toBe(true);
		expect(conflicts({ mergeable: false })).toBe(true);
		expect(conflicts({ mergeable: true })).toBe(false);
		// nothing to go on, or nothing to merge any more
		expect(conflicts({})).toBeUndefined();
		expect(conflicts({ mergeable_state: 'dirty' }, 'merged')).toBeUndefined();
		expect(summarise(pull({ raw: {} }))).not.toHaveProperty('conflicts');
		expect(summarise(pull({ raw: { mergeable_state: 'dirty' } })).conflicts).toBe(true);
	});

	it('says what else keeps an open pull request from being merged, where GitHub says', () => {
		const blocked = (raw: unknown, state: Thread['state'] = 'open') =>
			summarise(pull({ raw, state })).blocked;
		expect(blocked({ mergeStateStatus: 'BLOCKED' })).toBe('rules');
		expect(blocked({ mergeStateStatus: 'BEHIND' })).toBe('behind');
		expect(blocked({ mergeable_state: 'blocked' })).toBe('rules');
		expect(blocked({ mergeStateStatus: 'CLEAN' })).toBeUndefined();
		expect(blocked({ mergeStateStatus: 'UNSTABLE' })).toBeUndefined();
		expect(blocked({ mergeStateStatus: 'BLOCKED' }, 'merged')).toBeUndefined();
		expect(summarise(pull({ raw: {} }))).not.toHaveProperty('blocked');
	});
});

describe('upstream', () => {
	afterEach(() => vi.unstubAllEnvs());

	async function workspace(remote?: string, worktreeId = 'abcdefgh-1') {
		const repoPath = realpathSync(mkdtempSync(join(tmpdir(), 'geordi-up-')));
		const git = (...args: string[]) => execFileSync('git', ['-C', repoPath, ...args]);
		git('init', '-q');
		git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '--allow-empty', '-m', 'init');
		if (remote) git('remote', 'add', 'origin', remote);
		const base = realpathSync(mkdtempSync(join(tmpdir(), 'geordi-base-')));
		const worktree = await ensureWorktree(base, { repoPath, worktreeId });
		return { worktree, ref: { repoPath, worktreeId } };
	}

	/**
	 * The module afresh, with GitHub configured from the environment: never the GitHub CLI
	 * of the machine the tests run on, which may take seconds to answer.
	 */
	async function configured(token = 'fixture') {
		vi.resetModules();
		vi.stubEnv('FORGES_GITHUB_ENABLED', 'true');
		vi.stubEnv('FORGES_GITHUB_TOKEN', token);
		return import('./upstream.ts');
	}

	it('enables auto-merge for the checked-out commit and cancels it through forges', async () => {
		const { setAutoMerge, mergePull } = await configured();
		const { worktree, ref } = await workspace('git@github.com:acme/widgets.git');
		const sha = execFileSync('git', ['-C', ref.repoPath, 'rev-parse', 'HEAD'], {
			encoding: 'utf8'
		}).trim();
		const node = {
			__typename: 'PullRequest',
			id: 'PR_42',
			state: 'OPEN',
			headRefName: 'geordi/abcdefgh',
			baseRefName: 'main',
			baseRefOid: sha,
			headRefOid: 'stale',
			repository: { squashMergeAllowed: true },
			viewerCanEnableAutoMerge: true,
			autoMergeRequest: null as { enabledAt: string } | null
		};
		const writes: unknown[] = [];
		vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
			const { operationName, variables } = JSON.parse(String(init.body));
			if (operationName === 'ThreadsBatch')
				return Response.json({ data: { t0: { issueOrPullRequest: node } } });
			if (operationName === 'MergeTarget')
				return Response.json({ data: { repository: { ...node.repository, pullRequest: node } } });
			writes.push({ operationName, variables });
			node.autoMergeRequest = operationName === 'EnableAutoMerge' ? { enabledAt: 'today' } : null;
			return Response.json({ data: {} });
		});
		try {
			const request = { ...ref, pullNumber: '42', enabled: true };
			await expect(setAutoMerge(worktree, request, () => false)).rejects.toThrow(
				'Push the workspace commit'
			);
			node.headRefOid = sha;
			await setAutoMerge(worktree, request, () => false);
			await setAutoMerge(worktree, request, () => false);
			await setAutoMerge(worktree, { ...request, enabled: false }, () => false);
			node.state = 'CLOSED';
			await expect(
				mergePull(worktree, { ...request, confirmation: 'old-review' }, () => true)
			).rejects.toThrow('Pull request #42 is no longer open');

			expect(writes).toEqual([
				{
					operationName: 'EnableAutoMerge',
					variables: {
						input: { pullRequestId: 'PR_42', expectedHeadOid: sha, mergeMethod: 'SQUASH' }
					}
				},
				{ operationName: 'DisableAutoMerge', variables: { id: 'PR_42' } }
			]);
		} finally {
			vi.unstubAllGlobals();
			vi.unstubAllEnvs();
		}
	});

	it('merges with one small read, in the method the repository allows', async () => {
		const { mergePull } = await configured();
		const { worktree, ref } = await workspace('git@github.com:acme/widgets.git');
		const sha = execFileSync('git', ['-C', ref.repoPath, 'rev-parse', 'HEAD'], {
			encoding: 'utf8'
		}).trim();
		const pull = {
			state: 'OPEN',
			headRefName: 'geordi/abcdefgh',
			headRefOid: sha,
			baseRefName: 'main',
			baseRefOid: sha,
			headRepository: { name: 'widgets', owner: { login: 'acme' } }
		};
		const asked: string[] = [];
		vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
			const url = String(input instanceof Request ? input.url : input);
			const method = init?.method ?? 'GET';
			if (url.endsWith('/graphql')) {
				const { operationName, variables } = JSON.parse(String(init?.body));
				asked.push(`${operationName} ${JSON.stringify(variables)}`);
				const repository = {
					squashMergeAllowed: false,
					mergeCommitAllowed: true,
					rebaseMergeAllowed: true,
					pullRequest: pull
				};
				return Response.json({ data: { repository } });
			}
			asked.push(`${method} ${new URL(url).pathname} ${init?.body ?? ''}`);
			return Response.json({ status: 'merged', details: { sha: 'merged-sha' } });
		});
		try {
			const request = { ...ref, pullNumber: '42' };
			expect(await mergePull(worktree, request, () => true)).toBe('merged');
			expect(asked).toEqual([
				'MergeTarget {"owner":"acme","name":"widgets","number":42}',
				expect.stringMatching(/^PUT \/repos\/acme\/widgets\/pulls\/42\/merge-async /)
			]);
			expect(JSON.parse(asked[1].replace(/^\S+ \S+ /, ''))).toMatchObject({
				merge_method: 'merge',
				sha
			});

			asked.length = 0;
			pull.headRepository = { name: 'widgets', owner: { login: 'someone-else' } };
			await expect(mergePull(worktree, request, () => true)).rejects.toThrow(
				'Pull request #42 is no longer open'
			);
			pull.headRepository = { name: 'widgets', owner: { login: 'acme' } };
			pull.headRefOid = 'elsewhere';
			await expect(mergePull(worktree, request, () => true)).rejects.toThrow('push first');
			expect(asked.filter((line) => line.startsWith('PUT'))).toEqual([]);
		} finally {
			vi.unstubAllGlobals();
			vi.unstubAllEnvs();
		}
	});

	/**
	 * A GitHub with one repository's pull requests: it lists them with a validator, answers
	 * `304` when they did not change, finds them by branch and reads them in full. `asked`
	 * says what it was asked. `paged`: its pull requests are older than the
	 * listing's first page, which holds another branch's. `held`: the listing is answered
	 * once it settles.
	 */
	function fakeGitHub() {
		type Pull = {
			number: number;
			state: 'open' | 'closed' | 'merged';
			updatedAt: string;
			branch?: string;
			mergeable?: 'MERGEABLE' | 'CONFLICTING' | 'UNKNOWN';
		};
		const github = {
			pulls: [] as Pull[],
			version: 0,
			limited: false,
			broken: false,
			paged: false,
			held: null as Promise<unknown> | null,
			asked: [] as string[]
		};
		const branch = 'geordi/abcdefgh';
		const rest = (pull: Pull) => ({
			number: pull.number,
			title: 'Add the thing',
			state: pull.state === 'open' ? 'open' : 'closed',
			merged_at: pull.state === 'merged' ? pull.updatedAt : null,
			html_url: `https://github.com/acme/widgets/pull/${pull.number}`,
			updated_at: pull.updatedAt,
			created_at: pull.updatedAt,
			user: { login: 'agent' },
			head: {
				ref: pull.branch ?? branch,
				sha: 'abc',
				repo: { full_name: 'acme/widgets', name: 'widgets' }
			},
			base: { ref: 'main' }
		});
		const respond = async (input: string | URL | Request, init?: RequestInit) => {
			const url = new URL(String(input));
			if (github.limited) {
				github.asked.push('refused');
				const reset = String(Math.ceil(Date.now() / 1000) + 3600);
				return Response.json(
					{ message: 'API rate limit exceeded' },
					{ status: 403, headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': reset } }
				);
			}
			if (github.broken) {
				github.asked.push('refused');
				return Response.json({ message: 'Bad credentials' }, { status: 401 });
			}
			const single = /\/pulls\/(\d+)$/.exec(url.pathname);
			const pull =
				single && github.pulls.find((candidate) => candidate.number === Number(single[1]));
			if (pull) {
				github.asked.push('read');
				return Response.json(rest(pull));
			}
			if (url.pathname === '/search/issues') {
				expect(url.searchParams.get('q')).toContain('head:' + branch);
				github.asked.push('search');
				return Response.json({
					total_count: github.pulls.length,
					items: github.pulls.map((pr) => ({ ...rest(pr), pull_request: {} }))
				});
			}
			if (url.pathname.endsWith('/pulls')) {
				const etag = `"v${github.version}"`;
				if (new Headers(init?.headers).get('if-none-match') === etag) {
					github.asked.push('unchanged');
					return new Response(null, { status: 304, headers: { etag } });
				}
				github.asked.push('list');
				await github.held;
				const next = '<https://api.github.com/repos/acme/widgets/pulls?page=2>; rel="next"';
				const other = {
					number: 1,
					state: 'closed',
					updatedAt: '2026-11-19T00:00:00Z',
					branch: 'other'
				} as const;
				return Response.json(github.paged ? [rest(other)] : github.pulls.map(rest), {
					headers: { etag, ...(github.paged && { link: next }) }
				});
			}
			if (url.pathname === '/graphql') {
				const { operationName, variables } = JSON.parse(String(init?.body));
				if (operationName === 'BranchPulls') {
					github.asked.push('find');
					const data = Object.fromEntries(
						Object.entries(variables)
							.filter(([name]) => name.startsWith('b'))
							.map(([name, wanted]) => {
								const nodes = github.pulls
									.filter((pull) => (pull.branch ?? branch) === wanted)
									.toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt))
									.map((pull) => ({
										number: pull.number,
										state: pull.state.toUpperCase(),
										headRepositoryOwner: { login: 'acme' },
										headRepository: { name: 'widgets' }
									}));
								return [`r${name.slice(1)}`, { pullRequests: { nodes } }];
							})
					);
					return Response.json({ data });
				}
				github.asked.push('read');
				const data = Object.fromEntries(
					Object.entries(variables)
						.filter(([name]) => name.startsWith('k'))
						.map(([name, number]) => {
							const pull = github.pulls.find((candidate) => candidate.number === number);
							const node = pull && {
								__typename: 'PullRequest',
								id: `PR_${pull.number}`,
								number: pull.number,
								title: 'Add the thing',
								url: `https://github.com/acme/widgets/pull/${pull.number}`,
								state: pull.state.toUpperCase(),
								updatedAt: pull.updatedAt,
								headRefName: pull.branch ?? branch,
								baseRefName: 'main',
								...(pull.mergeable && {
									mergeable: pull.mergeable,
									mergeStateStatus: {
										MERGEABLE: 'CLEAN',
										CONFLICTING: 'DIRTY',
										UNKNOWN: 'UNKNOWN'
									}[pull.mergeable]
								})
							};
							return [`t${name.slice(1)}`, { issueOrPullRequest: node ?? null }];
						})
				);
				return Response.json({ data });
			}
			// what else a full read takes without GraphQL: its checks
			github.asked.push(`more of ${url.pathname}`);
			return Response.json({ total_count: 0, check_runs: [], statuses: [], state: 'pending' });
		};
		vi.stubGlobal('fetch', respond);
		return github;
	}

	it('checks the current branch for a settled pull request each time an agent continues', async () => {
		const { pullForContinue } = await configured();
		const github = fakeGitHub();
		const { worktree, ref } = await workspace('git@github.com:acme/widgets.git');
		const check = () => pullForContinue(worktree, ref.repoPath);
		try {
			await expect(check()).rejects.toThrow('merged or closed');
			github.pulls.push({ number: 42, state: 'merged', updatedAt: '2026-11-18T10:00:00Z' });
			await expect(check()).resolves.toMatchObject({ state: 'merged' });
			github.pulls.push({ number: 43, state: 'open', updatedAt: '2026-11-19T10:00:00Z' });
			await expect(check()).rejects.toThrow('merged or closed');
			github.pulls[1].state = 'closed';
			await expect(check()).resolves.toMatchObject({ state: 'closed', number: '43' });
			await expect(pullForContinue(worktree, ref.repoPath, '42')).rejects.toThrow(
				'pull request on this branch changed'
			);
			await expect(pullForContinue(worktree, ref.repoPath, '43')).resolves.toMatchObject({
				number: '43'
			});
		} finally {
			vi.unstubAllGlobals();
		}
	});

	it('says where the branch of a worktree belongs upstream, as Git has it here', async () => {
		const { upstreamBranch } = await configured();
		const local = await workspace();
		expect(await upstreamBranch(local.worktree, local.ref.repoPath)).toBeNull();

		const remote = 'git@github.com:acme/widgets.git';
		const { worktree, ref } = await workspace(remote);
		const git = (...args: string[]) =>
			execFileSync('git', ['-C', ref.repoPath, ...args], { encoding: 'utf8' }).trim();
		const unpushed = {
			remote,
			local: 'geordi/abcdefgh',
			branch: 'geordi/abcdefgh',
			sha: null,
			tracked: false,
			defaultBranch: null
		};
		expect(await upstreamBranch(worktree, ref.repoPath)).toEqual(unpushed);

		// pushed under another name
		git('update-ref', 'refs/remotes/origin/feat/thing', 'HEAD');
		git('update-ref', 'refs/remotes/origin/main', 'HEAD');
		git('symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main');
		git('config', 'branch.geordi/abcdefgh.remote', 'origin');
		git('config', 'branch.geordi/abcdefgh.merge', 'refs/heads/feat/thing');
		expect(await upstreamBranch(worktree, ref.repoPath)).toEqual({
			...unpushed,
			branch: 'feat/thing',
			sha: git('rev-parse', 'HEAD'),
			tracked: true,
			defaultBranch: 'main'
		});
	});

	it('knows the pull request it was told of, for the branch it is about', async () => {
		const { knownPull, rememberPull } = await configured();
		const pull = { number: '42', state: 'open', base: 'main' } as const;
		expect(knownPull('w', 'feat/one')).toBeUndefined();
		expect(rememberPull('w', 'feat/one', pull)).toBe(true);
		expect(rememberPull('w', 'feat/one', { ...pull, state: 'merged' })).toBe(false);
		expect(knownPull('w', 'feat/one')).toMatchObject({ state: 'merged' });
		expect(knownPull('w', 'feat/two')).toBeUndefined();
		expect(rememberPull('w', 'feat/one', { ...pull, base: 'next' })).toBe(true);
	});
});

describe('merge', () => {
	const ref = pull().ref;
	/** A forge that allows these ways of merging, and notes how it was asked to. */
	const forge = (allowed: MergeOptions['method'][]) => {
		const asked: MergeOptions[] = [];
		return {
			asked,
			async merge(_ref: unknown, options: MergeOptions = {}) {
				asked.push(options);
				if (allowed.length > 1 && !options.method)
					throw new MergeMethodRequiredError(allowed.flatMap((method) => method ?? []));
				return { status: 'merged' as const };
			}
		};
	};

	it('merges the commit it was given, the one way the repository allows', async () => {
		const threads = forge(['rebase']);
		expect(await merge(threads, ref, 'abc')).toEqual({ status: 'merged' });
		expect(threads.asked).toEqual([{ sha: 'abc' }]);
	});

	it('squashes where the repository allows several ways', async () => {
		const threads = forge(['merge', 'rebase', 'squash']);
		await merge(threads, ref, 'abc');
		expect(threads.asked.at(-1)).toEqual({ sha: 'abc', method: 'squash' });
	});

	it('takes what there is where squashing is not allowed', async () => {
		const threads = forge(['rebase', 'merge']);
		await merge(threads, ref, 'abc');
		expect(threads.asked.at(-1)).toEqual({ sha: 'abc', method: 'merge' });
	});
});

describe('markDraftReady', () => {
	const repo = { forge: 'github', instance: 'github.com', owner: 'acme', name: 'widgets' } as const;
	const draft = pull({ isDraft: true, ref: { ...pull().ref, externalId: 'PR_42' } });

	it('sends the draft node ID through the configured GitHub provider', async () => {
		const calls: unknown[] = [];
		const provider = github({
			auth: { type: 'token', token: 'test-token' },
			fetch: async (url, init) => {
				expect(new URL(url).pathname).toBe('/graphql');
				calls.push(JSON.parse(String(init?.body)));
				return Response.json({
					data: { markPullRequestReadyForReview: { pullRequest: { id: 'PR_42' } } }
				});
			}
		});
		await markDraftReady(provider, repo, 'geordi/abc', draft);
		await markDraftReady(provider, repo, 'geordi/abc', pull());
		expect(calls).toEqual([
			{
				operationName: 'MarkReady',
				query: expect.stringContaining('markPullRequestReadyForReview'),
				variables: { id: 'PR_42' }
			}
		]);
	});

	it('rejects a closed pull request or a pull request from another branch before writing', async () => {
		const provider = github({
			auth: { type: 'token', token: 'test-token' },
			fetch: () => {
				throw new Error('Unexpected request');
			}
		});
		await expect(markDraftReady(provider, repo, 'other', draft)).rejects.toThrow(
			'no longer open for other'
		);
		await expect(
			markDraftReady(provider, repo, 'geordi/abc', { ...draft, state: 'closed' })
		).rejects.toThrow('no longer open for geordi/abc');
	});
});
