import { isReference } from '@geordi/ui/references';
import type { Pill } from '@geordi/ui/pills';
import { codeComment } from './agent-directives.ts';
import { runsAsShown } from '@geordi/protocol';
import MarkdownIt, { type Token } from 'markdown-it';
import { highlighter, themes } from './highlighter.ts';
import type { WorkLinks, WorkPull, WorkspaceLinks } from './workspace-links.ts';

/**
 * Renders agent output. Raw HTML is disabled (escaped), and markdown-it rejects unsafe link
 * protocols such as `javascript:`, so the result is safe to insert with `{@html}`.
 */
const md = new MarkdownIt({
	html: false,
	linkify: true,
	highlight(code, lang) {
		const known = highlighter.getLoadedLanguages().includes(lang);
		return highlighter.codeToHtml(code, {
			lang: known ? lang : 'text',
			themes,
			defaultColor: false
		});
	}
});

/** Whether a file is a web page, which can also be opened in the browser. */
export const isPage = (path: string) => /\.html?$/i.test(path);

/** Keeps where in a web page a link leads, for opening it in the browser. */
function keepFragment(token: Token, href: string, path: string) {
	const at = href.indexOf('#');
	if (at >= 0 && isPage(path)) token.attrSet('data-fragment', href.slice(at));
}

/**
 * The path in a link to a file on this machine (`file:///…`), still encoded as a URL and
 * without any query or fragment. A `file:` address that names another computer has none.
 */
const filePath = (href: string) => /^file:\/\/(?:localhost)?(\/(?!\/)[^?#]*)/i.exec(href)?.[1];

// markdown-it refuses every `file:` link. None reaches the page as an address:
// `workspace_links` and the image rule turn them into paths.
const validateLink = md.validateLink;
md.validateLink = (href) => filePath(href) !== undefined || validateLink(href);

md.renderer.rules.softbreak = (_tokens, _index, _options, env) =>
	(env as Options).preserveLineBreaks ? '<br>\n' : '\n';

md.renderer.rules.table_open = (tokens, index, options, _env, renderer) =>
	'<div class="markdown-table" role="region" aria-label="Table" tabindex="0">\n' +
	renderer.renderToken(tokens, index, options);
md.renderer.rules.table_close = (tokens, index, options, _env, renderer) =>
	renderer.renderToken(tokens, index, options) + '</div>\n';

const { escapeHtml } = md.utils;

// Only explicit recipients are pings. Match their display names in prose after
// Markdown has separated code, links (including automatic links) and images.
md.core.ruler.push('team_mentions', (state) => {
	const { mentions } = state.env as Options;
	if (!mentions?.names.length || !state.src.includes('@')) return;
	const names = [...mentions.names].sort((a, b) => b.length - a.length).map(RegExp.escape);
	const ping = new RegExp(
		String.raw`(?<![\p{L}\p{M}\p{N}_@/])(@(?:${names.join('|')}))(?![\p{L}\p{M}\p{N}_@/-]|\.[\p{L}\p{N}])`,
		'u'
	);
	for (const block of state.tokens) {
		if (!block.children) continue;
		let inLink = false;
		block.children = block.children.flatMap((token) => {
			if (token.type === 'link_open') inLink = true;
			if (token.type === 'link_close') inLink = false;
			if (inLink || token.type !== 'text' || !token.content.includes('@')) return token;
			return token.content.split(ping).map((part, i) => {
				const mention = i % 2 === 1;
				if (mention) mentions.inline.add(part.slice(1));
				const piece = new state.Token(mention ? 'team_mention' : 'text', '', 0);
				piece.content = part;
				return piece;
			});
		});
	}
});

md.renderer.rules.team_mention = (tokens, index) =>
	`<span class="reference-pill">${escapeHtml(tokens[index].content)}</span>`;

// A block rule leaves fenced and inline code examples to Markdown.
md.block.ruler.before(
	'paragraph',
	'code_comment',
	(state, line, _end, silent) => {
		if (
			!(state.env as Options).agentDirectives ||
			state.parentType === 'blockquote' ||
			state.sCount[line] - state.blkIndent >= 4
		)
			return false;
		const source = state.src.slice(state.bMarks[line] + state.tShift[line], state.eMarks[line]);
		const finding = codeComment(source);
		if (!finding) return false;
		if (!silent) {
			const token = state.push('code_comment', '', 0);
			token.meta = finding;
			state.line = line + 1;
		}
		return true;
	},
	{ alt: ['paragraph'] }
);

md.renderer.rules.code_comment = (tokens, index, _options, env) => {
	const { title, body, file, start, end } = tokens[index].meta as NonNullable<
		ReturnType<typeof codeComment>
	>;
	const root = (env as Options).root;
	const path =
		root && file.startsWith(root + '/') ? file.slice(root.length + 1) : file.replace(/^\.\//, '');
	const location = `<code>${escapeHtml(path)}:${start}${end > start ? '–' + end : ''}</code>`;
	const inWorkspace =
		root &&
		local(path) &&
		!path.startsWith('/') &&
		!/[\\\0]/.test(path) &&
		!path.split('/').includes('..');
	const link = inWorkspace
		? `<button type="button" data-source="${escapeHtml(path)}" data-line="${start}">${location}</button>`
		: location;
	return `<p><strong>${escapeHtml(title)}</strong> · ${link}<br>${escapeHtml(body)}</p>\n`;
};

/** Names of sound files, which a Markdown image of them plays. */
const SOUND = /\.(wav|mp3|ogg|oga|opus|flac|m4a)$/i;

/** Whether a link leads to a file where the agent works, rather than somewhere on the net. */
const local = (src: string) => src !== '' && !/^([a-z][a-z0-9+.-]*:|\/\/|#)/i.test(src);

// Pictures the agent has where it works are shown: the forge serves them (`pictures` is
// where it does), and `Markdown.svelte` puts the path back where one cannot be had. Any
// other image becomes a plain link. Loading it would let agent output (which may be
// steered by prompt injection) send data to any server, simply by being displayed.
md.renderer.rules.image = (tokens, index, _options, env) => {
	const pictures = (env as { pictures?: string } | undefined)?.pictures;
	const address = String(tokens[index].attrGet('src') ?? '');
	const src = filePath(address) ?? address;
	const alt = escapeHtml(tokens[index].content);
	const documentPath = (env as Options).documentPath;
	if (!pictures || !local(src)) return `<a href="${escapeHtml(src)}">${alt || escapeHtml(src)}</a>`;
	let path = src; // markdown-it has it encoded as a URL
	try {
		path = decodeURIComponent(src);
	} catch {
		// not encoded the way it looked: as written, then
	}
	if (documentPath) {
		const resolved = documentLink(src, documentPath);
		if (!resolved) return alt;
		path = resolved;
	}
	const url = escapeHtml(
		`${pictures}${pictures.includes('?') ? '&' : '?'}path=${encodeURIComponent(path)}`
	);
	// A sound gets a player (`Markdown.svelte` puts it here). Its name only says so: the forge
	// serves what the bytes are.
	if (SOUND.test(path))
		return `<span class="not-prose my-3 block max-w-md card px-3 py-2" data-sound="${url}" data-label="${alt || escapeHtml(path)}" data-sound-path="${escapeHtml(path)}"></span>`;
	return `<a href="${url}" target="_blank" rel="noreferrer"><img src="${url}" alt="${alt}" data-picture="${escapeHtml(path)}" loading="lazy"></a>`;
};

/**
 * The paths of what Geordi itself serves (`src/routes`), down to their shape: a file may be
 * in a directory of the same name (`/workspaces/app/report.pdf`).
 */
const PAGES = new RegExp(
	'^/(?:' +
		[
			'archive',
			'settings(?:/[a-z]+)?',
			'images/[\\w-]+',
			'workspaces/[\\w-]+(?:/(?:picture|download))?',
			'repos/[\\w-]+(?:/(?:icon|(?:pulls|issues|milestones)/[\\w-]+))?'
		].join('|') +
		')?/?$'
);

/** Whether a link without a host leads to one of Geordi's pages, or to a place on the one shown. */
function isPageLink(href: string) {
	if (href.startsWith('?')) return true;
	if (!href.startsWith('/')) return false;
	const url = URL.parse(href, 'http://geordi');
	return !!url && PAGES.test(url.pathname);
}

function sourceLink(href: string, root?: string) {
	if (!root || !href.startsWith('/') || href.startsWith('//') || /[?#]/.test(href)) return;
	let path: string;
	try {
		path = decodeURIComponent(href);
	} catch {
		return;
	}
	if (!path.startsWith(root + '/')) return;
	const target = path.slice(root.length + 1);
	const suffix = /:(\d+)$/.exec(target);
	const file = suffix ? target.slice(0, suffix.index) : target;
	if (file && !file.split('/').includes('..')) return { file, line: suffix?.[1] };
}

/** A relative Markdown destination is resolved from the root of the worktree. */
function diffLink(href: string) {
	if (!local(href) || href.startsWith('/') || href.includes('?')) return;
	const destination = href.split('#', 1)[0];
	let path: string;
	try {
		path = decodeURIComponent(destination).replace(/:\d+(?::\d+)?$/, '');
	} catch {
		return;
	}
	if (!path || path.startsWith('/') || path.includes('\\') || path.includes('\0')) return;
	if (/(^|\/)(\.{1,2})?$/.test(path)) return;
	const parts: string[] = [];
	for (const part of path.split('/')) {
		if (part === '..') {
			if (!parts.pop()) return;
		} else if (part && part !== '.') parts.push(part);
	}
	return parts.join('/');
}

function documentLink(href: string, documentPath: string) {
	if (!local(href) || href.startsWith('/')) return;
	const directory = documentPath.slice(0, documentPath.lastIndexOf('/') + 1);
	return diffLink(encodeURI(directory).replaceAll('#', '%23').replaceAll('?', '%3F') + href);
}

/** An issue's or pull request's address, on a forge or in Geordi: only its path counts. */
const THREAD_ADDRESS =
	/^(?:https?:\/\/|\/repos\/)[^?#]*\/(?:pulls?|pull-requests|merge_requests|issues)\/(\d+)(?=[/?#]|$)/i;

/** `PR #42` as `#42`, where the link leads to that number: the pill's icon says what it is. */
function threadNumber(label: string, href: string) {
	const number = /^(?:PR|MR|pull request|merge request|issue) #?(\d+)$/i.exec(label.trim())?.[1];
	const linked = THREAD_ADDRESS.exec(href)?.[1];
	if (number && number === linked) return `#${number}`;
}

function markPull(token: Token, pull: WorkPull, options: Options, compact = true) {
	token.attrSet('data-work-pull', pull.key);
	if (compact) {
		token.attrSet('class', 'reference-pill whitespace-nowrap');
		if (pull.title) token.attrSet('title', pull.title);
	}
	options.inlinePulls?.add(pull.key);
}

md.renderer.rules.link_open = (tokens, index, options, _env, self) => {
	const link = self.renderToken(tokens, index, options);
	if (
		!tokens[index].attrGet('data-work-pull') ||
		String(tokens[index].attrGet('class')).includes('reference-pill')
	)
		return link;
	return (
		link +
		'<span aria-hidden="true" class="icon-[lucide--git-pull-request] mr-0.5 size-4 align-middle"></span>'
	);
};

// Preserve the inline markup in link labels, including code that names a changed file.
md.core.ruler.after('linkify', 'workspace_links', (state) => {
	const options = state.env as Options;
	const { root, workspaces, work } = options;
	for (const block of state.tokens) {
		if (!block.children) continue;
		let inLink = false;
		let tag: string | undefined;
		let punctuation = '';
		let outside: string | undefined;
		const children: typeof state.tokens = [];
		for (const [index, token] of block.children.entries()) {
			children.push(token);
			if (token.type === 'link_open') {
				inLink = true;
				const href = String(token.attrGet('href') ?? '');
				const label = block.children[index + 1];
				const plain = label?.type === 'text' && block.children[index + 2]?.type === 'link_close';
				const short = plain ? threadNumber(label.content, href) : undefined;
				if (short) label.content = short;
				const name = label?.content ?? '';
				if (isReference(name, href)) {
					token.attrSet(
						'class',
						name.includes('#') ? 'reference-pill whitespace-nowrap' : 'reference-pill'
					);
					if (name.startsWith('@')) options.mentions?.inline.add(name.slice(1));
				}
				// Linkify includes a colon before a description in the address.
				const url = token.info === 'auto' ? href.replace(/[:;]+$/, '') : href;
				const pull = work?.pull(url);
				if (pull) {
					punctuation = href.slice(url.length);
					token.attrSet('href', url);
					if (plain && (short || token.info === 'auto' || label.content === href))
						label.content = pull.label;
					markPull(token, pull, options, plain && label.content === pull.label);
					continue;
				}
				// another workspace's pull request: to that workspace
				const pulled = /^https?:/i.test(href) && workspaces?.pull(href);
				if (pulled) {
					if (isReference(name, href)) token.attrSet('data-pull-url', href);
					token.attrSet('href', workspaceHref(pulled));
					continue;
				}
				const absolute = filePath(href);
				// not a file we can open, and no page of ours: say where it is
				const showPath = (path: string) => {
					tag = token.tag = 'span';
					token.attrs = [];
					const named =
						token.info === 'auto' ||
						(name === path && block.children![index + 2]?.type === 'link_close');
					if (!named) outside = path;
				};
				if (absolute !== undefined) {
					const path = decoded(absolute).replace(/(?<=.)\/+$/, '');
					const found = path === root ? { file: '.', line: undefined } : sourceLink(absolute, root);
					if (!found) {
						showPath(path);
						continue;
					}
					tag = token.tag = 'button';
					token.attrs = [
						['type', 'button'],
						['data-source', found.file.replace(/\/+$/, '')]
					];
					if (found.line) token.attrSet('data-line', found.line);
					keepFragment(token, href, found.file);
					continue;
				}
				// a directory: `Markdown.svelte` makes it a button once the daemon confirms it is one
				const folder =
					href.endsWith('/') && !/[?#]/.test(href) && worktreePath(decoded(href), root);
				if (folder) {
					tag = token.tag = 'span';
					token.attrs = [['data-path', folder.path]];
					continue;
				}
				const citation = sourceLink(href, root);
				const doc = (state.env as Options).documentPath;
				const path = citation?.file ?? (doc ? documentLink(href, doc) : root && diffLink(href));
				if (!path) {
					if (local(href) && !isPageLink(href)) showPath(decoded(href));
					continue;
				}
				const line =
					citation?.line ?? (!doc ? /:(\d+)(?::\d+)?$/.exec(decoded(href))?.[1] : undefined);
				tag = 'button';
				const title = token.attrGet('title');
				token.tag = 'button';
				token.attrs = [
					['type', 'button'],
					[citation || doc || line ? 'data-source' : 'data-file', path]
				];
				if (title !== null) token.attrSet('title', title);
				if (line) token.attrSet('data-line', line);
				keepFragment(token, href, path);
			} else if (token.type === 'link_close') {
				if (punctuation) {
					const suffix = new state.Token('text', '', 0);
					suffix.content = punctuation;
					children.push(suffix);
					punctuation = '';
				}
				if (tag) token.tag = tag;
				if (outside !== undefined) {
					const [before, path, after] = ['text', 'code_inline', 'text'].map(
						(type) => new state.Token(type, type === 'code_inline' ? 'code' : '', 0)
					);
					before.content = ' (';
					path.content = outside;
					path.meta = { inLink: true }; // only text: nothing here to open
					after.content = ')';
					children.push(before, path, after);
					outside = undefined;
				}
				tag = undefined;
				inLink = false;
			} else if (inLink && token.type === 'code_inline') token.meta = { inLink: true };
			else if (!inLink && (workspaces || work) && token.type === 'text') {
				children.pop();
				children.push(...pullNumbers(token, options, state.Token));
			}
		}
		block.children = children;
	}
});

const workspaceHref = (id: string) => `/workspaces/${encodeURIComponent(id)}`;

/** A pull request named by its number (`#42`) in text, and where its workspace is. */
const PULL_NUMBER = /(?<![\w&/#])([a-z0-9][a-z0-9-]*)?#(\d+)\b/g;

/** Text with `#42` in it, split so that each number of a workspace's pull request links there. */
function pullNumbers(token: Token, options: Options, Make: typeof Token): Token[] {
	if (!token.content.includes('#')) return [token];
	const out: Token[] = [];
	const text = (content: string) => {
		if (!content) return;
		const piece = new Make('text', '', 0);
		piece.content = content;
		out.push(piece);
	};
	let last = 0;
	for (const match of token.content.matchAll(PULL_NUMBER)) {
		const [, repo, number] = match;
		const pull = options.work?.number(number, repo ?? options.pullRepo);
		const id = !pull && !repo && !options.pullRepo && options.workspaces?.number(number);
		if (!pull && !id) continue;
		text(token.content.slice(last, match.index));
		const open = new Make('link_open', 'a', 1);
		if (pull) {
			open.attrSet('href', pull.href);
			markPull(open, pull, options);
		} else if (id) open.attrSet('href', workspaceHref(id));
		out.push(open);
		text(pull?.label ?? match[0]);
		out.push(new Make('link_close', 'a', -1));
		last = match.index + match[0].length;
	}
	if (!last) return [token];
	text(token.content.slice(last));
	return out;
}

const decoded = (href: string) => {
	try {
		return decodeURIComponent(href);
	} catch {
		return href;
	}
};

/**
 * The worktree-relative path (`.` for the worktree itself) of what may be a file or a
 * directory there, and the line it may name (`:12`, perhaps with a column): a path relative
 * to the worktree (`root`) or absolute within it, with a slash or an extension so that not
 * every word in code is asked about. Whether it is either only the daemon knows.
 */
export function worktreePath(
	text: string,
	root?: string
): { path: string; line?: number } | undefined {
	if (!root) return;
	let path = text.trim();
	const suffix = /:(\d+)(?::\d+)?$/.exec(path);
	if (suffix) path = path.slice(0, suffix.index);
	const line = suffix ? Number(suffix[1]) : undefined;
	if (path === root || path === `${root}/`) return { path: '.' };
	if (path.startsWith(`${root}/`)) path = path.slice(root.length + 1);
	else if (path.startsWith('/') || path.startsWith('~') || !/\/|.\.\w+$/.test(path)) return;
	path = path.replace(/^(\.\/)+/, '').replace(/\/+$/, '');
	if (!path || !local(path) || /[\s\\\0]/.test(path)) return;
	if (path.split('/').some((part) => part === '' || part === '.' || part === '..')) return;
	return line ? { path, line } : { path };
}

/** Code blocks in these languages are drawn (`diagrams.ts`); until then, or if they cannot be, they stay code. */
const DIAGRAMS = ['mermaid', 'svg'];

// A closed fence spans its opening line, body and closing line. Markdown-it also
// emits fence tokens for unfinished blocks, with the closing line absent from their span.
function closedFence(token: Token): boolean {
	const bodyLines = token.content.match(/[^\n]*\n|[^\n]+$/g)?.length ?? 0;
	return !!token.map && token.map[1] - token.map[0] === bodyLines + 2;
}

const fence = md.renderer.rules.fence!;
md.renderer.rules.fence = (tokens, index, options, env, self) => {
	const token = tokens[index];
	const info = token.info.trim();
	const lang = info.split(/\s+/, 1)[0];
	const diagram = DIAGRAMS.includes(lang) ? ` data-diagram="${lang}"` : '';
	const run =
		(env as Options).canRun && info === 'sh' && closedFence(token) && runsAsShown(token.content)
			? '<button type="button" data-run title="Run in a new terminal" aria-label="Run in a new terminal"></button>'
			: '';
	return `<div class="code-block"${diagram}>${run}<button type="button" data-copy aria-label="Copy code"></button>${fence(tokens, index, options, env, self)}</div>`;
};

// Code that names a file the workspace has changed (`file` says which, if any) opens its
// diff when clicked; `Markdown.svelte` handles the clicks.
const codeInline = md.renderer.rules.code_inline!;
md.renderer.rules.code_inline = (tokens, index, options, env, self) => {
	const code = codeInline(tokens, index, options, env, self);
	if (tokens[index].meta?.inLink) return code;
	const citation = worktreePath(tokens[index].content, (env as Options | undefined)?.root);
	if (citation?.line)
		return code.replace(
			'<code',
			`<code data-path="${escapeHtml(citation.path)}" data-line="${citation.line}"`
		);
	const path = (env as Options | undefined)?.file?.(tokens[index].content);
	if (!path) {
		// another workspace's branch: to that workspace
		const branch = (env as Options | undefined)?.workspaces?.branch(tokens[index].content.trim());
		if (branch) return `<a href="${escapeHtml(workspaceHref(branch))}">${code}</a>`;
		// a file or directory: `Markdown.svelte` makes it a button once the daemon says which
		const found = worktreePath(tokens[index].content, (env as Options | undefined)?.root);
		if (!found) return code;
		const line = found.line ? ` data-line="${found.line}"` : '';
		return code.replace('<code', `<code data-path="${escapeHtml(found.path)}"${line}`);
	}
	return `<button type="button" data-file="${escapeHtml(path)}" title="Show the changes to this file">${code}</button>`;
};

type Options = {
	pills?: Pill[];
	/** Record matches so a message header can show only recipients absent from the text. */
	mentions?: { names: string[]; inline: Set<string> };
	canRun?: boolean;
	agentDirectives?: boolean;
	documentPath?: string;
	preserveLineBreaks?: boolean;
	root?: string;
	/**
	 * The address that serves the pictures of the workspace this was written in
	 * (`/workspaces/<id>/picture`, perhaps with a query of its own). Without it, as for text
	 * from elsewhere, none are shown.
	 */
	pictures?: string;
	/** The changed file that code in a sentence names, if it names one. */
	file?: (code: string) => string | undefined;
	/** The workspaces that a branch or pull request named here links to. */
	workspaces?: WorkspaceLinks;
	work?: WorkLinks;
	pullRepo?: string;
	inlinePulls?: Set<string>;
};

// Render the surrounding Markdown without interpreting pasted text as markup.
// Only make a slot inside an escaped text token, never inside an HTML attribute.
const slot = '<span data-pill></span>';
const renderText = md.renderer.rules.text!;
md.renderer.rules.text = (tokens, index, options, env, self) => {
	const html = renderText(tokens, index, options, env, self);
	return (env as Options | undefined)?.pills?.length ? html.replaceAll('\uFFFC', slot) : html;
};

export function renderMarkdown(text: string, options: Options = {}): string {
	const { pills } = options;
	if (!pills?.length) return md.render(text, options);
	const parts = pills.map((p, i) => text.slice(pills[i - 1]?.to ?? 0, p.from));
	parts.push(text.slice(pills[pills.length - 1].to));
	const source = parts.join('\uFFFC');
	const html = md.render(source, options);
	if (html.split(slot).length === parts.length && !html.includes('\uFFFC')) return html;
	// A pill inside a code fence or link destination is not ordinary Markdown text.
	return '<p class="whitespace-pre-wrap">' + parts.map(escapeHtml).join(slot) + '</p>';
}

/**
 * The file among `changed` that `code` names, if any: as a path in the worktree (`root`),
 * absolute or relative, perhaps followed by a line (`:12`) and column.
 */
export function changedFileIn(
	code: string,
	changed: ReadonlySet<string>,
	root?: string
): string | undefined {
	let path = code.trim().replace(/:\d+(:\d+)?$/, '');
	if (root && path.startsWith(`${root}/`)) path = path.slice(root.length + 1);
	path = path.replace(/^\.\//, '');
	return changed.has(path) ? path : undefined;
}
