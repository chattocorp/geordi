<script lang="ts">
	import { untrack } from 'svelte';
	import Changes from '@geordi/ui/Changes.svelte';
	import Notice from '#lib/ui/Notice.svelte';
	import { changesProps } from './comparison.ts';
	import type { TeamComparisons } from './team-comparisons.svelte.ts';
	import type { TeamItem } from './team-work.ts';

	let {
		fileFilter,
		item,
		comparisons,
		open,
		activePath
	}: {
		fileFilter: string;
		item: TeamItem;
		comparisons: TeamComparisons;
		open: (path: string) => void;
		activePath?: string;
	} = $props();

	// Follow this comparison only while its Changes row is expanded.
	const review = untrack(() => comparisons.follow(() => item));
	const comparison = $derived(review.comparison);
	const filtered = $derived(
		fileFilter
			? {
					...comparison,
					files: comparison.files?.filter((f) => f.path.toLowerCase().includes(fileFilter))
				}
			: comparison
	);
	let local = $state({ sections: [] as string[], dirs: [] as string[] });
</script>

{#if review.comparison.warning}<Notice>{review.comparison.warning}</Notice>{/if}
<Changes
	{...changesProps(filtered)}
	{activePath}
	sections={review.groups}
	onopen={open}
	bind:folds={
		() => (fileFilter ? local : review.folds.current),
		(value) => {
			if (fileFilter) local = value;
			else review.folds.current = value;
		}
	}
/>
