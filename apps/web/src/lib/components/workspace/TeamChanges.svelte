<script lang="ts">
	import { type Snippet } from 'svelte';
	import Changes from '@geordi/ui/Changes.svelte';
	import Notice from '#lib/ui/Notice.svelte';
	import { changesProps } from './comparison.ts';
	import type { TeamComparison } from './team-comparisons.svelte.ts';

	let {
		review,
		combinedHref,
		picker,
		flush,
		activePath,
		open
	}: {
		review: TeamComparison;
		combinedHref?: string;
		picker?: Snippet;
		/** Under a card section's heading, whose icon and title its rows line up with. */
		flush?: boolean;
		activePath?: string;
		open: (path?: string) => void;
	} = $props();
</script>

{#if review.comparison.warning}
	<div class="px-3"><Notice>{review.comparison.warning}</Notice></div>
{/if}
<Changes
	{...changesProps(review.comparison)}
	{activePath}
	{flush}
	scope={picker}
	sections={review.groups}
	onopen={open}
	{combinedHref}
	onopencombined={() => open()}
	bind:view={review.view.current}
	bind:folds={review.folds.current}
/>
