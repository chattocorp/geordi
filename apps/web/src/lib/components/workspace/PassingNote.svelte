<script lang="ts">
	import Spinner from '@geordi/ui/Spinner.svelte';

	/** Something that happened to the workspace, said in passing between messages. */
	let { text, working = false }: { text: string; working?: boolean } = $props();
</script>

<p class="flex items-center gap-3 text-xs text-muted">
	<span class="h-px flex-1 bg-line"></span>
	<span class="flex items-center gap-1.5">
		{#if working}<span class="flex" aria-hidden="true"><Spinner /></span>{/if}
		{text}
	</span>
	<span class="h-px flex-1 bg-line"></span>
</p>
