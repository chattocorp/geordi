<script lang="ts">
	import OutlineItem from '@geordi/ui/OutlineItem.svelte';
	import OutlinePullLink from './OutlinePullLink.svelte';
	import type { TeamRoster } from './team-work.ts';
	let { extra }: { extra: TeamRoster['extras'][number] } = $props();
</script>

<OutlineItem
	rowKey={'extra:' + extra.path}
	title={extra.path}
	label={extra.branch ?? extra.path}
	class="font-mono text-xs"
	indent="px-2"
/>
{#if extra.linked}<div class="pl-5"><OutlinePullLink pull={extra.linked} /></div>{/if}
