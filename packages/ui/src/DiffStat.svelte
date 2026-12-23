<script lang="ts">
	import type { ClassValue } from 'svelte/elements';

	/** Lines added and removed; `added` is `null` for a binary file. */
	let {
		added,
		removed,
		faint = false,
		class: className = 'code-dense'
	}: {
		added: number | null;
		removed: number | null;
		/** Put aside (a file marked as viewed): faint, not coloured. */
		faint?: boolean;
		class?: ClassValue;
	} = $props();
</script>

<span class={['shrink-0', className]}>
	{#if added === null}
		<span class={faint ? 'text-faint' : 'text-muted'}>binary</span>
	{:else}
		{#if added}<span class={faint ? 'text-faint' : 'text-ok'}>+{added}</span>{/if}
		{#if removed}<span class={faint ? 'text-faint' : 'text-danger'}>−{removed}</span>{/if}
	{/if}
</span>
