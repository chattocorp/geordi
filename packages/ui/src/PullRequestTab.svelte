<script lang="ts">
	import type { PullRequest } from '@geordi/protocol';
	import { describeChecks } from './checks.ts';
	import Ring from './Ring.svelte';

	/** `merged`: of a workspace with several pull requests (FDR-022), how many have merged. */
	let { pull, merged }: { pull: PullRequest; merged?: { done: number; of: number } } = $props();
	const summary = $derived(pull.checks && describeChecks(pull.checks));
</script>

<span class="icon-[lucide--git-pull-request] size-4 shrink-0"></span>
<span>#{pull.number}</span>
{#if summary}
	<Ring label="Checks: {summary.text}" parts={summary.parts} />
{/if}
{#if merged}
	<span class="truncate text-muted">{merged.done} of {merged.of} merged</span>
{/if}
