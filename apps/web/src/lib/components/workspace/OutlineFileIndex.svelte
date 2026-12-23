<script lang="ts">
	import { untrack } from 'svelte';
	import type { TeamComparisons } from './team-comparisons.svelte.ts';
	import type { TeamItem } from './team-work.ts';

	// Give each live checkout subscription or requested PR query the lifetime of the filter.
	let { item, comparisons }: { item: TeamItem; comparisons: TeamComparisons } = $props();
	export const paths = untrack(() => comparisons.fileIndex(() => item));
</script>
