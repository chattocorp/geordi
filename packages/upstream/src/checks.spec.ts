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
	it('shows only the summary if the detail requests disagree on membership', async () => {
		const provider = github(vi.fn().mockResolvedValue(page(['pr', 'new'])));
		expect(await groupPullChecks(provider, pull, [run('pr'), run('old', 'failure')])).toEqual({
			items: []
		});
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
