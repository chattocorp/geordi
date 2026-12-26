import { getContext, setContext, untrack } from 'svelte';
import type { Editor } from '@tiptap/core';
import {
	combine,
	pullTitles,
	referenceToken,
	searchLater,
	type Reference,
	type References
} from '@geordi/ui/references';

const key = Symbol('reference menu');
export const referenceMenu = () =>
	getContext<ReturnType<typeof createReferenceMenu> | undefined>(key);

/** The title, notes and scratchpad share one menu. Only the focused field owns it. */
export function createReferenceMenu(source: References) {
	const pulls = pullTitles();
	let items = $state.raw<Reference[]>([]);
	let active = $state(0);
	let box = $state.raw<{ left: number; top: number; bottom: number }>();
	let owner: Editor | undefined;
	let cancel: (() => void) | undefined;
	let insert: ((item: Reference) => void) | undefined;
	function close() {
		cancel?.();
		cancel = undefined;
		items = [];
		active = 0;
		box = undefined;
		owner = undefined;
		insert = undefined;
	}
	function update({ editor }: { editor: Editor }) {
		if (!editor.isFocused) return;
		close();
		const { empty, $from: cursor } = editor.state.selection;
		if (
			!empty ||
			!editor.isEditable ||
			editor.isActive('codeBlock') ||
			editor.isActive('code') ||
			editor.isActive('link')
		)
			return;
		const text = cursor.parent.textBetween(0, cursor.parent.content.size, '\n', '\n');
		const token = referenceToken(text, cursor.parentOffset);
		if (!token) return;
		const { prefix, query, start, end } = token;
		const from = cursor.start() + start;
		const to = cursor.start() + end;
		owner = editor;
		box = editor.view.coordsAtPos(cursor.pos);
		items = source.local(prefix, query);
		if (prefix === '#')
			cancel = searchLater(source, query, (more) => (items = combine(items, more)));
		insert = ({ text, href, title }) => {
			close();
			editor
				.chain()
				.insertContentAt({ from, to }, [
					{ type: 'text', text, marks: [{ type: 'link', attrs: { href, title } }] },
					{ type: 'text', text: ' ' }
				])
				.run();
		};
	}
	function keydown(event: KeyboardEvent) {
		if (
			!owner ||
			event.isComposing ||
			event.shiftKey ||
			event.altKey ||
			event.metaKey ||
			event.ctrlKey
		)
			return;
		if (event.key === 'Escape') close();
		else if (!items.length) return;
		else if (event.key === 'Enter' || event.key === 'Tab') insert?.(items[active]);
		else if (event.key === 'ArrowDown' || event.key === 'ArrowUp')
			active = (active + items.length + (event.key === 'ArrowDown' ? 1 : -1)) % items.length;
		else return;
		event.preventDefault();
		event.stopImmediatePropagation();
	}
	function attach(editor: Editor) {
		const dom = editor.view.dom;
		// Refresh only the decorations, keeping the document, selection and undo history intact.
		const stop =
			pulls &&
			$effect.root(() => {
				$effect(() => {
					const titles = pulls();
					untrack(() => editor.view.dispatch(editor.state.tr.setMeta('pullTitles', titles)));
				});
			});
		dom.addEventListener('keydown', keydown, true);
		const leave = () => {
			if (owner === editor) close();
		};
		editor
			.on('selectionUpdate', update)
			.on('blur', leave)
			.on('destroy', () => {
				stop?.();
				leave();
				dom.removeEventListener('keydown', keydown, true);
			});
	}
	return setContext(key, {
		attach,
		close,
		get items() {
			return items;
		},
		get box() {
			return box;
		},
		get active() {
			return active;
		},
		choose: (item: Reference) => insert?.(item)
	});
}
