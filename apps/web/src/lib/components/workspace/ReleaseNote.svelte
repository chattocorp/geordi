<script lang="ts">
	import { inOutline } from '@geordi/ui/outline';
	import type { ReleaseNote } from '@geordi/protocol';
	import Button from '@geordi/ui/Button.svelte';
	import Markdown from '../Markdown.svelte';
	import type { ReleaseEditor } from './release-editor.svelte.ts';

	const outline = inOutline();
	let {
		note,
		pkg,
		editor,
		editorVisible,
		onopen,
		onsave
	}: {
		note: ReleaseNote;
		pkg: string;
		editor: ReleaseEditor;
		editorVisible: boolean;
		onopen?(path: string): void;
		onsave?: (path: string, original: string, body: string) => Promise<unknown>;
	} = $props();
	const draft = $derived(editor.draft);
</script>

<!-- its kind, and the file it is: which opens as a diff -->
<div class="flex items-center gap-1 pb-2">
	<button
		type="button"
		disabled={!onopen}
		onclick={() => onopen?.(note.path)}
		title={onopen ? 'Open ' + note.path : note.path}
		class:text-xs={!outline}
		class="group flex min-w-0 flex-1 items-center gap-2 text-left"
	>
		<span class={['dot', note.breaking ? 'bg-danger' : 'bg-accent']}></span>
		<span
			class={['font-medium first-letter:uppercase', note.breaking ? 'text-danger' : 'text-ink']}
		>
			{note.type}{#if note.breaking && note.type !== 'breaking'}, breaking{/if}
		</span>
		<span
			class:code-dense={!outline}
			class:font-mono={outline}
			class="min-w-0 flex-1 truncate text-right text-muted group-hover:text-ink"
		>
			{note.path.split('/').at(-1)}
		</span>
		{#if onopen}<span
				class="icon-[lucide--chevron-right] size-3 shrink-0 text-muted group-hover:text-ink"
			></span>{/if}
	</button>
	{#if onsave && !editorVisible}
		<Button
			label="Edit {note.path.split('/').at(-1)}"
			size="sm"
			variant="ghost"
			icon="icon-[lucide--pencil]"
			onclick={() => editor.edit(pkg, note)}
		/>
	{/if}
</div>
{#if draft?.pkg === pkg && draft.path === note.path}
	<textarea
		class="w-full input"
		aria-label="Change note text"
		rows="5"
		bind:value={draft.body}
		disabled={editor.saving}
		{@attach (element) => {
			element.focus();
		}}></textarea>
	{#if draft.problem}<p role="alert" class="text-xs text-danger">{draft.problem}</p>{/if}
	<div class="mt-2 flex justify-end gap-2">
		<Button
			size="sm"
			variant="ghost"
			disabled={editor.saving}
			onclick={() => (editor.draft = undefined)}
		>
			Cancel
		</Button>
		<Button
			size="sm"
			variant="primary"
			busy={editor.saving}
			disabled={!onsave || !draft.body.trim() || draft.body === draft.original}
			onclick={() => onsave && editor.save(onsave)}
		>
			Save
		</Button>
	</div>
{:else}
	<Markdown text={note.body} />
{/if}
