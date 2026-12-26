import { describe, expect, it } from 'vitest';
import { renderMarkdown } from './markdown.ts';
import { referenceLook } from '@geordi/ui/references';
import { pullTitlesFor, workLinks, workspaceLinks } from './workspace-links.ts';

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
