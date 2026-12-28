import { createForges, gitea, gitee, github, gitlab } from 'forges';
import { beforeEach, expect, it, vi } from 'vitest';
import { issueBudget, itemAddress, lookUpIssue } from './linked-issues.ts';

let answer: (path: string) => Response;
const fetch = vi.fn(async (input: RequestInfo | URL) =>
	answer(new URL(input instanceof Request ? input.url : input).pathname)
);
let token: string | undefined;
let registry: ReturnType<typeof createForges> | undefined;

vi.mock('./registry.ts', () => ({
	limits: { read: (_host: string, work: () => unknown) => work() },
	// one registry, as in use: only then do reads share a request
	forges: async () =>
		(registry ??= createForges([
			github({
				fetch: fetch as typeof globalThis.fetch,
				...(token && { auth: { type: 'token', token } as const })
			}),
			gitee({ fetch: fetch as typeof globalThis.fetch }),
			gitlab({ fetch: fetch as typeof globalThis.fetch }),
			gitea({ baseUrl: 'https://git.example.test', fetch: fetch as typeof globalThis.fetch })
		]))
}));
beforeEach(() => {
	fetch.mockClear();
	token = registry = undefined;
});

it('reads the addresses of issues and pull requests of every forge', async () => {
	const at = async (url: string) => {
		const item = await itemAddress(url);
		return item && [item.kind, item.number, item.url, item.repoUrl];
	};
	const github = 'https://github.com/acme/demo';
	expect(await at(`${github}/issues/12`)).toEqual(['issue', '12', `${github}/issues/12`, github]);
	expect(await at(`${github}/issues/12?tab=1#issuecomment-3`)).toEqual([
		'issue',
		'12',
		`${github}/issues/12`,
		github
	]);
	expect((await at(`${github}/pull/12/files`))?.[0]).toBe('pull');
	// both of GitLab's addresses of an issue are the same one
	const gitlab = 'https://gitlab.com/acme/tools/demo';
	expect(await at(`${gitlab}/-/issues/5`)).toEqual(await at(`${gitlab}/-/work_items/5`));
	expect((await at(`${gitlab}/-/issues/5`))?.[3]).toBe(gitlab);
	expect((await at(`${gitlab}/-/merge_requests/5`))?.[0]).toBe('pull');
	expect((await at('https://git.example.test/acme/demo/issues/3'))?.[1]).toBe('3');
	expect(await at(`${github}/issues/0012`)).toEqual(await at(`${github}/issues/12`));
	// Gitee has letters in the numbers of its issues
	expect((await at('https://gitee.com/acme/demo/issues/I6ABC1'))?.[1]).toBe('I6ABC1');
});

it.each([
	'',
	'#12',
	'acme/demo#12',
	'github:acme/demo',
	'https://github.com/acme/demo',
	'https://github.com/acme/demo/issues',
	'https://github.com/acme/demo/issues/new',
	'https://github.com/acme/demo/issues/0',
	'https://github.com/acme/demo/issues/1e2',
	'https://github.com/acme/demo/issues/12bad',
	'https://github.com/acme/demo/issues/2147483648',
	'https://gitlab.com/acme/demo/-/issues/12bad',
	'https://unknown.example.test/acme/demo/issues/12',
	'javascript:alert(1)'
])('takes %j for no issue', async (url) => {
	expect(await itemAddress(url)).toBeNull();
});

it('reads an issue, and tells one that is not there from a forge that cannot be asked', async () => {
	const url = 'https://github.com/acme/demo/issues/12';
	const issue = { number: 12, title: 'Too slow', state: 'closed', html_url: url, user: null };
	answer = () => Response.json(issue);
	expect((await lookUpIssue(url)).issue).toEqual({ title: 'Too slow', state: 'closed' });
	// GitHub answers with a pull request, too
	answer = () => Response.json({ ...issue, pull_request: { url: 'x' } });
	expect(await lookUpIssue(url)).toMatchObject({ issue: null, pull: true });
	answer = () => Response.json({ message: 'Not Found' }, { status: 404 });
	expect(await lookUpIssue(url)).toEqual({
		issue: null,
		refreshAfterMs: 3_600_000,
		staleAfterMs: 3_600_000
	});
	answer = () => {
		throw new Error('offline');
	};
	await expect(lookUpIssue(url)).rejects.toThrow();
});

it('reads many with one request where GitHub knows us, missing ones too', async () => {
	token = 'test';
	const url = (number: number) => `https://github.com/acme/demo/issues/${number}`;
	const node = (typename: string, number: number) => ({
		issueOrPullRequest: {
			__typename: typename,
			number,
			title: 'Too slow',
			state: 'OPEN',
			url: url(number)
		}
	});
	answer = () =>
		Response.json({
			data: { t0: node('Issue', 1), t1: node('PullRequest', 2), t2: null },
			errors: [
				{
					type: 'NOT_FOUND',
					path: ['t2', 'issueOrPullRequest'],
					message: 'Could not resolve to an issue or pull request with the number of 3.'
				}
			]
		});
	expect(await issueBudget(url(1))).toMatchObject({ atOnce: Infinity, perHour: Infinity });
	const [issue, pull, missing] = await Promise.all([1, 2, 3].map((n) => lookUpIssue(url(n))));
	expect(issue.issue).toEqual({ title: 'Too slow', state: 'open' });
	expect(pull).toMatchObject({ issue: null, pull: true });
	expect(missing).toEqual({ issue: null, refreshAfterMs: 600_000, staleAfterMs: 60_000 });
	expect(fetch).toHaveBeenCalledTimes(1);

	// the whole request failed: that says nothing about any issue
	answer = () => Response.json({ errors: [{ message: 'Something went wrong' }] });
	await expect(lookUpIssue(url(1))).rejects.toThrow();
	expect(fetch).toHaveBeenCalledTimes(2);
});

it('asks little where each issue is a request of its own', async () => {
	expect(await issueBudget('https://github.com/acme/demo/issues/1')).toEqual({
		host: 'api.github.com',
		atOnce: 2,
		perHour: 20
	});
});
