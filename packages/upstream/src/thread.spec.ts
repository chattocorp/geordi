import { afterEach, describe, expect, it, vi } from 'vitest';

/** The module with a forge that answers with this thread, its comments and its reviews. */
async function withForge(
	thread: object,
	comments: object[] = [],
	reviews: object[] = [],
	getFile = vi.fn()
) {
	vi.resetModules();
	const provider = {
		contents: { getFile },
		authKind: 'token',
		forge: 'github',
		can: () => true,
		urlFor: () => null,
		threads: {
			getMany: async () => [{ ok: true, thread }],
			get: async () => thread,
			comments: () => ({ page: async () => ({ items: comments }) }),
			reviews: () => ({ page: async () => ({ items: reviews }) }),
			checks: async () => ({
				items: [{ name: 'test', state: 'failure', url: 'https://ci.test/1' }]
			}),
			closingIssues: () => ({
				page: async () => ({
					items: [{ ref: { kind: 'issue', number: '3' }, title: 'It breaks', state: 'open' }]
				})
			})
		}
	};
	vi.doMock('./registry.ts', () => ({
		forges: async () => ({
			parseUrl: () => ({ provider, repo: { owner: 'acme', name: 'widgets' } })
		})
	}));
	return import('./thread.ts');
}

const at = (day: number) => new Date(Date.UTC(2026, 11, day));
const pull = {
	ref: { kind: 'pull_request', number: '7' },
	title: 'Add the thing',
	url: 'https://github.com/acme/widgets/pull/7',
	state: 'open',
	isDraft: false,
	labels: [{ name: 'bug' }],
	assignees: [{ login: 'alice' }],
	author: { login: 'bob' },
	body: 'Adds it.',
	branches: { head: { ref: 'feature' }, base: { ref: 'main' } },
	reviewers: [{ actor: { login: 'dave' }, state: 'approved' }],
	participants: [{ login: 'bob' }, { login: 'carol' }],
	milestone: { title: '1.0', url: 'https://github.com/acme/widgets/milestone/1' },
	stats: { additions: 12, deletions: 3, changedFileCount: 2, commitCount: 1 },
	raw: { reviewDecision: 'APPROVED' }
};

describe('repositoryThread', () => {
	afterEach(() => {
		vi.doUnmock('./registry.ts');
		vi.resetModules();
	});

	it('reads a pull request with its conversation in order, leaving out reviews that say nothing', async () => {
		const { repositoryThread } = await withForge(
			pull,
			[{ body: 'Nice', author: { login: 'carol' }, createdAt: at(3) }],
			[
				{ state: 'approved', body: '', author: { login: 'dave' }, submittedAt: at(4) },
				{ state: 'commented', body: '  ', author: { login: 'erin' }, submittedAt: at(2) },
				{
					state: 'changes_requested',
					body: 'Fix it',
					author: { login: 'erin' },
					submittedAt: at(1)
				}
			]
		);
		const thread = await repositoryThread('git@github.com:acme/widgets.git', 'pull', '7');
		expect(
			thread.conversation.map((entry) => `${entry.author}:${entry.state ?? 'comment'}`)
		).toEqual(['erin:changes_requested', 'carol:comment', 'dave:approved']);
		expect(thread).toMatchObject({
			body: 'Adds it.',
			labels: ['bug'],
			assignees: ['alice'],
			participants: ['bob', 'carol'],
			milestone: { title: '1.0' },
			linked: [{ kind: 'issue', number: '3', title: 'It breaks', state: 'open' }],
			pull: {
				head: 'feature',
				base: 'main',
				summary: {
					review: 'approved',
					stats: { additions: 12, deletions: 3, files: 2, commits: 1 }
				},
				reviewers: [{ login: 'dave', state: 'approved' }],
				checks: [{ name: 'test', state: 'failure', url: 'https://ci.test/1' }]
			}
		});
	});

	it('reads the checks of a merged pull request too', async () => {
		const { repositoryThread } = await withForge({ ...pull, state: 'merged' });
		const thread = await repositoryThread('git@github.com:acme/widgets.git', 'pull', '7');
		expect(thread.pull?.checks).toEqual([
			{ name: 'test', state: 'failure', url: 'https://ci.test/1' }
		]);
	});

	it('uses the PR head for untracked files and never mixes patch and file versions', async () => {
		const blob = 'f'.repeat(40);
		const head = 'a'.repeat(40);
		const text = { sha: blob, encoding: 'utf-8', content: 'OK', size: 2 };
		const getFile = vi
			.fn()
			.mockResolvedValueOnce(text)
			.mockResolvedValueOnce({ ...text, sha: 'b'.repeat(40) });
		const { pullFileText } = await withForge(
			{ ...pull, branches: { ...pull.branches, head: { ref: 'feature', sha: head } } },
			[],
			[],
			getFile
		);
		const read = () =>
			pullFileText('git@github.com:acme/widgets.git', '7', 'revision', 'src/app.ts', blob);
		expect(await read()).toBe('OK');
		expect(getFile).toHaveBeenCalledWith({ owner: 'acme', name: 'widgets' }, 'src/app.ts', {
			ref: head,
			as: 'text'
		});
		expect(await read()).toBeNull();
	});

	it('reads missing PR counts by revision and keeps unknown totals absent', async () => {
		const example = { ...pull, stats: { changedFileCount: 2, additions: 0 } };
		const { pullStats } = await withForge(example);
		const remote = 'git@github.com:acme/widgets.git';
		expect(await pullStats(remote, '7', 'first')).toEqual({ files: 2, additions: 0 });
		example.stats.changedFileCount = 3;
		expect((await pullStats(remote, '7', 'first'))?.files).toBe(2);
		expect((await pullStats(remote, '7', 'next'))?.files).toBe(3);
	});

	it('says so when the number is of the other kind', async () => {
		const { repositoryThread } = await withForge(pull);
		await expect(repositoryThread('git@github.com:acme/widgets.git', 'issue', '7')).rejects.toThrow(
			'This is a pull request.'
		);
	});
});
