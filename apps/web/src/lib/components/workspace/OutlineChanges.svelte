<script lang="ts">
	import { untrack } from 'svelte';
	import TeamChanges from './TeamChanges.svelte';
	import type { TeamComparisons } from './team-comparisons.svelte.ts';
	import type { TeamItem } from './team-work.ts';

	let {
		item,
		comparisons,
		open,
		activePath
	}: {
		item: TeamItem;
		comparisons: TeamComparisons;
		open: (path?: string) => void;
		activePath?: string;
	} = $props();

	// Follow this comparison only while its Changes row is expanded.
	const review = untrack(() => comparisons.follow(() => item));
</script>

<TeamChanges {review} {open} {activePath} flush />
