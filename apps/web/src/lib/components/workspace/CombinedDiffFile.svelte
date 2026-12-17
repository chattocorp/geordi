<script lang="ts">
	import type { Snippet } from 'svelte';
	let { children }: { children: Snippet } = $props();

	// Fetch local versions or parse a PR patch only once its file comes into view.
	let reached = $state(false);
	function observe(node: HTMLElement) {
		const observer = new IntersectionObserver(([entry]) => {
			if (entry.isIntersecting) reached = true;
		});
		observer.observe(node);
		return () => observer.disconnect();
	}
</script>

{#if reached}
	{@render children()}
{:else}
	<p class="p-5 text-sm text-muted" {@attach observe}>Loading the diff…</p>
{/if}
