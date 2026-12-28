import { describe, expect, it } from 'vitest';
import { renderMarkdown } from './markdown.ts';
import { referenceLook } from '@geordi/ui/references';
import { pullTitlesFor, workLinks, workspaceLinks, workspacesOn } from './workspace-links.ts';

it('finds every listed workspace that works on an issue, and the one of a pull request', () => {
	const on = (kind: string, number: string, repoId = 'a') =>
		workspacesOn(
			[
				{ id: '1', repoId: 'a', pull: { number: '7' }, issues: [{ repoId: 'a', number: '12' }] },
				{ id: '2', repoId: 'b', pull: null, issues: [{ repoId: 'a', number: '12' }] },
				{ id: '3', repoId: 'b', pull: { number: '12' }, issues: [{ repoId: 'b', number: '7' }] }
			],
			repoId,
			{ kind, number }
		).map(({ id }) => id);
	expect(on('issue', '12')).toEqual(['1', '2']);
	expect(on('issue', '7')).toEqual([]);
	expect(on('issue', '7', 'b')).toEqual(['3']);
	expect(on('pull', '7')).toEqual(['1']);
	expect(on('pull', '12')).toEqual([]);
});

const listed = [
	{ id: 'here', repoId: 'a', branch: 'geordi/here', pull: null },
	{
		id: 'w1',
		repoId: 'a',
		branch: 'geordi/fix-login',
		pull: { number: '42', url: 'https://github.com/o/a/pull/42' }
	},
	{ id: 'w2', repoId: 'b', branch: 'geordi/fix-login', pull: null },
	{
		id: 'w3',
		repoId: 'b',
		branch: 'geordi/other',
		pull: { number: '7', url: 'https://github.com/o/b/pull/7' }
	}
];
const links = workspaceLinks(listed, 'here');

it('uses live PR titles by URL or repository and falls back to the saved status', () => {
	const url = 'https://github.com/o/a/pull/42';
	const pull = { repoId: 'a', number: '42', url, state: 'merged', title: 'New title' };
	const saved = 'Open pull request · Old title';
	const lookup = pullTitlesFor([{ ...pull, state: 'unknown' }], pullTitlesFor([pull]));
	for (const href of [url + '/files#diff-1', '/repos/a/pulls/42']) {
		expect(referenceLook('#42', href, saved, lookup)).toMatchObject({
			tone: 'tone-merged',
			title: 'Merged pull request · New title'
		});
	}
	for (const href of ['/repos/b/pulls/42', 'https://github.com/o/b/pull/42']) {
		expect(referenceLook('#42', href, saved, lookup).title).toBe(saved);
	}
	expect(referenceLook('#42', url, saved, pullTitlesFor([])).title).toBe(saved);
	expect(referenceLook('#42', url, 'Open issue · Other', lookup).tone).toBe('tone-ok');
});

describe('workspaceLinks', () => {
	it('finds a branch in the repository on screen first, elsewhere only where it is unique', () => {
		expect(links.branch('geordi/fix-login')).toBe('w1');
		expect(links.branch('geordi/other')).toBe('w3');
		expect(workspaceLinks(listed, null).branch('geordi/fix-login')).toBeUndefined();
	});

	it('never links a workspace to itself', () => {
		expect(links.branch('geordi/here')).toBeUndefined();
	});

	it('finds a pull request by its address, also one of its tabs', () => {
		expect(links.pull('https://github.com/o/b/pull/7')).toBe('w3');
		expect(links.pull('https://github.com/o/a/pull/42/files#diff-1')).toBe('w1');
		expect(links.pull('https://github.com/o/a/pull/4')).toBeUndefined();
	});

	it('finds a pull request by its number only in the repository on screen', () => {
		expect(links.number('42')).toBe('w1');
		expect(links.number('7')).toBeUndefined();
	});
});

describe('renderMarkdown with workspaces', () => {
	const render = (text: string) => renderMarkdown(text, { workspaces: links });

	it('links a branch written as code', () => {
		expect(render('See `geordi/fix-login`.')).toContain(
			'<a href="/workspaces/w1"><code>geordi/fix-login</code></a>'
		);
		expect(render('See `main`.')).not.toContain('<a');
	});

	it('links a pull request by its address, bare or as a link', () => {
		expect(render('[#7](https://github.com/o/b/pull/7)')).toContain(
			'data-pull-url="https://github.com/o/b/pull/7"'
		);
		expect(render('https://github.com/o/b/pull/7')).toContain('href="/workspaces/w3"');
		expect(render('[the fix](https://github.com/o/a/pull/42)')).toContain(
			'<a href="/workspaces/w1">the fix</a>'
		);
	});

	it('links a pull request by its number', () => {
		expect(render('Merged #42 and #43.')).toBe(
			'<p>Merged <a href="/workspaces/w1">#42</a> and #43.</p>\n'
		);
		expect(render('[#42](https://example.com)')).not.toContain('/workspaces/');
		expect(render('a&#42;b')).not.toContain('/workspaces/');
	});
});

describe('pull requests in team messages', () => {
	const url = 'https://github.com/o/a/pull/42';
	const client = 'https://git.example.com/o/client/-/merge_requests/42';
	const work = workLinks(
		[
			{ key: '42', label: '#42', href: url },
			{ key: 'client#42', label: 'client#42', href: client }
		],
		() => {}
	);
	const render = (text: string, pullRepo?: string) =>
		renderMarkdown(text, { work, workspaces: links, pullRepo });

	it('puts the shortcut at each mention and keeps trailing punctuation outside the link', () => {
		const inlinePulls = new Set<string>();
		const html = renderMarkdown('1. ' + url + ': Fix\n2. See **#42** and (#42).', {
			work,
			workspaces: links,
			inlinePulls
		});
		expect(html.match(/data-work-pull="42"/g)).toHaveLength(3);
		expect(html).toContain('href="' + url + '"');
		expect(html).toContain('#42</a>: Fix');
		expect(html).not.toContain('/workspaces/w1');
		expect(inlinePulls).toEqual(new Set(['42']));
	});

	it('shows a link named by its kind and number as a pill with the number', () => {
		const pill = (text: string) => />([^<]*)<\/a>/.exec(render(text))?.[1];
		for (const name of ['PR #42', 'PR 42', 'pull request #42']) {
			const html = render(`[${name}](${url})`);
			expect(html).toContain('class="reference-pill whitespace-nowrap"');
			expect(html).toContain('data-work-pull="42"');
			expect(pill(`[${name}](${url})`)).toBe('#42');
		}
		expect(pill(`[MR #42](${client})`)).toBe('client#42');
		// not of this team: another workspace's, an unknown one, an issue
		expect(render('[PR #7](https://github.com/o/b/pull/7)')).toContain(
			'data-pull-url="https://github.com/o/b/pull/7"'
		);
		expect(pill('[PR #9](https://github.com/o/c/pull/9)')).toBe('#9');
		expect(pill('[issue #9](https://github.com/o/c/issues/9)')).toBe('#9');
		expect(pill('[PR #9](https://bitbucket.org/o/c/pull-requests/9)')).toBe('#9');
		expect(pill('[PR #9](/repos/c/pulls/9)')).toBe('#9');
		// what says something else, or leads elsewhere, stays as written
		for (const text of [
			`[PR #41](${url})`,
			`[the fix](${url})`,
			'[PR #42](https://x.test/42)',
			'[PR #42](https://github.com/o/a/issues?q=/pull/42)'
		]) {
			expect(render(text)).not.toContain('reference-pill');
		}
		expect(renderMarkdown('[Issue #42](docs/issues/42/details.md)', { root: '/w' })).toContain(
			'>Issue #42</button>'
		);
	});

	it('keeps formatted labels and differentiates identical numbers across repositories', () => {
		const address = client + '/diffs#note';
		const html = render('[**Client fix**](' + address + ') and client#42. See #42.');
		expect(html).toContain('<strong>Client fix</strong></a>');
		expect(html).toContain('href="' + address + '"');
		expect(html.match(/data-work-pull="client#42"/g)).toHaveLength(2);
		expect(html.match(/data-work-pull="42"/g)).toHaveLength(1);
		expect(render('#42', 'client')).toContain('data-work-pull="client#42"');
		expect(render('#42', 'unrelated')).not.toContain('<a');
	});

	it('leaves other URLs, code, and unknown numbers alone', () => {
		const html = render(
			'[#42](https://elsewhere.test/pull/42) https://github.com/o/a/pull/420 #420 ' +
				'`#42`\n\n    ' +
				url
		);
		expect(html).not.toContain('data-work-pull');
		expect(html).toContain('href="https://elsewhere.test/pull/42"');
		expect(render('[#7](https://github.com/o/b/pull/7)')).toContain(
			'data-pull-url="https://github.com/o/b/pull/7"'
		);
		expect(render('https://github.com/o/b/pull/7')).toContain('href="/workspaces/w3"');
	});
});
