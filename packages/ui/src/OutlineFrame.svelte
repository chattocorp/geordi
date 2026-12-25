<script lang="ts">
	import type { Snippet } from 'svelte';

	/** Frames rows in `color`: a soft border, and a ground that is barely there.
	 * It keeps its own distance from what is above it. */
	let { color, children }: { color: string; children: Snippet } = $props();
</script>

<div
	data-outline-frame
	class="frame mt-1 flow-root rounded-control border"
	style:--frame-color={color}
>
	{@render children()}
</div>

<style>
	.frame {
		/* A row under the mouse deepens the ground, and the current row more so,
		 * instead of being raised off it. */
		--item-hover-wash: color-mix(in srgb, var(--frame-color) 8%, transparent);
		--item-active-wash: color-mix(in srgb, var(--frame-color) 12%, transparent);
		--item-active-shadow: 0 0 #0000;
		border-color: color-mix(in srgb, var(--frame-color) 30%, transparent);
		background: color-mix(in srgb, var(--frame-color) 4%, transparent);
	}
</style>
