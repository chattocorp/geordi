import type { Attachment } from 'svelte/attachments';

export type MenuTone = 'danger' | 'accent' | 'ok' | 'merged';

export type MenuEntry = {
	label: string;
	/** An Iconify class. */
	icon?: string;
	/**
	 * A colour for it: `danger` for something that can't be taken back; the others for
	 * what a menu suggests doing, in the colour of why.
	 */
	tone?: MenuTone;
	disabled?: boolean;
	/** The keys that do the same, shown beside it: as `Keys` takes them (`['alt', 'enter']`). */
	keys?: string[];
} & ({ onselect(): void; children?: never } | { children: MenuItem[]; onselect?: never });

/** An action, a status note, or a line between menu groups. */
export type MenuItem = MenuEntry | { note: string } | 'separator';

/** The context menu that is open, if one is: there is only ever one. `ContextMenu` shows it. */
export type OpenMenu = { x: number; y: number; above?: boolean; items: MenuItem[] };

export const contextMenus = $state<{ open: OpenMenu | null }>({
	open: null
});

/**
 * Gives an element a context menu: `{@attach contextMenu(() => [...])}`. The items are
 * worked out when the menu is asked for (a right-click, a long press, or the menu key), so
 * they can follow from state. No items, no menu: the browser's own then shows.
 */
export function contextMenu(items: (event: MouseEvent) => MenuItem[]): Attachment<HTMLElement> {
	return (node) => {
		const show = (event: MouseEvent) => {
			if (event.defaultPrevented) return;
			const list = items(event);
			if (list.length === 0) return;
			event.preventDefault();
			// asked for with the keyboard, there is no pointer: open at the element
			const box = (event.target instanceof Element ? event.target : node).getBoundingClientRect();
			const pointed = event.clientX !== 0 || event.clientY !== 0;
			contextMenus.open = {
				x: pointed ? event.clientX : box.left + 16,
				y: pointed ? event.clientY : box.bottom,
				items: list
			};
		};
		node.addEventListener('contextmenu', show);
		return () => node.removeEventListener('contextmenu', show);
	};
}

/** Opens a menu next to an element: for a button that offers several things to do. */
export function openMenu(under: Element, items: MenuItem[], side: 'above' | 'below' = 'below') {
	if (items.length === 0) return;
	const box = under.getBoundingClientRect();
	contextMenus.open =
		side === 'above'
			? { x: box.right, y: box.top - 4, above: true, items }
			: { x: box.left, y: box.bottom + 4, items };
}
