<script lang="ts">
	import type { TurnUsage } from '@geordi/protocol';
	import TokenUsage from '../TokenUsage.svelte';
	import WorkspaceHeading from './WorkspaceHeading.svelte';
	let {
		title,
		prompt,
		subtitle = 'Team Chat',
		repo,
		usage,
		label
	}: {
		title: string;
		prompt?: string;
		subtitle?: string;
		repo?: string;
		usage?: TurnUsage;
		label: string;
	} = $props();
</script>

<div class="min-w-0 flex-1">
	<WorkspaceHeading {title} {prompt} />
	<div class="flex items-center gap-1 overflow-hidden text-xs text-muted">
		<span class="truncate" title={repo}>{repo ? repo + ' · ' : ''}{subtitle}</span>
		{#if usage}· <TokenUsage {usage} {label} />{/if}
	</div>
</div>
