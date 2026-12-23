<script lang="ts">
	import { untrack } from 'svelte';
	import Changes from '@geordi/ui/Changes.svelte';
	import Notice from '#lib/ui/Notice.svelte';
	import { changesProps } from './comparison.ts';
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

{#if review.comparison.warning}<Notice>{review.comparison.warning}</Notice>{/if}
<Changes
	outline
	{...changesProps(review.comparison)}
	{activePath}
	sections={review.groups}
	onopen={open}
	onopencombined={() => open()}
	bind:folds={review.folds.current}
/>
