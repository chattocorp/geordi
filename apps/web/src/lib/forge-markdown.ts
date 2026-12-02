/**
 * Markdown as forges write it, made fit for our renderer, which shows no HTML (raw HTML is
 * disabled) and loads no pictures from the web. What people write there as HTML becomes
 * Markdown: a picture becomes a Markdown image (which shows as a link to it), a link a link,
 * a line break a line break, a `<summary>` a bold line; comments go, and so do the tags that
 * only lay text out. Code blocks are left as they are.
 */
export function fromForge(text: string): string {
	return text
		.split(/(^(?:```|~~~)[^\n]*\n[\s\S]*?^(?:```|~~~)[ \t]*$)/m)
		.map((part, index) => (index % 2 ? part : prose(part)))
		.join('');
}

const attribute = (tag: string, name: string) =>
	new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i')
		.exec(tag)
		?.slice(1)
		.find((value) => value !== undefined);

const web = (url: string | undefined) => (url && /^https?:\/\//i.test(url) ? url : undefined);
const label = (text: string) => text.replace(/[[\]\\]/g, '\\$&');

/** Tags that only lay text out: they go, and what is in them stays. */
const LAYOUT = /<\/?(?:p|div|span|center|details|picture|source|sub|sup|kbd|ins|del)\b[^>]*>/gi;

function prose(text: string) {
	return text
		.replace(/<!--[\s\S]*?-->/g, '')
		.replace(/<img\b[^>]*>/gi, (tag) => {
			const src = web(attribute(tag, 'src'));
			if (!src) return '';
			const alt = attribute(tag, 'alt')?.trim();
			return `![${label(alt && alt.toLowerCase() !== 'image' ? alt : 'Picture')}](${src})`;
		})
		.replace(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi, (whole, attrs: string, inner: string) => {
			const href = web(attribute(` ${attrs}`, 'href'));
			return href ? `[${inner.trim() || href}](${href})` : inner;
		})
		.replace(/<br\s*\/?>/gi, '  \n')
		.replace(
			/<summary\b[^>]*>([\s\S]*?)<\/summary>/gi,
			(_, inner: string) => `**${inner.trim()}**\n\n`
		)
		.replace(/<\/?(?:b|strong)>/gi, '**')
		.replace(/<\/?(?:i|em)>/gi, '_')
		.replace(LAYOUT, '');
}
