<script lang="ts">
	import type { Snippet } from 'svelte';

	type Props = {
		/** What the buttons are, together: the group's accessible name. */
		label: string;
		/** Share the available width between the buttons on each row. */
		fill?: boolean;
		/** `Button`s, which become segments of one pill. */
		children: Snippet;
	};
	let { label, fill = false, children }: Props = $props();
</script>

<!--
	Buttons joined into one pill, a pixel apart: one thing with several ways to go,
	rather than several things. Each keeps its own variant, so the main one still stands out.
-->
<div
	role="group"
	aria-label={label}
	class={[
		'inline-flex max-w-full shrink-0 flex-wrap gap-px overflow-hidden *:not-focus-visible:rounded-none *:focus-visible:-outline-offset-2',
		fill ? 'grow rounded-card *:grow' : 'rounded-full'
	]}
>
	{@render children()}
</div>
