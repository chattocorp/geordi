<script lang="ts">
	import { useOutline } from '@geordi/ui/outline';
	import OutlinePullLink from './OutlinePullLink.svelte';
	import type { TeamRoster } from './team-work.ts';
	let { extra }: { extra: TeamRoster['extras'][number] } = $props();
	const { nodeId, active } = useOutline();
</script>

<p
	id={nodeId('extra:' + extra.path)}
	tabindex="-1"
	class:item-active={active('extra:' + extra.path)}
	class="outline-branch h-8 content-center truncate px-2 font-mono text-muted focus:item-active"
	title={extra.path}
>
	{extra.branch ?? extra.path}
</p>
{#if extra.linked}<div class="pl-5"><OutlinePullLink pull={extra.linked} /></div>{/if}
