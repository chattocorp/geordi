import { describe, expect, it, vi } from 'vitest';
import type { Check, ForgeProvider, Thread } from 'forges';
import { groupPullChecks } from './checks.ts';

const pull = {
	ref: { repo: { owner: 'acme', name: 'widgets' } },
	branches: { head: { sha: 'revision' } },
	checks: { total: 2, state: 'success' }
} as Thread;

function run(id: string, state: Check['state'] = 'success', type = 'check_run') {
	return {
		ref: { type, id },
		raw: { node_id: id },
		name: 'Desktop',
		state,
		stateRaw: 'completed',
		conclusionRaw: state,
		url: 'https://ci.test/' + id
	} as Check;
}

function github(graphql: ReturnType<typeof vi.fn>) {
	return { forge: 'github', authKind: 'token', graphql } as unknown as ForgeProvider;
}

function page(ids: string[], endCursor: string | null = null) {
	return {
		repository: {
			object: {
				statusCheckRollup: {
					contexts: {
						totalCount: 2,
						pageInfo: { hasNextPage: !!endCursor, endCursor },
						nodes: ids.map((id) => ({ id }))
					}
				}
			}
		}
	};
}

describe('pull request check membership', () => {
	it('uses the pinned commit and both pages of IDs, including statuses and repeated job names', async () => {
		const graphql = vi
			.fn()
			.mockResolvedValueOnce(page(['pr'], 'next'))
			.mockResolvedValueOnce(page(['legacy']));
		const pr = run('pr');
		const legacy = run('legacy', 'success', 'status');
		const manual = run('manual', 'failure');
		const result = await groupPullChecks(github(graphql), pull, [manual, pr, legacy]);
		expect(graphql).toHaveBeenLastCalledWith(expect.any(String), {
			owner: 'acme',
			name: 'widgets',
			sha: 'revision',
			after: 'next'
		});
		expect(result.items).toEqual([pr, legacy]);
		expect(result.otherChecks).toEqual([
			expect.objectContaining({
				id: 'check_run/manual',
				state: 'failure',
				url: manual.url
			})
		]);
	});
	it.each([
		['different IDs', page(['pr', 'new'])],
		['an incomplete page', page(['pr'])],
		['duplicate IDs', page(['pr', 'pr'])],
		['a missing commit', { repository: { object: null } }]
	])('retains the commit list without claiming PR membership for %s', async (_, result) => {
		const provider = github(vi.fn().mockResolvedValue(result));
		const grouped = await groupPullChecks(provider, pull, [run('pr'), run('old', 'failure')]);
		expect(grouped.items).toEqual([]);
		expect(grouped.otherChecks).toBeUndefined();
		expect(grouped.commitChecks).toMatchObject([
			{ id: 'check_run/pr', state: 'success' },
			{ id: 'check_run/old', state: 'failure' }
		]);
	});
	it('keeps all results if GitHub fails partway through pagination', async () => {
		const graphql = vi
			.fn()
			.mockResolvedValueOnce(page(['a'], 'next'))
			.mockRejectedValueOnce(new Error('offline'));
		const result = await groupPullChecks(github(graphql), pull, [run('a'), run('b')]);
		expect(result.commitChecks).toHaveLength(2);
	});
	it('keeps statuses without node IDs, including when there was no PR summary', async () => {
		const legacy = { ...run('legacy', 'failure', 'status'), raw: {} };
		const provider = github(vi.fn().mockResolvedValue(page(['pr', 'legacy'])));
		for (const request of [pull, { ...pull, checks: undefined }]) {
			const result = await groupPullChecks(provider, request, [run('pr'), legacy]);
			expect(result.commitChecks?.map((check) => check.id)).toEqual([
				'check_run/pr',
				'status/legacy'
			]);
		}
	});
	it('keeps a commit-only run separate when the PR has no checks', async () => {
		const provider = github(
			vi.fn().mockResolvedValue({ repository: { object: { statusCheckRollup: null } } })
		);
		const result = await groupPullChecks(provider, { ...pull, checks: undefined }, [run('manual')]);
		expect(result.items).toEqual([]);
		expect(result.otherChecks?.[0].id).toBe('check_run/manual');
	});
	it('leaves the forge list alone where there is no GitHub rollup', async () => {
		const provider = { forge: 'gitlab' } as ForgeProvider;
		const items = [run('1'), run('2')];
		expect(await groupPullChecks(provider, pull, items)).toEqual({ items });
	});
});
