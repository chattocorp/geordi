import { getContext, setContext } from 'svelte';
import type { rowFolds } from './persisted.svelte.ts';

/** For a frame that groups rows and says nothing else. */
export const neutralFrame = 'var(--color-faint)';

export type Folds = ReturnType<typeof rowFolds>;
type Outline = {
	folds: Folds;
	nodeId(key: string): string;
	active(key: string): boolean;
	jump(path: string[]): Promise<void>;
};
const context = Symbol('outline');
export const provideOutline = (outline: Outline) => setContext(context, outline);
export const inOutline = () => !!getContext(context);
export const useOutline = () => getContext<Outline>(context);

// Rows can be links with a separate disclosure, or buttons.
// Leave Tab and Enter to the browser, including all secondary actions.
const rowSelector = '.outline-row, [data-outline-row]';
function primary(row: HTMLElement) {
	return row.matches('button, a[href]')
		? row
		: (row.querySelector<HTMLElement>('[data-row-label]') ??
				row.querySelector<HTMLElement>('button:not(:disabled), a[href], [tabindex="-1"]'));
}
// Rows drawn flat, like a file tree's, give their depth as the attribute's value.
function depth(row: HTMLElement) {
	let level = 0;
	for (let parent = row.parentElement; parent; parent = parent.parentElement) {
		if (parent.matches('[data-outline-children]'))
			level += Number(parent.dataset.outlineChildren) || 1;
		if (parent.matches('.outline-list')) break;
	}
	return level;
}
/** The rows something in an outline is in, the nearest first: where the focus can go once it is
 * gone. None for what is elsewhere. */
export function rowsAround(node: HTMLElement) {
	const rows: HTMLElement[] = [];
	for (let at: Element | null = node; at; at = at.parentElement) {
		const row = at.matches('[data-outline-children]') ? at.previousElementSibling : at;
		if (!(row instanceof HTMLElement) || !row.matches(rowSelector)) continue;
		const label = primary(row);
		if (label) rows.push(label);
	}
	return rows;
}
export function navigateOutline(list: HTMLElement, event: KeyboardEvent) {
	const target = event.target;
	if (!(target instanceof HTMLElement)) return;
	const row = target.closest<HTMLElement>(rowSelector);
	if (!row || target !== primary(row)) return;
	event.preventDefault();
	const right = event.key === 'ArrowRight';
	const horizontal = right || event.key === 'ArrowLeft';
	if (horizontal) {
		const disclosure = target.matches('[aria-expanded]')
			? target
			: row.querySelector<HTMLElement>('button[aria-expanded]');
		if (disclosure) {
			if (right !== (disclosure.getAttribute('aria-expanded') === 'true')) {
				disclosure.click();
				return;
			}
		} else if (right) return;
	}
	const rows = Array.from(list.querySelectorAll<HTMLElement>(rowSelector));
	const step = right || event.key === 'ArrowDown' ? 1 : -1;
	const level = depth(row);
	for (let i = rows.indexOf(row) + step; rows[i]; i += step) {
		const next = rows[i];
		if (horizontal && (right ? depth(next) <= level : depth(next) >= level)) {
			if (right) return;
			continue;
		}
		const label = primary(next);
		if (!label || !label.getClientRects().length) continue;
		label.focus();
		return;
	}
}
