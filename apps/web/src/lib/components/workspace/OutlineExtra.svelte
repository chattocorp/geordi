<script lang="ts">
	import OutlineFrame from '@geordi/ui/OutlineFrame.svelte';
	import OutlineItem from '@geordi/ui/OutlineItem.svelte';
	import { neutralFrame } from '@geordi/ui/outline';
	import OutlinePullLink from './OutlinePullLink.svelte';
	import { extraRow } from './outline-rows.ts';
	import type { TeamRoster } from './team-work.ts';
	let { extra, label }: { extra: TeamRoster['extras'][number]; label: string } = $props();
</script>

<OutlineFrame color={neutralFrame}>
	<OutlineItem
		rowKey={extraRow(extra.path).at(-1)}
		title={extra.path}
		{label}
		class="font-mono text-xs"
		indent="pl-8 pr-2"
	>
		{#snippet summary()}
			<span class="ml-auto pl-1 item-meta" title="Worktree created outside Geordi">Unmanaged</span>
		{/snippet}
	</OutlineItem>
	{#if extra.linked}<div data-outline-children class="outline-indent">
			<OutlinePullLink pull={extra.linked} />
		</div>{/if}
</OutlineFrame>
