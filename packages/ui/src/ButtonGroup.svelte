<script lang="ts">
	import type { Snippet } from 'svelte';

	type Props = {
		/** What the buttons are, together: the group's accessible name. */
		label: string;
		/** Share the available width between the buttons in a single row. */
		fill?: boolean;
		class?: string;
		/** `Button`s, which become segments of one pill. */
		children: Snippet;
	};
	let { label, fill = false, class: extra, children }: Props = $props();
</script>

<!--
	Buttons joined into one pill, a pixel apart: one thing with several ways to go,
	rather than several things. Each keeps its own variant, so the main one still stands out.
-->
<div
	role="group"
	aria-label={label}
	class={[
		'inline-flex shrink-0 gap-px overflow-hidden rounded-full *:not-focus-visible:rounded-none *:focus-visible:-outline-offset-2',
		fill ? 'grow *:grow' : 'max-w-full flex-wrap',
		extra
	]}
>
	{@render children()}
</div>
