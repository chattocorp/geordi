/**
 * A Markdown editor (CodeMirror 6): the text is shown as it is typed, styled by what it
 * means, and stays exactly what was written. Lists carry on with Enter, and a task's
 * `[ ]` is a checkbox to click. It needs a browser: `MarkdownEditor.svelte` loads it.
 */
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { HighlightStyle, syntaxHighlighting, syntaxTree } from '@codemirror/language';
import { Compartment, EditorState, type Range } from '@codemirror/state';
import {
	Decoration,
	EditorView,
	ViewPlugin,
	WidgetType,
	keymap,
	placeholder,
	type DecorationSet,
	type ViewUpdate
} from '@codemirror/view';
import { tags } from '@lezer/highlight';

/** Hierarchy from weight and colour, in the design system's tokens: never from size. */
const styles = HighlightStyle.define([
	{ tag: tags.heading, fontWeight: '600', color: 'var(--color-ink)' },
	{ tag: tags.strong, fontWeight: '600', color: 'var(--color-ink)' },
	{ tag: tags.emphasis, fontStyle: 'italic' },
	{ tag: tags.strikethrough, textDecoration: 'line-through', color: 'var(--color-muted)' },
	{ tag: tags.quote, color: 'var(--color-muted)' },
	{ tag: tags.monospace, fontFamily: 'var(--font-mono)', fontSize: 'var(--text-xs)' },
	{ tag: [tags.link, tags.url], color: 'var(--color-accent-ink)' },
	// the marks Markdown is written with (`#`, `-`, `*`, `>`, backticks): there, but quiet
	{
		tag: [tags.processingInstruction, tags.contentSeparator, tags.labelName],
		color: 'var(--color-faint)',
		fontWeight: '400'
	}
]);

const theme = EditorView.theme({
	'&': { height: '100%', fontSize: 'var(--text-sm)', color: 'var(--color-prose)' },
	'&.cm-focused': { outline: 'none' },
	'.cm-scroller': {
		fontFamily: 'var(--font-sans)',
		lineHeight: 'var(--text-sm--line-height)'
	},
	'.cm-content': { padding: '0.75rem 0.875rem', caretColor: 'var(--color-ink)' },
	'.cm-line': { padding: '0' },
	'.cm-placeholder': { color: 'var(--color-faint)' },
	'.cm-task': {
		margin: '0 0.125rem 0 0',
		verticalAlign: '-0.1em',
		accentColor: 'var(--color-accent)',
		cursor: 'pointer'
	}
});

class Checkbox extends WidgetType {
	checked: boolean;
	constructor(checked: boolean) {
		super();
		this.checked = checked;
	}
	eq(other: Checkbox) {
		return other.checked === this.checked;
	}
	toDOM() {
		const box = document.createElement('input');
		box.type = 'checkbox';
		box.className = 'cm-task';
		box.checked = this.checked;
		box.setAttribute('aria-label', this.checked ? 'Done' : 'To do');
		return box;
	}
	ignoreEvent() {
		return false;
	}
}

/** The checkboxes in place of the `[ ]` and `[x]` of the tasks on screen. */
function checkboxes(view: EditorView): DecorationSet {
	const found: Range<Decoration>[] = [];
	for (const { from, to } of view.visibleRanges)
		syntaxTree(view.state).iterate({
			from,
			to,
			enter(node) {
				if (node.name !== 'TaskMarker') return;
				const checked = view.state.sliceDoc(node.from + 1, node.from + 2) !== ' ';
				found.push(Decoration.replace({ widget: new Checkbox(checked) }).range(node.from, node.to));
			}
		});
	return Decoration.set(found);
}

const tasks = ViewPlugin.fromClass(
	class {
		decorations: DecorationSet;
		constructor(view: EditorView) {
			this.decorations = checkboxes(view);
		}
		update(update: ViewUpdate) {
			if (
				update.docChanged ||
				update.viewportChanged ||
				syntaxTree(update.startState) !== syntaxTree(update.state)
			)
				this.decorations = checkboxes(update.view);
		}
	},
	{
		decorations: (plugin) => plugin.decorations,
		// the caret steps over a checkbox as over one letter
		provide: (plugin) =>
			EditorView.atomicRanges.of((view) => view.plugin(plugin)?.decorations ?? Decoration.none),
		eventHandlers: {
			mousedown(event, view) {
				const box = event.target;
				if (!(box instanceof HTMLInputElement) || !box.classList.contains('cm-task')) return false;
				event.preventDefault();
				if (view.state.readOnly) return true;
				const at = view.posAtDOM(box) + 1;
				const done = view.state.sliceDoc(at, at + 1) !== ' ';
				view.dispatch({ changes: { from: at, to: at + 1, insert: done ? ' ' : 'x' } });
				return true;
			}
		}
	}
);

export type MarkdownEditorOptions = {
	value: string;
	/** What it is, for those who cannot see it. */
	label: string;
	placeholder?: string;
	readonly?: boolean;
	/** The text, whenever the person changed it. */
	onchange?: (value: string) => void;
};

export type MarkdownEditorHandle = ReturnType<typeof createMarkdownEditor>;

export function createMarkdownEditor(parent: HTMLElement, options: MarkdownEditorOptions) {
	const editable = new Compartment();
	const whether = (readonly: boolean) => [
		EditorState.readOnly.of(readonly),
		EditorView.editable.of(!readonly)
	];
	/** Whether the text is being set from outside: that is no change of the person's. */
	let setting = false;
	const view = new EditorView({
		parent,
		state: EditorState.create({
			doc: options.value,
			extensions: [
				history(),
				// Markdown's own keys first: Enter carries a list on, Backspace takes its mark away
				markdown({ base: markdownLanguage }),
				keymap.of([...defaultKeymap, ...historyKeymap, indentWithTab]),
				syntaxHighlighting(styles),
				tasks,
				theme,
				EditorView.lineWrapping,
				EditorView.contentAttributes.of({ 'aria-label': options.label }),
				placeholder(options.placeholder ?? ''),
				editable.of(whether(!!options.readonly)),
				EditorView.updateListener.of((update) => {
					if (update.docChanged && !setting) options.onchange?.(update.state.doc.toString());
				})
			]
		})
	});
	return {
		/** Shows another text, unless it is the one there already. */
		set(value: string) {
			if (value === view.state.doc.toString()) return;
			setting = true;
			try {
				view.dispatch({
					changes: { from: 0, to: view.state.doc.length, insert: value },
					selection: { anchor: Math.min(view.state.selection.main.anchor, value.length) }
				});
			} finally {
				setting = false;
			}
		},
		setReadonly(readonly: boolean) {
			view.dispatch({ effects: editable.reconfigure(whether(readonly)) });
		},
		destroy: () => view.destroy()
	};
}
