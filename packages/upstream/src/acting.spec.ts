import type { UpstreamBranch } from '@geordi/protocol';
import { github, MergeMethodRequiredError, type MergeOptions, type Thread } from 'forges';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { markDraftReady, merge } from './acting.ts';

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

const upstream: UpstreamBranch = {
	remote: 'git@github.com:acme/widgets.git',
	local: 'local-name',
	branch: 'geordi/abc',
	sha: 'abc',
	tracked: true,
	defaultBranch: 'main'
};
const toConfirm = { token: 'token', problem: null, increases: [] };

describe('acting on a pull request', () => {
	afterEach(() => {
		vi.unstubAllGlobals();
		vi.unstubAllEnvs();
	});

	/** The module afresh, on a GitHub with pull request 42. `asked` is what it was asked to do. */
	async function setup() {
		vi.resetModules();
		vi.stubEnv('FORGES_GITHUB_ENABLED', 'true');
		vi.stubEnv('FORGES_GITHUB_TOKEN', 'fixture');
		const node = {
			__typename: 'PullRequest',
			id: 'PR_42',
			number: 42,
			state: 'OPEN',
			isDraft: false,
			headRefName: 'geordi/abc',
			headRefOid: 'head',
			headRepository: { name: 'widgets', owner: { login: 'acme' } },
			headRepositoryOwner: { login: 'acme' },
			baseRefName: 'main',
			baseRefOid: 'base',
			repository: { squashMergeAllowed: false, mergeCommitAllowed: true, rebaseMergeAllowed: true },
			viewerCanEnableAutoMerge: true,
			autoMergeRequest: null as { enabledAt: string } | null
		};
		const asked: { name: string; input: unknown }[] = [];
		vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
			const url = new URL(input instanceof Request ? input.url : String(input));
			const body = JSON.parse(String(init?.body ?? 'null'));
			if (url.pathname !== '/graphql') {
				asked.push({ name: `${init?.method ?? 'GET'} ${url.pathname}`, input: body });
				return Response.json({ status: 'merged', details: { sha: 'merged-sha' } });
			}
			const { operationName, variables } = body;
			if (operationName === 'ThreadsBatch')
				return Response.json({ data: { t0: { issueOrPullRequest: node } } });
			if (operationName === 'BranchPulls')
				return Response.json({ data: { r0: { pullRequests: { nodes: [node] } } } });
			asked.push({ name: operationName, input: variables });
			if (operationName === 'EnableAutoMerge') node.autoMergeRequest = { enabledAt: 'today' };
			if (operationName === 'DisableAutoMerge') node.autoMergeRequest = null;
			return Response.json({
				data: { repository: { ...node.repository, pullRequest: node } }
			});
		});
		return { node, asked, ...(await import('./acting.ts')) };
	}

	it('enables auto-merge at the reviewed commit, and cancels it without a review', async () => {
		const { asked, setAutoMerge } = await setup();
		const review = vi.fn(async () => null);
		const on = { pullNumber: '42', enabled: true };
		await setAutoMerge(upstream, on, review);
		await setAutoMerge(upstream, on, review);
		await setAutoMerge(upstream, { ...on, enabled: false }, review);
		expect(review).toHaveBeenCalledExactlyOnceWith({
			number: '42',
			head: 'head',
			branch: 'main',
			base: 'base'
		});
		expect(asked).toEqual([
			{
				name: 'EnableAutoMerge',
				input: {
					input: { pullRequestId: 'PR_42', expectedHeadOid: 'head', mergeMethod: 'MERGE' }
				}
			},
			{ name: 'DisableAutoMerge', input: { id: 'PR_42' } }
		]);
	});

	it('merges with one small read, in the method the repository allows', async () => {
		const { asked, mergePull } = await setup();
		const review = vi.fn(async () => null);
		expect(await mergePull(upstream, '42', review)).toBe('merged');
		expect(review).toHaveBeenCalledExactlyOnceWith({
			number: '42',
			head: 'head',
			branch: 'main',
			base: 'base'
		});
		expect(asked).toEqual([
			{ name: 'MergeTarget', input: { owner: 'acme', name: 'widgets', number: 42 } },
			{
				name: 'PUT /repos/acme/widgets/pulls/42/merge-async',
				input: expect.objectContaining({ merge_method: 'merge', sha: 'head' })
			}
		]);
	});

	it('changes nothing while something is to be confirmed, or the review refuses', async () => {
		const { asked, mergePull, setAutoMerge } = await setup();
		const on = { pullNumber: '42', enabled: true };
		expect(await mergePull(upstream, '42', async () => toConfirm)).toBe(toConfirm);
		expect(await setAutoMerge(upstream, on, async () => toConfirm)).toBe(toConfirm);
		const refuse = () => Promise.reject(new Error('push first'));
		await expect(mergePull(upstream, '42', refuse)).rejects.toThrow('push first');
		await expect(setAutoMerge(upstream, on, refuse)).rejects.toThrow('push first');
		expect(asked.filter(({ name }) => name !== 'MergeTarget')).toEqual([]);
	});

	it('leaves pull requests alone that are closed, or not of this branch', async () => {
		const { asked, node, mergePull, setAutoMerge } = await setup();
		const review = vi.fn(async () => null);
		const refused = async () => {
			await expect(mergePull(upstream, '42', review)).rejects.toThrow('no longer open');
			await expect(
				setAutoMerge(upstream, { pullNumber: '42', enabled: true }, review)
			).rejects.toThrow('no longer open');
		};
		node.state = 'CLOSED';
		await refused();
		node.state = 'OPEN';
		node.headRefName = 'other';
		await refused();
		node.headRefName = 'geordi/abc';
		node.headRepository.owner.login = node.headRepositoryOwner.login = 'someone-else';
		await expect(mergePull(upstream, '42', review)).rejects.toThrow('no longer open');
		await expect(mergePull(null, '42', review)).rejects.toThrow('no branch on a forge');
		expect(review).not.toHaveBeenCalled();
		expect(asked.filter(({ name }) => name !== 'MergeTarget')).toEqual([]);
	});

	it('lets work continue only after the expected pull request merged or closed', async () => {
		const { node, settledPull } = await setup();
		await expect(settledPull(upstream)).rejects.toThrow('merged or closed');
		for (const state of ['MERGED', 'CLOSED']) {
			node.state = state;
			await expect(settledPull(upstream, '42')).resolves.toMatchObject({
				number: '42',
				state: state.toLowerCase(),
				base: 'main'
			});
		}
		await expect(settledPull(upstream, '41')).rejects.toThrow('changed');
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
