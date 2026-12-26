import { getContext, setContext } from 'svelte';
import type { Completion } from './completions.ts';

export type Reference = Completion & { href: string };
export type References = {
	local: (prefix: string, query: string) => Reference[];
	search: (query: string) => Promise<Reference[]>;
};
const key = Symbol('references');
export const provideReferences = (source: References) => setContext(key, source);
export const references = () => getContext<References | undefined>(key);

/** Display metadata only. Never replace the link stored in the document. */
export type PullTitle = (href: string) => string | undefined;
export type ReadPullTitles = () => PullTitle;
const titles = Symbol('pull titles');
export const providePullTitles = (read: ReadPullTitles) => setContext(titles, read);
export const pullTitles = () => getContext<ReadPullTitles | undefined>(titles);

export function referenceToken(text: string, caret: number) {
	const match = /(?:^|\s)([#$@/])([^\s@/]*)$/.exec(text.slice(0, caret));
	if (!match) return;
	const [, prefix, query] = match;
	return {
		prefix,
		query,
		start: caret - query.length - 1,
		end: caret + /^\S*/.exec(text.slice(caret))![0].length
	};
}

export function link({ text, href, title }: Reference) {
	return (
		'[' +
		text.replace(/[\r\n]+/g, ' ').replace(/[\\[\]*_`~]/g, '\\$&') +
		'](' +
		href.replace(/[()\s]/g, (c) => '%' + c.charCodeAt(0).toString(16)) +
		(title ? ' "' + title + '"' : '') +
		')'
	);
}

export function readLink(text: string) {
	const match =
		/^\[((?:\\.|[^\]\\])+)\]\((https?:\/\/[^\s()]+|\/(?:workspaces|repos)\/[^\s()]+)(?: "([^"]*)")?\)$/i.exec(
			text
		);
	if (match) return { text: match[1].replace(/\\(.)/g, '$1'), href: match[2], title: match[3] };
}

export function combine(local: Reference[], remote: Reference[]) {
	const seen = new Set<string>();
	return [...local, ...remote].filter(({ href }) => {
		if (seen.has(href)) return false;
		seen.add(href);
		return true;
	});
}

// Keep local results available when the forge is slow or offline.
export function searchLater(
	source: References,
	query: string,
	receive: (items: Reference[]) => void
) {
	let active = true;
	const timer = setTimeout(() => {
		void source.search(query).then(
			(items) => {
				if (active) receive(items);
			},
			() => {}
		);
	}, 250);
	return () => {
		active = false;
		clearTimeout(timer);
	};
}

export function isReference(text: string, href: string) {
	return (
		(/^[@$/]/.test(text) && href.startsWith('/workspaces/')) ||
		(/^[^\s#]*#\d+$/.test(text) && /^(https?:\/\/|\/repos\/)/i.test(href))
	);
}

// A normal Markdown title survives both rich text editors and plain text copies.
// Avoid characters that can terminate a title or a table cell on serialization.
export function threadTitle(kind: 'pull' | 'issue', state: string, title: string) {
	const status =
		state === 'merged' ? 'Merged' : state === 'closed' ? 'Closed' : state === 'open' ? 'Open' : '';
	const label = kind === 'pull' ? 'pull request' : 'issue';
	return (
		(status ? status + ' ' + label : label) +
		' · ' +
		title.replace(/\s+/g, ' ').replaceAll('"', '”').replaceAll('\\', '∖').replaceAll('|', '｜')
	);
}

export function referenceLook(text: string, href: string, title?: string | null, live?: PullTitle) {
	const neutral = 'bg-hover text-ink';
	if (text.startsWith('@')) return { title: text, tone: 'tone-accent', icon: null };
	if (text.startsWith('$'))
		return { title: text, tone: neutral, icon: 'icon-[lucide--panels-top-left]' };
	if (text.startsWith('/')) return { title: text, tone: neutral, icon: 'icon-[lucide--zap]' };
	const issue = /\/issues?\//i.test(href) || /^(?:(?:Open|Closed) )?issue · /.test(title ?? '');
	if (!issue) title = live?.(href) ?? title;
	const tone = title?.startsWith('Merged ')
		? 'tone-merged'
		: title?.startsWith('Open ')
			? 'tone-ok'
			: title?.startsWith('Closed ')
				? issue
					? 'bg-hover text-muted'
					: 'tone-danger'
				: neutral;
	return {
		title: title || href,
		tone,
		icon: issue ? 'icon-[lucide--circle-dot]' : 'icon-[lucide--git-pull-request]'
	};
}
