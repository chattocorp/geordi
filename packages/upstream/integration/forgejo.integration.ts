import type { UpstreamBranch } from '@geordi/protocol';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { mergePull } from '../src/acting.ts';
import { branchPulls, branchStanding } from '../src/branch-standing.ts';
import { repositoryOverview } from '../src/repository.ts';
import { startForgejo, type Forgejo } from './forgejo.ts';

/** Follows one pull request on a real Forgejo from its opening to its merge: in order. */

type User = Awaited<ReturnType<Forgejo['user']>>;
const REPO = '/repos/dev/widgets';
const branch = 'feat/one';

let forgejo: Forgejo;
let dev: User;
let reviewer: User;
let head: string;

/** Commits a file to a branch, made from `main` if it is new. Answers with the commit. */
async function commit(user: User, repo: string, to: string, path: string, content: string) {
	const existing = await user.api('GET', `${repo}/branches/${to}`).catch(() => null);
	const { commit } = await user.api<{ commit: { sha: string } }>(
		'POST',
		`${repo}/contents/${path}`,
		{
			...(existing ? { branch: to } : { branch: 'main', new_branch: to }),
			content: Buffer.from(content).toString('base64'),
			message: `Add ${path}`
		}
	);
	return commit.sha;
}

const openPull = (user: User, from: string, title: string) =>
	user.api<{ number: number }>('POST', `${REPO}/pulls`, { head: from, base: 'main', title });

const facts = (patch: Partial<UpstreamBranch> = {}): UpstreamBranch => ({
	remote: `${forgejo.url}/dev/widgets.git`,
	local: branch,
	branch,
	sha: head,
	tracked: true,
	defaultBranch: 'main',
	...patch
});

/** The branch's pull request as of now. A worktree of its own each time: nothing is known before. */
let worktrees = 0;
const look = async (patch?: Partial<UpstreamBranch>) =>
	(await branchStanding(`w${++worktrees}`, facts(patch), { fresh: true, includeChecks: true }))
		?.pull;

const report = (sha: string, context: string, state: string) =>
	dev.api('POST', `${REPO}/statuses/${sha}`, { context, state });

/** Does something `count` times, a few at once. */
async function times(count: number, work: (i: number) => Promise<unknown>) {
	let next = 0;
	const worker = async () => {
		while (next < count) await work(next++);
	};
	await Promise.all(Array.from({ length: 6 }, worker));
}

beforeAll(async () => {
	forgejo = await startForgejo();
	dev = await forgejo.user('dev');
	reviewer = await forgejo.user('reviewer');
	vi.stubEnv('FORGES_GITHUB_ENABLED', 'true');
	vi.stubEnv('FORGES_FORGEJO_BASE_URL', forgejo.url);
	vi.stubEnv('FORGES_FORGEJO_TOKEN', reviewer.token);
	await dev.api('POST', '/user/repos', {
		name: 'widgets',
		auto_init: true,
		default_branch: 'main'
	});
	await dev.api('PUT', `${REPO}/collaborators/reviewer`, { permission: 'write' });
	head = await commit(dev, REPO, branch, 'one.txt', 'one');
});

afterAll(() => forgejo?.stop());

it("finds no pull request before there is one, and not a fork's", async () => {
	expect(await look()).toBeNull();
	await reviewer.api('POST', `${REPO}/forks`, {});
	await commit(reviewer, '/repos/reviewer/widgets', branch, 'fork.txt', 'fork');
	await openPull(reviewer, `reviewer:${branch}`, 'From a fork');
	expect(await look()).toBeNull();
});

it('finds the pull request of the branch, though a page of others was updated since', async () => {
	const { number } = await openPull(dev, branch, 'One');
	expect(await look()).toMatchObject({
		number: String(number),
		state: 'open',
		title: 'One',
		headSha: head,
		checks: null,
		review: null
	});
	await times(31, async (i) => {
		await commit(dev, REPO, `other/${i}`, `other-${i}.txt`, 'other');
		await openPull(dev, `other/${i}`, `Other ${i}`);
	});
	expect((await look())?.number).toBe(String(number));
});

it('follows its checks: skipped ones, and more than a page of them', async () => {
	await report(head, 'build', 'pending');
	expect((await look())?.checks?.state).toBe('pending');
	await report(head, 'build', 'success');
	await report(head, 'deploy', 'skipped');
	expect((await look())?.checks).toMatchObject({
		state: 'success',
		counts: { passed: 1, failed: 0, pending: 0, skipped: 1 }
	});
	await report(head, 'lint', 'failure');
	await times(53, (i) => report(head, `test ${i}`, 'success'));
	expect((await look())?.checks).toMatchObject({ state: 'failure', total: 56, failed: 1 });
	await report(head, 'lint', 'success');
	expect((await look())?.checks).toMatchObject({ state: 'success', total: 56 });
});

it('follows its review', async () => {
	const { number } = (await look())!;
	const why = async () =>
		(await repositoryOverview(facts().remote)).needsYou.find((item) => item.number === number)?.why;
	const ask = () =>
		dev.api('POST', `${REPO}/pulls/${number}/requested_reviewers`, { reviewers: ['reviewer'] });
	const answer = (event: string) =>
		reviewer.api('POST', `${REPO}/pulls/${number}/reviews`, { event, body: 'So be it' });

	await ask();
	expect((await look())?.review).toBe('pending');
	expect(await why()).toBe('review-requested');
	await answer('REQUEST_CHANGES');
	expect((await look())?.review).toBe('changes_requested');
	expect(await why()).toBeUndefined();
	await ask();
	expect((await look())?.review).toBe('pending');
	await answer('APPROVED');
	expect((await look())?.review).toBe('approved');
});

it('tells a conflict from a draft', async () => {
	await commit(dev, REPO, 'conflicting', 'same.txt', 'theirs');
	await openPull(dev, 'conflicting', 'Conflicting');
	await commit(dev, REPO, 'main', 'same.txt', 'ours');
	const conflicting = { branch: 'conflicting', local: 'conflicting' };
	await vi.waitFor(async () => expect((await look(conflicting))?.conflicts).toBe(true), 20_000);
	await vi.waitFor(async () => expect((await look())?.conflicts).toBe(false), 20_000);

	const { number } = (await look())!;
	const retitle = (title: string) => dev.api('PATCH', `${REPO}/pulls/${number}`, { title });
	await retitle('WIP: One');
	const draft = await look();
	expect(draft).toMatchObject({ draft: true });
	expect(draft).not.toHaveProperty('conflicts');
	await retitle('One');
});

it('merges it, at the commit that was reviewed only', async () => {
	const { number } = (await look())!;
	const reviewed: unknown[] = [];
	const merging = mergePull(facts(), number, async (candidate) => {
		reviewed.push(candidate);
		// someone pushes between the review and the merge
		head = await commit(dev, REPO, branch, 'two.txt', 'two');
		return null;
	});
	await expect(merging).rejects.toThrow();
	expect(reviewed).toMatchObject([{ number, branch: 'main' }]);
	expect(await look()).toMatchObject({ state: 'open', headSha: head });
	// Forgejo takes in a push a moment later. Merged before that, it keeps the commit from before
	// the push as the pull request's head, which shows once the branch is deleted.
	await vi.waitFor(
		async () =>
			expect(
				JSON.stringify(await dev.api('GET', `${REPO}/git/refs/pull/${number}/head`))
			).toContain(head),
		20_000
	);
	// It refuses to merge while it checks for conflicts after the push
	const merged = await vi.waitFor(() => mergePull(facts(), number, async () => null), 20_000);
	expect(merged).toBe('merged');
	const pull = await look();
	expect(pull).toMatchObject({ number, state: 'merged' });
	// the branch is still there: what Forgejo reports as the head is whatever is pushed to it
	expect(pull).not.toHaveProperty('mergedHead');
}, 60_000);

it('does not take what is pushed after the merge for merged', async () => {
	const later = await commit(dev, REPO, branch, 'three.txt', 'three');
	const pull = await look({ sha: later });
	expect(pull).toMatchObject({ state: 'merged', headSha: later });
	expect(pull).not.toHaveProperty('mergedHead');
});

it('still finds it once its branch is deleted', async () => {
	await dev.api('DELETE', `${REPO}/branches/${encodeURIComponent(branch)}`);
	expect(await look({ sha: null })).toMatchObject({ state: 'merged', mergedHead: head });
	expect(await branchPulls(facts().remote, [branch], { fresh: true })).toMatchObject([
		{ branch, state: 'merged', mergedHead: head }
	]);
});
