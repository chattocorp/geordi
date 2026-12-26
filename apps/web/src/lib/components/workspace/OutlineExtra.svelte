<script lang="ts">
	import OutlineFrame from '@geordi/ui/OutlineFrame.svelte';
	import OutlineItem from '@geordi/ui/OutlineItem.svelte';
	import { neutralFrame } from '@geordi/ui/outline';
	import { extraRow } from './outline-rows.ts';
	import type { ExtraTree } from './team-work.ts';
	let {
		extra,
		label,
		within = false
	}: {
		extra: ExtraTree;
		label: string;
		/** It is on a pull request, in the frame of that one. */
		within?: boolean;
	} = $props();
</script>

{#snippet item()}
	<OutlineItem
		rowKey={extraRow(extra).at(-1)}
		title={extra.path}
		{label}
		class="font-mono text-xs"
		indent={within ? 'pl-1 pr-2' : 'pl-8 pr-2'}
		icon={within ? branch : undefined}
	>
		{#snippet summary()}
			<span class="ml-auto pl-1 item-meta" title="Worktree created outside Geordi">Unmanaged</span>
		{/snippet}
	</OutlineItem>
{/snippet}
{#snippet branch()}<span class="icon-[lucide--git-branch] size-4"></span>{/snippet}

{#if within}
	<!-- Tasks and terminals are not those of the worktree it is shown with. -->
	<div data-checkout="">{@render item()}</div>
{:else}
	<OutlineFrame color={neutralFrame}>{@render item()}</OutlineFrame>
{/if}
