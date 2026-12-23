<script lang="ts">
	import type { Agent } from '@geordi/protocol';
	import type { Snippet } from 'svelte';
	import AgentAvatar from './AgentAvatar.svelte';
	let {
		agent,
		avatar,
		children
	}: {
		agent: Agent;
		/** Shown in place of the provider's mark. */
		avatar?: Snippet;
		children: Snippet;
	} = $props();
</script>

<div class="group/reply flex gap-3.5">
	{#if avatar}
		<div class="grid size-8 shrink-0 place-items-center">{@render avatar()}</div>
	{:else}
		<AgentAvatar {agent} />
	{/if}
	<div class="min-w-0 flex-1 space-y-3 pt-0.5">{@render children()}</div>
</div>
