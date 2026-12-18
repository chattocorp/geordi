<script lang="ts">
	import { untrack, type Snippet } from 'svelte';
	import Changes from '@geordi/ui/Changes.svelte';
	import Notice from '#lib/ui/Notice.svelte';
	import { changesProps } from './comparison.ts';
	import type { TeamComparison } from './team-comparisons.svelte.ts';

	let {
		follow,
		picker,
		activePath,
		open
	}: {
		follow: () => TeamComparison;
		picker?: Snippet;
		activePath?: string;
		open: (path?: string) => void;
	} = $props();

	// The Changes tab reuses the open diff. A card follows its own
	// comparison only while expanded. Both share view and fold preferences.
	const review = untrack(() => follow());
</script>

{#if review.comparison.warning}
	<div class="px-3"><Notice>{review.comparison.warning}</Notice></div>
{/if}
<Changes
	{...changesProps(review.comparison)}
	{activePath}
	scope={picker}
	sections={review.groups}
	onopen={open}
	onopencombined={() => open()}
	bind:view={review.view.current}
	bind:folds={review.folds.current}
/>
