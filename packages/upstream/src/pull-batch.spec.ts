import { github } from 'forges';
import { describe, expect, it } from 'vitest';
import { readPull, rollupCounts } from './pull-batch.ts';
import { summarise } from './pulls.ts';

describe('batched GitHub status', () => {
	it('splits a startup burst of full threads so one slow query cannot hold up every PR', async () => {
		const sizes: number[] = [];
		const provider = github({
			auth: { type: 'token', token: 'test' },
			fetch: async (_, init) => {
				const { variables } = JSON.parse(String(init?.body));
				const names = Object.keys(variables).filter((key) => /^n\d+$/.test(key));
				sizes.push(names.length);
				return Response.json({ data: Object.fromEntries(names.map((_, i) => [`t${i}`, null])) });
			}
		});
		const repo = { forge: 'github', instance: 'github.com', owner: 'acme', name: 'one' };
		const reads = Array.from({ length: 17 }, (_, i) =>
			readPull(provider, { ...repo, repo, kind: 'pull_request', number: String(i + 1) })
		);
		await Promise.all(reads);
		expect(sizes).toEqual([8, 8, 1]);
	});

	it('reads two repositories in one request with reviews, conflicts and grouped CI counts', async () => {
		let requests = 0;
		const provider = github({
			auth: { type: 'token', token: 'test' },
			fetch: async (_, init) => {
				requests++;
				const { query, variables } = JSON.parse(String(init?.body));
				expect(query).toContain('reviewDecision');
				expect(query).toContain('mergeable');
				expect(query).toContain('mergeStateStatus');
				expect(variables.n0).toBe('one');
				expect(variables.n1).toBe('two');
				expect(variables).not.toHaveProperty('n2');
				const thread = {
					__typename: 'PullRequest',
					state: 'OPEN',
					headRefName: 'feature',
					baseRefName: 'main',
					reviewDecision: 'APPROVED',
					mergeable: 'CONFLICTING',
					commits: {
						nodes: [
							{
								commit: {
									statusCheckRollup: {
										state: 'PENDING',
										contexts: {
											totalCount: 5,
											checkRunCountsByState: [
												{ state: 'SUCCESS', count: 1 },
												{ state: 'IN_PROGRESS', count: 1 },
												{ state: 'SKIPPED', count: 1 },
												{ state: 'FAILURE', count: 1 }
											],
											statusContextCountsByState: [{ state: 'SUCCESS', count: 1 }]
										}
									}
								}
							}
						]
					}
				};
				return Response.json({ data: { t0: { issueOrPullRequest: thread }, t1: null } });
			}
		});
		const reads = await Promise.all(
			['one', 'two', 'one'].map((name) => {
				const repo = { forge: 'github', instance: 'github.com', owner: 'acme', name };
				return readPull(provider, { ...repo, repo, kind: 'pull_request', number: '1' });
			})
		);
		expect(requests).toBe(1);
		const [thread, missing, repeated] = reads;
		expect(repeated).toBe(thread);
		expect(missing).toBeNull();
		expect(thread).toBeTruthy();
		expect(summarise(thread!, { counts: rollupCounts(thread!) })).toMatchObject({
			review: 'approved',
			conflicts: true,
			checks: { state: 'pending', counts: { passed: 2, failed: 1, pending: 1, skipped: 1 } }
		});
	});
});
