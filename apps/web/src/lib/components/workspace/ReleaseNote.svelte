<script lang="ts">
	import { inOutline } from '@geordi/ui/outline';
	import type { ReleaseNote } from '@geordi/protocol';
	import Button from '@geordi/ui/Button.svelte';
	import { noteKind } from '#lib/release-notes.ts';
	import { wordDiff } from '#lib/word-diff.ts';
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
	const kind = $derived(noteKind(note));
	const earlier = $derived(note.change?.kind === 'edited' ? note.change : undefined);
	const earlierKind = $derived(earlier && noteKind(earlier));
	const diff = $derived(earlier && wordDiff(earlier.body, note.body));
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
		{#if earlierKind && earlierKind !== kind}
			<span class="inline-block shrink-0 text-muted first-letter:uppercase">{earlierKind}</span>
			<span role="img" aria-label="changed to" class="icon-[lucide--arrow-right] size-3 shrink-0"
			></span>
		{/if}
		<span
			class={[
				'inline-block shrink-0 font-medium first-letter:uppercase',
				note.breaking ? 'text-danger' : 'text-ink'
			]}
		>
			{kind}
		</span>
		{#if earlier && earlierKind === kind}<span class="shrink-0 text-muted">edited</span>{/if}
		<span
			class="min-w-0 flex-1 truncate text-right font-mono item-meta text-muted group-hover:text-ink"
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
{:else if diff?.rewritten}
	<div class="space-y-2">
		{#each diff.parts as { kind, text } (kind)}
			<svelte:element
				this={kind === 'removed' ? 'del' : 'ins'}
				class={[
					'block rounded-control px-2 py-1',
					kind === 'removed' ? 'tone-danger' : 'tone-ok no-underline'
				]}
			>
				<Markdown {text} />
			</svelte:element>
		{/each}
	</div>
{:else if diff}
	<!-- the note's source: Markdown can't be drawn with half of a mark taken out -->
	<div class="prose max-w-none">
		<p class="whitespace-pre-wrap">
			{#each diff.parts as { kind, text }, index (index)}
				{#if kind === 'removed'}<del class="tone-danger">{text}</del>
				{:else if kind === 'added'}<ins class="tone-ok no-underline">{text}</ins>
				{:else}{text}{/if}
			{/each}
		</p>
	</div>
{:else}
	<Markdown text={note.body} />
{/if}
