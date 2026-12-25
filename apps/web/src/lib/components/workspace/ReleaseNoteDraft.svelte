<script lang="ts">
	import Button from '@geordi/ui/Button.svelte';
	import type { NoteDraft, ReleaseEditor } from './release-editor.svelte.ts';

	let {
		draft,
		editor,
		problem = draft.problem,
		onsave
	}: {
		draft: NoteDraft;
		editor: ReleaseEditor;
		problem?: string;
		/** Without it, the text can only be copied. */
		onsave?: (path: string, original: string, body: string) => Promise<unknown>;
	} = $props();
</script>

<textarea
	class="w-full input"
	aria-label="Change note text"
	rows="5"
	bind:value={() => draft.body, (body) => editor.write(body)}
	disabled={editor.saving}
	{@attach (element) => {
		// The form also moves when its note leaves the plan: never take the focus from someone
		// who writes elsewhere by now
		if (!document.activeElement?.matches('input, textarea, [contenteditable="true"]'))
			element.focus();
	}}></textarea>
{#if problem}<p role="alert" class="text-xs text-danger">{problem}</p>{/if}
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
