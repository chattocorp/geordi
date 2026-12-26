import type { referenceMenu } from './editor-references.svelte.ts';
import { referenceLinks } from './reference-links.ts';
import { Editor, Extension, InputRule } from '@tiptap/core';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import { TableKit } from '@tiptap/extension-table';
import { Placeholder } from '@tiptap/extensions';
import { Markdown } from '@tiptap/markdown';
import { Selection, TextSelection, type Transaction } from '@tiptap/pm/state';
import { StarterKit } from '@tiptap/starter-kit';

const markdownShortcuts = Extension.create({
	name: 'markdownShortcuts',
	priority: 1000,
	// By the time someone types the brackets in '- [ ] ', '- ' is already a bullet.
	addInputRules() {
		return [
			new InputRule({
				find: /^\[([ xX])\] $/,
				handler: ({ range, match, chain }) => {
					if (!this.editor.isActive('listItem')) return null;
					chain()
						.deleteRange(range)
						.liftListItem('listItem')
						.toggleTaskList()
						.updateAttributes('taskItem', { checked: match[1] !== ' ' })
						.run();
				}
			})
		];
	},
	// Markdown has one block per cell. Keep Enter consistent with what comes back from disk.
	addKeyboardShortcuts() {
		return {
			Enter: () => this.editor.isActive('table') && this.editor.commands.setHardBreak()
		};
	}
});

export type MarkdownEditorOptions = {
	value: string;
	menu?: ReturnType<typeof referenceMenu>;
	label: string;
	placeholder?: string;
	readonly?: boolean;
	onchange?: (value: string) => void;
};

export type MarkdownEditorHandle = ReturnType<typeof createMarkdownEditor>;

export function createMarkdownEditor(parent: HTMLElement, options: MarkdownEditorOptions) {
	// Keep the last source. Even an untouched document can serialize differently.
	let source = options.value;
	const editor = new Editor({
		element: parent,
		content: source,
		contentType: 'markdown',
		editable: !options.readonly,
		extensions: [
			referenceLinks,
			StarterKit.configure({ underline: false, link: { openOnClick: false } }),
			Markdown,
			TaskList,
			TaskItem.configure({ nested: true }),
			TableKit,
			markdownShortcuts,
			Placeholder.configure({ placeholder: options.placeholder ?? '' })
		],
		editorProps: {
			attributes: {
				role: 'textbox',
				'aria-multiline': 'true',
				'aria-label': options.label,
				class: 'prose min-h-full max-w-none px-3.5 py-3 outline-none prose-pre:rounded-control'
			},
			// Keep rich HTML. For a partial selection let Tiptap supply its usual plain text.
			clipboardTextSerializer(_slice, { state: { doc, selection } }) {
				return selection.from <= Selection.atStart(doc).from &&
					selection.to >= Selection.atEnd(doc).to
					? source
					: '';
			},
			handlePaste(_view, event): boolean {
				const data = event.clipboardData;
				const text = data?.getData('text/plain');
				if (
					!text ||
					data?.getData('text/html') ||
					editor.isActive('codeBlock') ||
					editor.isActive('code')
				)
					return false;
				const blocks = editor.markdown?.parse(text).content;
				if (!blocks?.length) return false;
				// Paste a phrase at the caret without splitting the surrounding paragraph.
				if (blocks.length === 1 && blocks[0].type === 'paragraph') {
					const inline = blocks[0].content;
					if (!inline || inline.every((node) => node.type === 'text' && !node.marks)) return false;
					return editor.commands.insertContent(inline);
				}
				return editor.commands.insertContent(blocks);
			}
		},
		onUpdate({ editor }) {
			source = editor.getMarkdown();
			options.onchange?.(source);
		}
	});
	options.menu?.attach(editor);
	return {
		set(value: string) {
			if (value === source) return;
			source = value;
			editor
				.chain()
				.setContent(value, { contentType: 'markdown', emitUpdate: false })
				.command(({ tr }) => {
					restoreSelection(tr, editor.state.selection);
					return true;
				})
				.run();
		},
		setReadonly(readonly: boolean) {
			editor.setEditable(!readonly, false);
		},
		destroy: () => editor.destroy()
	};
}

// setContent replaces the whole document. Keep positions in the unchanged prefix
// and suffix relative to their respective ends. Inside the edit, clamp to its end.
function restoreSelection(tr: Transaction, selection: Selection) {
	if (!(selection instanceof TextSelection)) return;
	const before = tr.before.content;
	const after = tr.doc.content;
	const start = before.findDiffStart(after);
	const end = before.findDiffEnd(after);
	function resolve(pos: number) {
		if (start === null || !end || pos <= start) return tr.doc.resolve(pos);
		if (pos >= end.a) return tr.doc.resolve(pos + end.b - end.a);
		return tr.doc.resolve(Math.min(pos, end.b));
	}
	tr.setSelection(TextSelection.between(resolve(selection.anchor), resolve(selection.head)));
}
