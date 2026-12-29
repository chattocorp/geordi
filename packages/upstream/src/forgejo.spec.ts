import type { UpstreamBranch } from '@geordi/protocol';
import { afterEach, describe, expect, it, vi } from 'vitest';

/** How Forgejo's pull requests are read: its API answers here as a Forgejo 15 does. */

const remote = 'https://forge.example.test/acme/widgets.git';
const branch = 'feat/one';
const facts = (patch: Partial<UpstreamBranch> = {}): UpstreamBranch => ({
	remote,
	local: branch,
	branch,
	sha: 'abc',
	tracked: true,
	defaultBranch: 'main',
	...patch
});

type Review = { user: string; state: string; dismissed?: boolean };
type Pull = {
	number: number;
	state?: 'open' | 'closed' | 'merged';
	branch?: string;
	/** The owner of the repository it is from. */
	owner?: string;
	/** The branch it was from is gone. */
	deleted?: boolean;
	author?: string;
	draft?: boolean;
	mergeable?: boolean;
	reviews?: Review[];
	/** The states of its commit's statuses. */
	statuses?: string[];
};

/** How the server pages statuses: at most `cap` each, with a `total`, or not at all (`unpaged`). */
type Server = {
	cap?: number;
	total?: boolean;
	unpaged?: boolean;
	brokenAfter?: number;
	/** Geordi has no token for it. */
	anonymous?: boolean;
	/** Called when a commit's statuses have been read to their end. */
	onRead?: () => void;
};

/** `pulls`: the most recently updated first. `asked`: the requests it got. */
async function setup(pulls: Pull[], server: Server = {}) {
	vi.resetModules();
	vi.stubEnv('FORGES_GITHUB_ENABLED', 'true');
	vi.stubEnv('FORGES_GITHUB_TOKEN', 'fixture');
	vi.stubEnv('FORGES_FORGEJO_BASE_URL', 'https://forge.example.test');
	vi.stubEnv('FORGES_FORGEJO_ENABLED', 'true');
	vi.stubEnv('FORGES_FORGEJO_TOKEN', server.anonymous ? '' : 'fixture');
	const asked: string[] = [];
	const user = (login: string) => ({ id: 1, login });

	/** As the issues API has a pull request: without its branches. */
	const asIssue = (pull: Pull) => ({
		id: pull.number,
		number: pull.number,
		title: `Pull ${pull.number}`,
		state: pull.state === 'open' || !pull.state ? 'open' : 'closed',
		user: user(pull.author ?? 'agent'),
		created_at: '2026-12-01T00:00:00Z',
		updated_at: '2026-12-02T00:00:00Z',
		html_url: `https://forge.example.test/acme/widgets/pulls/${pull.number}`,
		pull_request: { merged: pull.state === 'merged', draft: !!pull.draft }
	});
	const asPull = (pull: Pull) => {
		const name = pull.branch ?? branch;
		const owner = pull.owner ?? 'acme';
		return {
			...asIssue(pull),
			pull_request: undefined,
			merged: pull.state === 'merged',
			draft: !!pull.draft,
			mergeable: pull.mergeable ?? !pull.draft,
			// everyone with a review, also once they have given it
			requested_reviewers: [...new Set(pull.reviews?.map((review) => review.user))].map(user),
			head: {
				label: name,
				ref: pull.deleted ? `refs/pull/${pull.number}/head` : name,
				sha: `sha${pull.number}`,
				repo: { id: 1, name: 'widgets', full_name: `${owner}/widgets`, owner: user(owner) }
			},
			base: { label: 'main', ref: 'main', sha: 'base' }
		};
	};

	vi.stubGlobal('fetch', async (input: string | URL) => {
		const url = new URL(String(input));
		const path = url.pathname.replace('/api/v1/repos/', '');
		asked.push(path + url.search);
		const page = Number(url.searchParams.get('page') ?? 1);
		const limit = Math.min(Number(url.searchParams.get('limit') ?? 30), 50);
		const paged = <T>(all: T[]) => all.slice((page - 1) * limit, page * limit);
		const listed = (all: unknown[]) =>
			Response.json(paged(all), { headers: { 'x-total-count': String(all.length) } });
		const inState = pulls.filter((pull) => {
			const state = url.searchParams.get('state') ?? 'open';
			return state === 'all' || (state === 'open') === ((pull.state ?? 'open') === 'open');
		});

		if (url.pathname === '/api/v1/user') return Response.json(user('me'));
		if (path === 'acme/widgets/pulls') {
			const recent = url.searchParams.get('sort') === 'recentupdate';
			return listed((recent ? inState : inState.toReversed()).map(asPull));
		}
		if (path === 'acme/widgets/issues' || path === 'issues/search') {
			if (url.searchParams.get('type') !== 'pulls') return listed([]);
			const author = url.searchParams.get('created_by');
			return listed(inState.filter((pull) => !author || pull.author === author).map(asIssue));
		}
		const [, sha] = /^acme\/widgets\/commits\/sha(\d+)\/status$/.exec(path) ?? [];
		if (sha) {
			const all = pulls.find((pull) => pull.number === Number(sha))?.statuses ?? [];
			if (page > (server.brokenAfter ?? Infinity)) return new Response('', { status: 500 });
			const size = Math.min(limit, server.cap ?? limit);
			const start = server.unpaged ? 0 : (page - 1) * size;
			const statuses = all
				.map((status, i) => ({ id: i + 1, context: `check ${i + 1}`, status }))
				.slice(start, start + size);
			if (!statuses.length) server.onRead?.();
			return Response.json(
				{ statuses, total_count: statuses.length },
				{ headers: server.total ? { 'x-total-count': String(all.length) } : {} }
			);
		}
		const [, number, rest] = /^acme\/widgets\/pulls\/(\d+)(\/reviews)?$/.exec(path) ?? [];
		const pull = pulls.find((pull) => pull.number === Number(number));
		if (!pull) return Response.json([]);
		if (!rest) return Response.json(asPull(pull));
		return listed(
			(pull.reviews ?? []).map(({ user: login, state, dismissed = false }, i) => ({
				id: i + 1,
				user: user(login),
				state,
				dismissed,
				comments_count: 0
			}))
		);
	});
	return {
		asked,
		...(await import('./branch-standing.ts')),
		...(await import('./repository.ts')),
		...(await import('./thread.ts'))
	};
}

afterEach(() => {
	vi.unstubAllGlobals();
	vi.unstubAllEnvs();
});

/** Pull requests for other branches, so many that a listing does not hold them all. */
const others = (count: number): Pull[] =>
	Array.from({ length: count }, (_, i) => ({ number: 100 + i, branch: `other/${i}` }));

describe('branchStanding on Forgejo', () => {
	it.each([{}, { fresh: true }])(
		'finds the open pull request of a branch (%o)',
		async (options) => {
			const { branchStanding } = await setup([{ number: 3, branch: 'other' }, { number: 2 }]);
			expect(await branchStanding('w', facts(), options)).toMatchObject({
				pull: { number: '2', state: 'open', base: 'main', headSha: 'sha2', conflicts: false }
			});
		}
	);

	it("does not take a fork's pull request for the branch's own", async () => {
		const { branchStanding } = await setup([{ number: 2, owner: 'someone' }]);
		const standing = await branchStanding('w', facts());
		expect(standing?.pull).toBeNull();
		expect(standing?.createUrl).toContain('/compare/main...');
	});

	it('finds a merged pull request whose branch was deleted, but not of a fork', async () => {
		const { branchStanding } = await setup([
			{ number: 3, state: 'merged', deleted: true, owner: 'someone' },
			{ number: 2, state: 'merged', deleted: true }
		]);
		expect(await branchStanding('w', facts({ sha: null }))).toMatchObject({
			pull: { number: '2', state: 'merged', mergedHead: 'sha2' }
		});
	});

	it('finds one that the first listing does not hold', async () => {
		const { branchStanding } = await setup([...others(70), { number: 2 }]);
		expect((await branchStanding('w', facts()))?.pull?.number).toBe('2');
	});

	it('takes skipped checks for neither passed nor unknown', async () => {
		const { branchStanding } = await setup([
			{ number: 2, statuses: ['success', 'skipped', 'success'] }
		]);
		const standing = await branchStanding('w', facts(), { includeChecks: true });
		expect(standing?.pull?.checks).toMatchObject({
			state: 'success',
			total: 3,
			counts: { passed: 2, failed: 0, pending: 0, skipped: 1 }
		});
	});

	it('sees a failed check beyond the first page of them', async () => {
		const { branchStanding } = await setup([
			{ number: 2, statuses: [...Array(54).fill('success'), 'failure'] }
		]);
		const { pull } = (await branchStanding('w', facts()))!;
		expect(pull?.checks).toMatchObject({ state: 'failure', total: 55, failed: 1 });
	});

	it.each([{ cap: 20 }, { cap: 20, total: true }])(
		'sees a failed check on a server with small pages (%o)',
		async (server) => {
			const statuses = [...Array(20).fill('success'), 'failure'];
			const { branchStanding, asked } = await setup([{ number: 2, statuses }], server);
			const { pull } = (await branchStanding('w', facts()))!;
			expect(pull?.checks).toMatchObject({ state: 'failure', total: 21, failed: 1 });
			// the total saves asking for an empty page
			const reads = asked.filter((path) => path.includes('/status')).length;
			expect(reads).toBe(server.total ? 2 : 3);
		}
	);

	it.each<[string, number, Server, number]>([
		['repeats its first page', 60, { unpaged: true }, 2],
		['repeats a small first page', 25, { unpaged: true, cap: 20, total: true }, 2],
		['has more than are read', 30, { cap: 1 }, 20],
		['fails at a later page', 60, { brokenAfter: 1 }, 2]
	])('does not call checks passed when the server %s', async (_, count, server, pages) => {
		const pull: Pull = { number: 2, statuses: Array(count).fill('success') };
		const { branchStanding, asked } = await setup([pull], server);
		const standing = await branchStanding('w', facts(), { includeChecks: true });
		expect(standing?.pull?.checks).toMatchObject({ state: 'unknown', total: null });
		expect(standing?.pull?.checks).not.toHaveProperty('counts');
		const read = new Set(asked.filter((path) => path.includes('/status')));
		expect(read.size).toBe(pages);
	});

	it.each<[string, string[], string[], object | null]>([
		['fails', ['success'], ['failure'], { state: 'success', failed: 0, counts: { failed: 0 } }],
		['starts', [], ['pending'], null]
	])(
		'shows the checks of one moment when one %s right after they are read',
		async (_, before, after, checks) => {
			const pull: Pull = { number: 2, statuses: before };
			const { branchStanding } = await setup([pull], { onRead: () => (pull.statuses = after) });
			const look = async (now: number) =>
				(await branchStanding('w', facts(), { fresh: true, includeChecks: true }, now))?.pull;
			const first = await look(1000);
			if (checks) expect(first?.checks).toMatchObject({ ...checks, items: [{ state: 'success' }] });
			else expect(first?.checks).toBeNull();
			// and the change at the next look, in the summary and one by one
			expect((await look(2000))?.checks).toMatchObject({
				state: after[0],
				total: 1,
				items: [{ state: after[0] }]
			});
		}
	);

	it('does not take what was pushed after the merge for merged', async () => {
		const { branchStanding, branchPulls } = await setup([{ number: 2, state: 'merged' }]);
		const { pull } = (await branchStanding('w', facts()))!;
		expect(pull).toMatchObject({ number: '2', state: 'merged' });
		expect(pull).not.toHaveProperty('mergedHead');
		expect((await branchPulls(remote, [branch]))[0]).not.toHaveProperty('mergedHead');
	});

	it.each<[string, Review[], string | null]>([
		['nobody', [], null],
		['asked', [{ user: 'ann', state: 'REQUEST_REVIEW' }], 'pending'],
		['approved', [{ user: 'ann', state: 'APPROVED' }], 'approved'],
		[
			'a comment after approval',
			[
				{ user: 'ann', state: 'APPROVED' },
				{ user: 'ann', state: 'COMMENT' }
			],
			'approved'
		],
		[
			'asked again',
			[
				{ user: 'ann', state: 'REQUEST_CHANGES' },
				{ user: 'ann', state: 'REQUEST_REVIEW' }
			],
			'pending'
		],
		[
			'dismissed, then approved',
			[
				{ user: 'ann', state: 'REQUEST_CHANGES', dismissed: true },
				{ user: 'ann', state: 'APPROVED' }
			],
			'approved'
		],
		[
			'changes requested by one of two',
			[
				{ user: 'ann', state: 'REQUEST_CHANGES' },
				{ user: 'bob', state: 'APPROVED' }
			],
			'changes_requested'
		]
	])('says how its review stands: %s', async (_, reviews, review) => {
		const { branchStanding } = await setup([{ number: 2, reviews }]);
		expect((await branchStanding('w', facts()))?.pull?.review).toBe(review);
	});

	it("reads the checks and reviews of another branch's open pull request", async () => {
		const reviews = [{ user: 'ann', state: 'APPROVED' }];
		const { branchPulls } = await setup([{ number: 2, reviews, statuses: ['failure'] }]);
		expect(await branchPulls(remote, [branch])).toMatchObject([
			{ number: '2', review: 'approved', checks: { state: 'failure' } }
		]);
	});

	it("does not know the checks of another branch's pull request without credentials", async () => {
		const pulls: Pull[] = [{ number: 2, statuses: ['failure'] }];
		const { branchPulls } = await setup(pulls, { anonymous: true });
		expect((await branchPulls(remote, [branch]))[0].checks?.state).toBe('unknown');
	});

	it("notices that another branch's pull request merged though it left the listing", async () => {
		const pull: Pull = { number: 2, statuses: ['failure'] };
		const pulls = [pull];
		const { branchPulls } = await setup(pulls);
		const look = async (now: number, fresh = false) =>
			(await branchPulls(remote, [branch], { fresh }, now))[0].state;
		expect(await look(1000)).toBe('open');
		pull.state = 'merged';
		pulls.unshift(...others(30));
		expect(await look(2000, true)).toBe('merged');
	});

	it('looks again soon at a conflict, which may be Forgejo still checking', async () => {
		const pull: Pull = { number: 2, mergeable: false };
		const { branchStanding } = await setup([pull]);
		expect((await branchStanding('w', facts(), {}, 1000))?.pull?.conflicts).toBe(true);
		pull.mergeable = true;
		expect((await branchStanding('w', facts(), {}, 11_001))?.pull?.conflicts).toBe(false);
	});

	it('does not say that a draft conflicts', async () => {
		const { branchStanding } = await setup([{ number: 2, draft: true }]);
		expect((await branchStanding('w', facts()))?.pull).not.toHaveProperty('conflicts');
	});
});

describe('a repository on Forgejo', () => {
	it('shows a pull request with the checks of one moment', async () => {
		const pull: Pull = { number: 2, statuses: ['success'] };
		const { repositoryThread } = await setup([pull], {
			onRead: () => (pull.statuses = ['failure'])
		});
		const { pull: shown } = await repositoryThread(remote, 'pull', '2');
		expect(shown?.summary.checks?.state).toBe('success');
		expect(shown?.checks).toMatchObject([{ state: 'success' }]);
	});

	it('says whose review is still wanted', async () => {
		const { repositoryOverview } = await setup([
			{ number: 3, reviews: [{ user: 'me', state: 'REQUEST_REVIEW' }] },
			{ number: 2, reviews: [{ user: 'me', state: 'APPROVED' }] }
		]);
		const { needsYou } = await repositoryOverview(remote);
		expect(needsYou.map(({ number, why }) => [number, why])).toEqual([['3', 'review-requested']]);
	});

	it("lists the viewer's own pull requests, and closed ones most recently updated first", async () => {
		const { repositoryList } = await setup([
			{ number: 5, author: 'me' },
			{ number: 4 },
			{ number: 3, state: 'merged' },
			{ number: 2, state: 'closed' }
		]);
		const numbers = async (filter: 'yours' | 'closed') =>
			(await repositoryList(remote, 'pull', filter)).items.map((item) => item.number);
		expect(await numbers('yours')).toEqual(['5']);
		expect(await numbers('closed')).toEqual(['3', '2']);
	});
});
