<script lang="ts">
	import { onDestroy, untrack } from 'svelte';
	import MarkdownEditor from '#lib/ui/MarkdownEditor.svelte';
	import Notice from '#lib/ui/Notice.svelte';
	import { problemOf } from '#lib/problem.ts';

	type Props = {
		/** What is in the workspace's scratchpad file (FDR-021), as it is now. */
		text: string;
		/** Writes all of it. */
		onsave: (text: string) => Promise<unknown>;
	};
	let { text, onsave }: Props = $props();

	/** How long after the last key the notes are written to the file. */
	const PAUSE = 800;
	let draft = $state(untrack(() => text));
	/** Whether something typed here is still to be saved. */
	let dirty = false;
	let timer: ReturnType<typeof setTimeout> | undefined;
	let problem = $state<string>();
	/** What was written from here and has not come back from the file yet. */
	let sent: string[] = [];

	// What is in the file, as a value of its own: the workspace's view comes anew with every
	// look at the worktree, and with the same text more often than not.
	const written = $derived(text);

	// What someone else wrote in the file (the agent, say) shows here at once, but never
	// over what is being typed, and never as an older text of ours that comes back late.
	$effect(() => {
		const file = written;
		if (dirty || (sent.includes(file) && file !== sent.at(-1))) return;
		sent = [];
		draft = file;
	});

	export function markdown() {
		return draft;
	}

	function edited(value: string) {
		draft = value;
		dirty = true;
		clearTimeout(timer);
		timer = setTimeout(save, PAUSE);
	}
	async function save() {
		clearTimeout(timer);
		if (!dirty) return;
		const saving = draft;
		sent.push(saving);
		try {
			await onsave(saving);
			problem = undefined;
			if (draft === saving) dirty = false;
		} catch (error) {
			problem = problemOf(error, 'Could not save your notes');
		}
	}
	onDestroy(save);
</script>

<svelte:window onpagehide={save} />

<div class="flex min-h-0 flex-1 flex-col" onfocusout={save}>
	{#if problem}
		<div class="px-2 pt-2"><Notice>{problem}</Notice></div>
	{/if}
	<MarkdownEditor
		value={draft}
		onchange={edited}
		label="Scratchpad"
		placeholder="Notes, todos, anything worth keeping beside the work…"
	/>
</div>
