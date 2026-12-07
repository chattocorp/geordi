import { describe, expect, it } from 'vitest';
import type { PullRequest, Upstream } from '@geordi/protocol';
import { stackedPulls } from './stack.ts';

const pull = (number: string, extra: Partial<PullRequest> = {}): PullRequest => ({
	number,
	title: `Pull ${number}`,
	url: null,
	state: 'open',
	draft: false,
	base: 'main',
	checks: null,
	review: null,
	...extra
});

const upstream = (branch: string, own: PullRequest | null, others: Upstream['others'] = []) =>
	({
		forge: 'github',
		repo: 'acme/widgets',
		repoUrl: null,
		branch,
		pushed: true,
		createUrl: null,
		pull: own,
		...(others.length && { others })
	}) satisfies Upstream;

describe('stackedPulls', () => {
	it('lists the pull requests of the workspaces below, the newest first, with whose they are', () => {
		const found = stackedPulls([
			{
				id: 'backend',
				title: 'Backend',
				upstream: upstream('feat/backend', pull('16', { base: 'feat/base' }), [
					{ ...pull('12', { state: 'merged' }), branch: 'feat/backend-prep' }
				])
			},
			{
				id: 'frontend',
				title: 'Frontend',
				upstream: upstream('feat/frontend', pull('17', { base: 'feat/backend' }))
			}
		]);
		expect(found.map(({ number, branch, workspace }) => [number, branch, workspace.id])).toEqual([
			['17', 'feat/frontend', 'frontend'],
			['16', 'feat/backend', 'backend'],
			['12', 'feat/backend-prep', 'backend']
		]);
	});

	it('leaves out workspaces with no pull request, or none known yet', () => {
		expect(
			stackedPulls([
				{ id: 'a', title: 'A', upstream: null },
				{ id: 'b', title: 'B', upstream: upstream('feat/b', null) },
				{ id: 'c', title: 'C', upstream: upstream('feat/c', pull('3', { state: 'unknown' })) }
			])
		).toEqual([]);
	});
});
