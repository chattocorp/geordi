import { mount, unmount } from 'svelte';
import {
	EditorState,
	Facet,
	Compartment,
	StateEffect,
	StateField,
	Transaction,
	type ChangeDesc
} from '@codemirror/state';
import { EditorView, Decoration, WidgetType, keymap } from '@codemirror/view';
import { history, historyKeymap, invertedEffects, standardKeymap } from '@codemirror/commands';
import type { ReadPullTitles } from './references.ts';
import PillButton from './Pill.svelte';
import {
	conversationLabel,
	offsetPills,
	pathLines,
	validPills,
	type Pill,
	type CheckPaths
} from './pills.ts';

function mapped(pills: Pill[], changes: ChangeDesc) {
	return pills.flatMap((p) => {
		const from = changes.mapPos(p.from, 1);
		const to = changes.mapPos(p.to, -1);
		return to <= from || to - from !== p.to - p.from ? [] : [{ ...p, from, to }];
	});
}
// Keep the text as the document. Only the ranges and their rendering are extra.
const setPills = StateEffect.define<Pill[]>({ map: mapped });
const ranges = StateField.define<Pill[]>({
	create: () => [],
	update(value, tr) {
		for (const effect of tr.effects) if (effect.is(setPills)) return effect.value;
		return tr.docChanged ? mapped(value, tr.changes) : value;
	}
});

const pullTitles = Facet.define<ReadPullTitles>();
class Widget extends WidgetType {
	pill: Pill;
	text: string;
	selected: boolean;
	component?: ReturnType<typeof mount>;
	constructor(pill: Pill, text: string, selected: boolean) {
		super();
		this.pill = pill;
		this.text = text;
		this.selected = selected;
	}
	eq(other: Widget) {
		return (
			this.pill.from === other.pill.from &&
			this.pill.kind === other.pill.kind &&
			this.text === other.text &&
			this.selected === other.selected
		);
	}
	toDOM(view: EditorView) {
		const target = document.createElement('span');
		const { kind, from, to } = this.pill;
		this.component = mount(PillButton, {
			target,
			props: {
				kind,
				text: this.text,
				pulls: view.state.facet(pullTitles)[0],
				selected: this.selected,
				edit: (value: string) => {
					if (view.state.readOnly) return;
					const space = kind === 'recipient' && view.state.sliceDoc(to, to + 1) === ' ';
					replace(
						view,
						from,
						space ? to + 1 : to,
						value,
						value ? [{ ...this.pill, from: 0, to: value.length }] : []
					);
				}
			}
		});
		return target;
	}
	destroy() {
		if (this.component) void unmount(this.component);
	}
}
function decorate(state: EditorState) {
	const selection = state.selection.main;
	return Decoration.set(
		state.field(ranges).map((p) =>
			Decoration.replace({
				widget: new Widget(
					p,
					state.sliceDoc(p.from, p.to),
					selection.from <= p.from && selection.to >= p.to
				)
			}).range(p.from, p.to)
		)
	);
}
const decorations = StateField.define({
	create: decorate,
	update: (value, tr) =>
		tr.selection || tr.state.field(ranges) !== tr.startState.field(ranges)
			? decorate(tr.state)
			: value,
	provide: (f) => EditorView.decorations.from(f)
});

function replace(
	view: EditorView,
	from: number,
	to: number,
	insert: string,
	pills: Pill[],
	skip = 0
) {
	const changes = view.state.changes({ from, to, insert });
	const next = [...mapped(view.state.field(ranges), changes), ...offsetPills(pills, from)].sort(
		(a, b) => a.from - b.from
	);
	view.dispatch({
		changes,
		effects: setPills.of(next),
		selection: { anchor: from + insert.length + skip },
		scrollIntoView: true,
		userEvent: 'input.paste'
	});
	view.focus();
}

const mime = 'application/x-geordi-pills';
function copy(view: EditorView, event: ClipboardEvent, cut = false) {
	const { from, to } = view.state.selection.main;
	const pills = view.state.field(ranges).filter((p) => p.from >= from && p.to <= to);
	if (!pills.length || !event.clipboardData) return false;
	event.clipboardData.setData('text/plain', view.state.sliceDoc(from, to));
	// Copy the name, never the authorization to address a teammate on paste.
	event.clipboardData.setData(
		mime,
		JSON.stringify(
			offsetPills(
				pills.filter((p) => p.kind !== 'recipient'),
				-from
			)
		)
	);
	if (cut && !view.state.readOnly)
		view.dispatch({ ...view.state.replaceSelection(''), userEvent: 'delete.cut' });
	return true;
}

type Options = {
	pulls?: ReadPullTitles;
	keydown: (event: KeyboardEvent) => void;
	paste?: (event: ClipboardEvent) => void;
	paths?: CheckPaths;
	change: (text: string, pills: Pill[]) => void;
	cursor: (position: number, focused: boolean) => void;
};

export function composerEditor(parent: HTMLElement, options: Options) {
	let plain = false;
	function insert(text: string, pills: Pill[]) {
		const { from, to } = view.state.selection.main;
		replace(view, from, to, text, pills);
	}
	function paste(event: ClipboardEvent) {
		if (view.state.readOnly) return true;
		const bypass = plain;
		plain = false;
		if (!bypass) options.paste?.(event);
		if (event.defaultPrevented) return true;
		const data = event.clipboardData;
		const text = data?.getData('text/plain').replace(/\r\n?/g, '\n');
		if (!data || !text) return false;
		if (bypass) {
			insert(text, []);
			return true;
		}
		const saved = data.getData(mime);
		if (saved) {
			try {
				const pills: unknown = JSON.parse(saved);
				if (validPills(pills, text.length)) {
					insert(text, pills);
					return true;
				}
			} catch {
				/* fall through to plain clipboard data */
			}
		}
		if (conversationLabel(text)) {
			insert(text, [{ kind: 'conversation', from: 0, to: text.length }]);
			return true;
		}
		const paths = options.paths && pathLines(text);
		const from = view.state.selection.main.from;
		const fallback: Pill[] =
			text.split('\n').length >= 20 ? [{ kind: 'text', from: 0, to: text.length }] : [];
		insert(text, fallback);
		if (paths && options.paths) void resolvePaths(paths, options.paths, text, from);
		return true;
	}

	// Paste immediately. Follow edits around the paste until the daemon replies.
	// An edit inside it, undo, or a switch to another draft cancels the lookup.
	const pending = new Set<{ from: number; to: number }>();
	async function resolvePaths(paths: string[], check: CheckPaths, text: string, from: number) {
		const span = { from, to: from + text.length };
		pending.add(span);
		let kinds;
		try {
			kinds = await check(paths);
		} catch {
			return;
		} finally {
			pending.delete(span);
		}
		if (
			span.from < 0 ||
			view.state.sliceDoc(span.from, span.to) !== text ||
			kinds.length !== paths.length ||
			kinds.some((k) => !k)
		)
			return;
		let pos = span.from;
		const added = text
			.replace(/\n$/, '')
			.split('\n')
			.map((line, i) => {
				const start = pos;
				pos += line.length + 1;
				return { kind: kinds[i]!, from: start, to: pos - 1 };
			});
		const others = view.state.field(ranges).filter((p) => p.from !== span.from);
		view.dispatch({
			effects: setPills.of([...others, ...added].sort((a, b) => a.from - b.from)),
			annotations: Transaction.addToHistory.of(false)
		});
	}
	function cancelChecks() {
		for (const span of pending) span.from = -1;
		pending.clear();
	}
	const config = new Compartment();
	const extensions = [
		options.pulls ? pullTitles.of(options.pulls) : [],
		ranges,
		decorations,
		EditorView.lineWrapping,
		EditorView.atomicRanges.of((v) => v.state.field(decorations)),

		history(),
		invertedEffects.of((tr) => (tr.docChanged ? [setPills.of(tr.startState.field(ranges))] : [])),
		EditorView.domEventHandlers({
			keydown(event, v) {
				plain = event.shiftKey && (event.metaKey || event.ctrlKey) && event.code === 'KeyV';
				options.keydown(event);
				if (event.defaultPrevented) return true;
				const sel = v.state.selection.main;
				if (event.key === 'Backspace' && sel.empty && !event.isComposing) {
					const pill = v.state.field(ranges).find((p) => p.to === sel.head);
					if (pill) {
						v.dispatch({ selection: { anchor: pill.to, head: pill.from } });
						return true;
					}
				}
				return false;
			},
			keyup() {
				plain = false;
			},
			paste,
			copy: (e, v) => copy(v, e),
			cut: (e, v) => copy(v, e, true),
			drop: (e) => e.dataTransfer?.types.includes('Files') ?? false
		}),
		keymap.of([...historyKeymap, ...standardKeymap]),
		EditorView.updateListener.of((u) => {
			if (u.docChanged)
				for (const span of pending) {
					const from = u.changes.mapPos(span.from, 1),
						to = u.changes.mapPos(span.to, -1);
					if (to - from !== span.to - span.from) {
						span.from = -1;
						pending.delete(span);
					} else {
						span.from = from;
						span.to = to;
					}
				}
			if (u.docChanged || u.startState.field(ranges) !== u.state.field(ranges))
				options.change(u.state.doc.toString(), u.state.field(ranges));
			if (
				u.selectionSet ||
				u.focusChanged ||
				u.docChanged ||
				u.startState.field(ranges) !== u.state.field(ranges)
			) {
				const sel = u.state.selection.main;
				options.cursor(
					sel.empty && !u.state.field(ranges).some((p) => p.to === sel.head) ? sel.head : -1,
					u.view.hasFocus
				);
			}
		})
	];
	const view: EditorView = new EditorView({ parent, extensions: [extensions, config.of([])] });
	return {
		view,
		destroy() {
			cancelChecks();
			view.destroy();
		},
		insert,
		configure(attributes: Record<string, string>, disabled: boolean) {
			view.dispatch({
				effects: config.reconfigure([
					EditorView.contentAttributes.of(attributes),
					EditorView.editable.of(!disabled),
					EditorState.readOnly.of(disabled)
				])
			});
		},
		complete(
			from: number,
			to: number,
			text: string,
			pill: { kind: 'reference' | 'skill' | 'file' } | { kind: 'recipient'; recipientId: string }
		) {
			const space = /\s/.test(view.state.sliceDoc(to, to + 1));
			replace(
				view,
				from,
				to,
				text + (space ? '' : ' '),
				[{ from: 0, to: text.length, ...pill }],
				space ? 1 : 0
			);
		},
		reset(text: string, pills: Pill[]) {
			if (
				text === view.state.doc.toString() &&
				JSON.stringify(pills) === JSON.stringify(view.state.field(ranges))
			)
				return;
			cancelChecks();
			view.setState(
				EditorState.create({
					doc: text,
					extensions: [
						extensions,
						config.of(config.get(view.state) ?? []),
						ranges.init(() => (validPills(pills, text.length, true) ? pills : []))
					]
				})
			);
		}
	};
}
