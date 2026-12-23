import { getContext, setContext } from 'svelte';
import type { rowFolds } from './persisted.svelte.ts';

export type Folds = ReturnType<typeof rowFolds>;
type Outline = {
	folds: Folds;
	nodeId(key: string): string;
	active(key: string): boolean;
	jump(key: string, reveal: string[]): Promise<void>;
};
const context = Symbol('outline');
export const provideOutline = (outline: Outline) => setContext(context, outline);
export const inOutline = () => !!getContext(context);
export const useOutline = () => getContext<Outline>(context);

// Rows can be links with a separate disclosure, buttons or native summaries.
// Leave Tab and Enter to the browser, including all secondary actions.
const rowSelector = '.outline-row, [data-outline-row]';
function primary(row: HTMLElement) {
	return row.matches('button, a[href], summary')
		? row
		: (row.querySelector<HTMLElement>('[data-row-label]') ??
				row.querySelector<HTMLElement>('button:not(:disabled), a[href], [tabindex="-1"]'));
}
export function focusFirstRow(list: HTMLElement) {
	const row = list.querySelector<HTMLElement>(rowSelector);
	if (row) primary(row)?.focus();
}
function depth(row: HTMLElement) {
	let level = 0;
	for (let parent = row.parentElement; parent; parent = parent.parentElement) {
		if (parent.matches('[data-outline-children]')) level++;
		if (parent.matches('details') && row.parentElement !== parent) level++;
		if (parent.matches('.outline-list')) break;
	}
	return level;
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
		const disclosure = target.matches('summary, [aria-expanded]')
			? target
			: row.querySelector<HTMLElement>('button[aria-expanded]');
		if (disclosure) {
			const open =
				disclosure.tagName === 'SUMMARY'
					? disclosure.parentElement?.hasAttribute('open')
					: disclosure.getAttribute('aria-expanded') === 'true';
			if (right !== open) {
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
