<script lang="ts">
	import { untrack } from 'svelte';
	import type { TeamComparison } from './team-comparisons.svelte.ts';
	import Button from '@geordi/ui/Button.svelte';
	/** `href`: where the diff has an address, to open it in a window of its own. */
	let {
		open,
		href,
		follow
	}: { open: (path?: string) => void; href?: string; follow: () => TeamComparison } = $props();
	const review = untrack(() => follow());
	const progress = $derived(review.progress);
	const label = $derived(
		progress?.updated.size
			? 'Review updates'
			: progress?.next
				? 'Resume review'
				: progress?.marks.size && !review.comparison.warning
					? 'Reviewed'
					: 'Review'
	);
</script>

<Button
	variant="secondary"
	size="xs"
	aria-label={label === 'Review' ? 'Review changes' : label}
	label={progress?.next ? label + ' · ' + progress.next : 'Open combined diff'}
	{href}
	onclick={(event) => {
		if (href && (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button))
			return;
		event.preventDefault();
		open(progress?.next);
	}}
>
	{label}
	{#if label === 'Reviewed'}<span class="icon-[lucide--check] size-3.5"></span>{/if}
</Button>
