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
	{ tag: tags.monospace, fontFamily: 'var(--font-mono)', fontSize: 'var(--text-sm)' },
	{ tag: [tags.link, tags.url], color: 'var(--color-accent-ink)' },
	// the marks Markdown is written with (`#`, `-`, `*`, `>`, backticks): there, but quiet
	{
		tag: [tags.processingInstruction, tags.contentSeparator, tags.labelName],
		color: 'var(--color-faint)',
		fontWeight: '400'
	}
]);

const theme = EditorView.theme({
	'&': { height: '100%', fontSize: 'var(--text-base)', color: 'var(--color-prose)' },
	'&.cm-focused': { outline: 'none' },
	'.cm-scroller': {
		fontFamily: 'var(--font-sans)',
		lineHeight: 'var(--text-base--line-height)'
	},
	'.cm-content': { padding: '0.75rem 0.875rem', caretColor: 'var(--color-ink)' },
	'.cm-line': { padding: '0' },
	'.cm-placeholder': { color: 'var(--color-faint)' },
	// what a list item starts with, as wide as its line is indented: its text wraps beside it
	'.cm-list-prefix': { display: 'inline-block', textIndent: '0', whiteSpace: 'pre' },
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

/**
 * A list item's line hangs: what wraps is indented as far as its text, not back under its
 * mark. Letters have no common width here, so the item's start (its indentation, mark and
 * checkbox) gets a width of its own, and the line is indented by the same.
 */
function hangingLists(view: EditorView): DecorationSet {
	const found: Range<Decoration>[] = [];
	const { state } = view;
	for (const { from, to } of view.visibleRanges)
		syntaxTree(state).iterate({
			from,
			to,
			enter(node) {
				if (node.name !== 'ListItem') return;
				const mark = node.node.getChild('ListMark');
				if (!mark) return;
				const line = state.doc.lineAt(mark.from);
				const indent = state.sliceDoc(line.from, mark.from);
				// only a list at the line's start: not one in a quote, say
				if (indent.trim()) return;
				const task = node.node.getChild('Task')?.getChild('TaskMarker');
				let end = task && task.from < line.to ? task.to : mark.to;
				if (state.sliceDoc(end, end + 1) === ' ') end++;
				const signs = mark.to - mark.from;
				// in em: half for each column of indentation, a bullet or a number with its
				// full stop, and the checkbox
				const width =
					indent.replaceAll('\t', '    ').length * 0.5 +
					(signs === 1 ? 0.65 : signs * 0.55 + 0.2) +
					(task ? 1.2 : 0);
				found.push(
					Decoration.line({
						attributes: { style: `padding-left: ${width}em; text-indent: -${width}em` }
					}).range(line.from),
					Decoration.mark({
						class: 'cm-list-prefix',
						attributes: { style: `width: ${width}em` }
					}).range(line.from, end)
				);
			}
		});
	return Decoration.set(found, true);
}

const hanging = ViewPlugin.fromClass(
	class {
		decorations: DecorationSet;
		constructor(view: EditorView) {
			this.decorations = hangingLists(view);
		}
		update(update: ViewUpdate) {
			if (
				update.docChanged ||
				update.viewportChanged ||
				syntaxTree(update.startState) !== syntaxTree(update.state)
			)
				this.decorations = hangingLists(update.view);
		}
	},
	{ decorations: (plugin) => plugin.decorations }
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
				hanging,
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
