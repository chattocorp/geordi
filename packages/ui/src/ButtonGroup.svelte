<script lang="ts">
	import type { Snippet } from 'svelte';

	type Props = {
		/** What the buttons are, together: the group's accessible name. */
		label: string;
		/** Share the available width between the buttons in a single row. */
		fill?: boolean;
		/** Separate matching segments with a short rule inside the pill. */
		inset?: boolean;
		class?: string;
		/** `Button`s, which become segments of one pill. */
		children: Snippet;
	};
	let { label, fill = false, inset = false, class: extra, children }: Props = $props();
</script>

<!--
	Buttons joined into one pill: one thing with several ways to go,
	rather than several things. Each keeps its own variant, so the main one still stands out.
-->
<div
	role="group"
	aria-label={label}
	class={[
		'inline-flex shrink-0 overflow-hidden rounded-full *:not-focus-visible:rounded-none *:focus-visible:-outline-offset-2',
		inset
			? '*:relative *:not-last:after:absolute *:not-last:after:inset-y-1.5 *:not-last:after:right-0 *:not-last:after:w-px *:not-last:after:bg-current/20'
			: 'gap-px',
		fill ? 'grow *:grow' : 'max-w-full flex-wrap',
		extra
	]}
>
	{@render children()}
</div>
