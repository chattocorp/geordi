<script lang="ts">
	import type { Snippet } from 'svelte';

	/**
	 * A word about something, shown above it while the pointer is on it or it has focus. It
	 * fades in and out: only its opacity changes, so that the fade shows both ways. It is
	 * placed by CSS anchor positioning, fixed to the window: a sheet that clips what overflows
	 * it does not cut it off, and where there is no room to its right or above, it flips. (A
	 * `transform` on an ancestor would make it fixed to that one instead, and clip it again.)
	 */
	// A control that already takes focus can supply its own anchor and decide
	// when to show the tip. Use the same id for its anchor-name and aria-describedby.
	// "within" bounds it horizontally to another named anchor, such as a sidebar.
	type Trigger =
		| { children: Snippet; control?: never }
		| { children?: never; control: { id: string; open: boolean; within?: string; class?: string } };
	let { children, tip, control }: Trigger & { tip: Snippet } = $props();
	const prefix = $props.id();
	const id = $derived(control?.id ?? prefix);
</script>

{#snippet popup()}
	<span
		{id}
		role="tooltip"
		style:position-anchor="--{id}"
		style:position-area={control ? 'top' : 'top span-right'}
		style:justify-self={control && 'anchor-center'}
		style:left={control?.within && 'anchor(--' + control.within + ' left)'}
		style:right={control?.within && 'anchor(--' + control.within + ' right)'}
		style:position-try-fallbacks="flip-inline, flip-block, flip-block flip-inline"
		style:position-visibility="anchors-visible"
		class={[
			'pointer-events-none fixed z-10 card-float px-2.5 py-1.5 text-xs text-ink motion-safe:transition-opacity motion-safe:duration-150',
			control
				? [control.class, !control.open && 'opacity-0']
				: 'my-1.5 whitespace-nowrap opacity-0 group-hover/tip:opacity-100 group-focus/tip:opacity-100'
		]}
	>
		{@render tip()}
	</span>
{/snippet}

{#if children}
	<!-- Keyboard users need focus to read the description. The label has no action to activate. -->
	<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
	<span class="group/tip inline-flex" tabindex="0" aria-describedby={id} style:anchor-name="--{id}">
		{@render children()}
		{@render popup()}
	</span>
{:else}
	{@render popup()}
{/if}
