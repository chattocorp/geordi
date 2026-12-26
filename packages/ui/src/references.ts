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

export function link({ text, href }: Reference) {
	return (
		'[' +
		text.replace(/[\r\n]+/g, ' ').replace(/[\\[\]*_`~]/g, '\\$&') +
		'](' +
		href.replace(/[()\s]/g, (c) => '%' + c.charCodeAt(0).toString(16)) +
		')'
	);
}

export function readLink(text: string) {
	const match =
		/^\[((?:\\.|[^\]\\])+)\]\((https?:\/\/[^\s()]+|\/(?:workspaces|repos)\/[^\s()]+)\)$/i.exec(
			text
		);
	if (match) return { text: match[1].replace(/\\(.)/g, '$1'), href: match[2] };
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
