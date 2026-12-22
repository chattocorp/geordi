<script lang="ts">
	import type { Snippet } from 'svelte';
	import Button from '@geordi/ui/Button.svelte';
	import { retryOf } from '@geordi/ui/actions';

	/**
	 * Says above the composer that an agent did not get to the end of its turn, and offers to
	 * have it carry on. One that was cut off from outside only waits for that: nothing is wrong.
	 */
	let {
		name,
		interrupted,
		reason,
		busy = false,
		onretry,
		children
	}: {
		name: string;
		interrupted?: boolean;
		/** Why it failed, where the conversation above does not say so. */
		reason?: string;
		busy?: boolean;
		/** Given what to tell the agent. */
		onretry?: (prompt: string) => void;
		children?: Snippet;
	} = $props();
	const action = $derived(retryOf({ interrupted }));
</script>

<div class="flex flex-wrap items-center gap-2 py-2 pr-3 pl-4 text-sm">
	<span
		aria-hidden="true"
		class={[
			'size-4 shrink-0',
			interrupted
				? 'icon-[lucide--circle-pause] text-muted'
				: 'icon-[lucide--triangle-alert] text-danger'
		]}
	></span>
	<span class="line-clamp-3 min-w-0 flex-1 basis-60 break-words">
		{name}
		{interrupted ? 'was interrupted' : reason ? `could not finish: ${reason}` : 'could not finish'}
	</span>
	<span class="ml-auto flex items-center gap-2">
		{@render children?.()}
		{#if onretry}
			<Button size="sm" icon={action.icon} {busy} onclick={() => onretry(action.prompt)}>
				{action.label}
			</Button>
		{/if}
	</span>
</div>
