import { createForges, gitea, github, gitlab } from 'forges';
import { beforeEach, expect, it, vi } from 'vitest';
import { itemAddress, lookUpIssue } from './linked-issues.ts';

let answer: (path: string) => Response;
const fetch = vi.fn(async (input: RequestInfo | URL) =>
	answer(new URL(input instanceof Request ? input.url : input).pathname)
);

vi.mock('./registry.ts', () => ({
	limits: { read: (_host: string, work: () => unknown) => work() },
	forges: async () =>
		createForges([
			github({ fetch: fetch as typeof globalThis.fetch }),
			gitlab({ fetch: fetch as typeof globalThis.fetch }),
			gitea({ baseUrl: 'https://git.example.test', fetch: fetch as typeof globalThis.fetch })
		])
}));
beforeEach(() => {
	fetch.mockClear();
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
});

it.each([
	'',
	'#12',
	'acme/demo#12',
	'github:acme/demo',
	'https://github.com/acme/demo',
	'https://github.com/acme/demo/issues',
	'https://github.com/acme/demo/issues/new',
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
	expect((await lookUpIssue(url)).issue).toBeNull();
	answer = () => Response.json({ message: 'Not Found' }, { status: 404 });
	expect((await lookUpIssue(url)).issue).toBeNull();
	answer = () => {
		throw new Error('offline');
	};
	await expect(lookUpIssue(url)).rejects.toThrow();
});
