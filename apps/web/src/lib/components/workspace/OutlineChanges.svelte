<script lang="ts">
	import { untrack } from 'svelte';
	import TeamChanges from './TeamChanges.svelte';
	import type { TeamComparisons } from './team-comparisons.svelte.ts';
	import type { Tree } from './team-work.ts';

	let {
		tree,
		comparisons,
		open,
		activePath
	}: {
		tree: Tree;
		comparisons: TeamComparisons;
		open: (path?: string) => void;
		activePath?: string;
	} = $props();

	// Follow this checkout only while its Changes row is expanded.
	const review = untrack(() => comparisons.follow(() => tree));
</script>

<TeamChanges {review} {open} {activePath} flush />
