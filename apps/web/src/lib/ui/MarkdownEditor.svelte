<script lang="ts">
	import { referenceMenu } from './editor-references.svelte.ts';
	const menu = referenceMenu();
	import type { Attachment } from 'svelte/attachments';
	import type { MarkdownEditorHandle } from './markdown-editor.ts';

	type Props = {
		/** The Markdown to show: what is typed is not written back to it, but told with `onchange`. */
		value: string;
		onchange?: (value: string) => void;
		/** What it is, for those who cannot see it. */
		label: string;
		placeholder?: string;
		readonly?: boolean;
	};
	let { value, onchange, label, placeholder, readonly = false }: Props = $props();

	let editor = $state.raw<MarkdownEditorHandle>();
	const mount: Attachment<HTMLElement> = (node) => {
		let gone = false;
		// the editor needs a browser, so it is loaded here rather than imported
		void import('./markdown-editor.ts').then(({ createMarkdownEditor }) => {
			if (gone) return;
			editor = createMarkdownEditor(node, {
				menu,
				value,
				label,
				placeholder,
				readonly,
				onchange: (text) => onchange?.(text)
			});
		});
		return () => {
			gone = true;
			editor?.destroy();
			editor = undefined;
		};
	};
	$effect(() => editor?.set(value));
	$effect(() => editor?.setReadonly(readonly));
</script>

<div class="scroller" {@attach mount}></div>
