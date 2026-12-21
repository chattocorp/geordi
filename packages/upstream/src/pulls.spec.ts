import { countChecks } from '@geordi/protocol';
import type { Thread } from 'forges';
import { describe, expect, it } from 'vitest';
import { conflictsOf, summarise } from './pulls.ts';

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
