<script lang="ts">
	import type { Snippet } from 'svelte';

	/** Frames rows in `color`: a soft border, and a ground that is barely there. */
	let { color, children }: { color: string; children: Snippet } = $props();
</script>

<div data-outline-frame class="frame flow-root rounded-item border" style:--frame-color={color}>
	{@render children()}
</div>

<style>
	.frame {
		/* The current row deepens the ground instead of being raised off it. */
		--item-active-wash: color-mix(in srgb, var(--frame-color) 12%, transparent);
		--item-active-shadow: 0 0 #0000;
		border-color: color-mix(in srgb, var(--frame-color) 30%, transparent);
		background: color-mix(in srgb, var(--frame-color) 4%, transparent);
	}
</style>
