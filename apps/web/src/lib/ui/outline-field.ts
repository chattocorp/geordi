import type { referenceMenu } from './editor-references.svelte.ts';
import { referenceLinks } from './reference-links.ts';
import { Editor, Extension, Node } from '@tiptap/core';
import { Placeholder } from '@tiptap/extensions';
import type { Node as Doc } from '@tiptap/pm/model';
import { Plugin, Selection } from '@tiptap/pm/state';
import { StarterKit } from '@tiptap/starter-kit';
import { defaultMarkdownSerializer, MarkdownSerializer } from 'prosemirror-markdown';
import { md, renderDescription, renderTitle } from './outline-text.ts';

const { nodes, marks } = defaultMarkdownSerializer;
const serializer = (title: boolean) =>
	new MarkdownSerializer(
		{
			paragraph(state, node) {
				state.renderInline(node, !title);
				state.closeBlock(node);
			},
			bulletList: (state, node) => state.renderList(node, '  ', () => '- '),
			orderedList(state, node) {
				const start: number = node.attrs.start ?? 1;
				const indent = ' '.repeat(String(start + node.childCount - 1).length + 2);
				state.renderList(node, indent, (i) => `${start + i}. `);
			},
			listItem: nodes.list_item,
			codeBlock(state, node) {
				const longest = Math.max(2, ...(node.textContent.match(/`+/g) ?? []).map((s) => s.length));
				const fence = '`'.repeat(longest + 1);
				state.write(fence + (node.attrs.language ?? '') + '\n');
				state.text(node.textContent, false);
				state.write('\n' + fence);
				state.closeBlock(node);
			},
			hardBreak: (state) => state.write('\n'),
			text(state, node, parent, index) {
				const link = node.marks.find((mark) => mark.type.name === 'link');
				if (link?.attrs.href === node.text) return state.text(node.text!, false);
				let text = node.text!;
				// After a break, what looks like a list would become one.
				let start = index > 0 && parent.child(index - 1).type.name === 'hardBreak';
				// An address typed last has no link yet. Escaping would change where it leads.
				for (const { url } of link ? [] : (md.linkify.match(text) ?? [])) {
					const at = text.indexOf(url);
					if (at)
						state.text(start ? state.esc(text.slice(0, at), true) : text.slice(0, at), !start);
					state.text(`<${url}>`, false);
					text = text.slice(at + url.length);
					start = false;
				}
				if (text) state.text(start ? state.esc(text, true) : text, !start);
			}
		},
		{
			bold: marks.strong,
			italic: marks.em,
			strike: { open: '~~', close: '~~', mixable: true, expelEnclosingWhitespace: true },
			link: marks.link,
			code: marks.code
		},
		{ hardBreakNodeName: 'hardBreak' }
	);
const titles = serializer(true);
const descriptions = serializer(false);

/**
 * Where the caret goes: everything selected, an end, a point measured from the field's corner,
 * or as near as possible to `x` on the first or last line.
 */
export type Caret =
	'all' | 'start' | 'end' | { dx: number; dy: number } | { x: number; line: 'first' | 'last' };

type Options = {
	text: string;
	menu?: ReturnType<typeof referenceMenu>;
	label: string;
	class: string;
	placeholder?: string;
	/** Whether what is typed is refused for now. */
	busy: () => boolean;
	/** Handles a key by preventing its default. */
	onkeydown: (event: KeyboardEvent, field: OutlineField) => void;
};

/** The editor of one title or description. It can move in the page without losing anything. */
export class OutlineField {
	readonly element = document.createElement('div');
	#editor: Editor;
	#source: string;
	#initial: Doc;
	#title: boolean;

	constructor(kind: 'title' | 'description', options: Options) {
		const title = (this.#title = kind === 'title');
		this.#source = options.text;
		const { busy } = options;
		this.#editor = new Editor({
			element: { mount: this.element },
			content: title ? renderTitle(options.text) : renderDescription(options.text),
			extensions: [
				referenceLinks,
				StarterKit.configure({
					document: title ? false : undefined,
					blockquote: false,
					heading: false,
					horizontalRule: false,
					trailingNode: false,
					underline: false,
					dropcursor: false,
					link: {
						openOnClick: false,
						shouldAutoLink: (url) => /^(https?:|mailto:)/i.test(url)
					},
					...(title && {
						bulletList: false,
						codeBlock: false,
						hardBreak: false,
						listItem: false,
						listKeymap: false,
						orderedList: false
					})
				}),
				...(title ? [Node.create({ name: 'doc', topNode: true, content: 'paragraph' })] : []),
				Placeholder.configure({ placeholder: options.placeholder ?? '' }),
				// Turning the editor off instead would take the focus from it.
				Extension.create({
					name: 'busy',
					addProseMirrorPlugins: () => [
						new Plugin({ filterTransaction: (tr) => !tr.docChanged || !busy() })
					]
				}),
				// Selecting all of an empty field would show its line break as a bar at the caret.
				// An empty list or code block can still be selected, to replace it.
				Extension.create({
					name: 'emptySelection',
					addProseMirrorPlugins: () => [
						new Plugin({
							appendTransaction: (_trs, _old, { doc, selection, tr }) =>
								!selection.empty &&
								doc.content.size === 2 &&
								doc.firstChild?.type.name === 'paragraph'
									? tr.setSelection(Selection.atStart(doc))
									: null
						})
					]
				})
			],
			editorProps: {
				attributes: {
					role: 'textbox',
					'aria-label': options.label,
					'aria-multiline': String(!title),
					class: options.class,
					...(title && { 'data-row-label': '' })
				},
				handleKeyDown: (_view, event) => {
					if (busy()) return true;
					options.onkeydown(event, this);
					return event.defaultPrevented;
				},
				handlePaste: (_view, event) => this.#paste(event)
			}
		});
		options.menu?.attach(this.#editor);
		this.#initial = this.#editor.state.doc;
	}

	/** The Markdown, if there is any text. What was not changed stays exactly as it was written. */
	get text() {
		if (this.empty) return '';
		const { doc } = this.#editor.state;
		if (doc.eq(this.#initial)) return this.#source;
		return (this.#title ? titles : descriptions).serialize(doc, { tightLists: true }).trim();
	}
	get empty() {
		return !this.#editor.state.doc.textContent.trim();
	}

	#paste(event: ClipboardEvent): boolean {
		const editor = this.#editor;
		const data = event.clipboardData;
		const text = data?.getData('text/plain').trim();
		if (!text) return this.#title;
		if (!this.#title && (data?.getData('text/html') || editor.isActive('codeBlock'))) return false;
		const line = this.#title ? text.replace(/\s*[\r\n]+\s*/g, ' ') : text;
		const html = renderTitle(line);
		if (!this.#title && line.includes('\n'))
			return editor.commands.insertContent(renderDescription(line));
		if (editor.isActive('code') || !html.includes('<')) {
			editor.view.dispatch(editor.state.tr.insertText(line).scrollIntoView());
			return true;
		}
		return editor.commands.insertContent(html);
	}

	/** Without a caret, the selection stays as it was. */
	focus(caret?: Caret) {
		const { view } = this.#editor;
		const { doc, tr } = view.state;
		const start = Selection.atStart(doc);
		const end = Selection.atEnd(doc);
		if (caret === 'all') this.#editor.commands.selectAll();
		else if (caret) {
			let selection = caret === 'start' ? start : end;
			if (typeof caret === 'object') {
				const box = this.element.getBoundingClientRect();
				let left: number, top: number;
				if ('line' in caret) {
					this.element.scrollIntoView({ block: 'nearest' });
					selection = caret.line === 'first' ? start : end;
					const line = view.coordsAtPos(selection.head);
					[left, top] = [caret.x, (line.top + line.bottom) / 2];
				} else [left, top] = [box.left + caret.dx, box.top + caret.dy];
				left = Math.min(Math.max(left, box.left + 1), box.right - 1);
				const found = view.posAtCoords({ left, top });
				if (found) selection = Selection.near(doc.resolve(found.pos));
			}
			tr.setSelection(selection);
			// What was clicked is in view. Scrolling would only make it jump.
			view.dispatch(typeof caret === 'object' && 'dy' in caret ? tr : tr.scrollIntoView());
		}
		view.focus();
	}

	/** Where an arrow key would leave this field, if it would. */
	leaves(key: string): Caret | undefined {
		const { view, state } = this.#editor;
		const { selection, doc } = state;
		if (!selection.empty) return;
		const start = Selection.atStart(doc);
		const end = Selection.atEnd(doc);
		if (key === 'ArrowLeft') return selection.eq(start) ? 'end' : undefined;
		if (key === 'ArrowRight') return selection.eq(end) ? 'start' : undefined;
		const up = key === 'ArrowUp';
		if (!selection.$head.sameParent((up ? start : end).$head)) return;
		if (!view.endOfTextblock(up ? 'up' : 'down')) return;
		return { x: view.coordsAtPos(selection.head).left, line: up ? 'last' : 'first' };
	}

	destroy() {
		this.#editor.destroy();
	}
}
