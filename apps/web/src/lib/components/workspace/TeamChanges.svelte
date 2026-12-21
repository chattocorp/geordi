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
		activePath,
		open
	}: {
		review: TeamComparison;
		combinedHref?: string;
		picker?: Snippet;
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
	scope={picker}
	sections={review.groups}
	onopen={open}
	{combinedHref}
	onopencombined={() => open()}
	bind:view={review.view.current}
	bind:folds={review.folds.current}
/>
