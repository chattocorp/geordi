import { isReference } from '@geordi/ui/references';
import MarkdownIt from 'markdown-it';

/**
 * The Markdown of an outline: titles are one line of inline text, descriptions may also have
 * lists and code blocks. Everything else stays as written. Rows at rest show this HTML, and
 * the editor starts from it, so that both look the same.
 */
export const md = new MarkdownIt({ html: false, linkify: true }).disable([
	'blockquote',
	'code',
	'entity',
	'heading',
	'hr',
	'image',
	'lheading',
	'reference',
	'table'
]);
// Names of files are no addresses (`README.md`).
md.linkify.set({ fuzzyLink: false, fuzzyEmail: false });
md.validateLink = (href) => /^(https?:|mailto:|\/(?:workspaces|repos)\/)/i.test(href);
// Every line break counts, and none is left for the editor to read as a space.
md.renderer.rules.softbreak = md.renderer.rules.hardbreak = () => '<br>';
md.renderer.rules.link_open = (tokens, index, options, _env, self) => {
	const href = String(tokens[index].attrGet('href') ?? '');
	if (isReference(tokens[index + 1]?.content ?? '', href))
		tokens[index].attrSet('class', 'reference-pill');
	if (!href.startsWith('/')) tokens[index].attrSet('target', '_blank');
	tokens[index].attrSet('rel', 'noreferrer');
	return self.renderToken(tokens, index, options);
};

// The editor would show the line break that ends a block of code as an empty line.
const fence = md.renderer.rules.fence!;
md.renderer.rules.fence = (tokens, index, options, env, self) => {
	tokens[index].content = tokens[index].content.replace(/\n$/, '');
	return fence(tokens, index, options, env, self);
};

export const renderTitle = (text: string) => md.renderInline(text);
export const renderDescription = (text: string) => md.render(text);

/** A title without its formatting, for labels. */
export const plainTitle = (text: string) =>
	(md.parseInline(text, {})[0]?.children ?? []).map((token) => token.content).join('');
