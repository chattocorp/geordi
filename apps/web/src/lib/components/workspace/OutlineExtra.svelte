<script lang="ts">
	import OutlineFrame from '@geordi/ui/OutlineFrame.svelte';
	import OutlineItem from '@geordi/ui/OutlineItem.svelte';
	import { neutralFrame } from '@geordi/ui/outline';
	import OutlinePullLink from './OutlinePullLink.svelte';
	import type { TeamRoster } from './team-work.ts';
	let { extra }: { extra: TeamRoster['extras'][number] } = $props();
</script>

<OutlineFrame color={neutralFrame}>
	<OutlineItem
		rowKey={'extra:' + extra.path}
		title={extra.path}
		label={extra.branch ?? extra.path}
		class="font-mono text-xs"
		indent="pl-8 pr-2"
	/>
	{#if extra.linked}<div data-outline-children class="outline-indent">
			<OutlinePullLink pull={extra.linked} />
		</div>{/if}
</OutlineFrame>
