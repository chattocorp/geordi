<script lang="ts">
	import type { Snippet } from 'svelte';

	/**
	 * A row of an outline: a sign, what the row says, and what is nested under it, which it
	 * folds. Every row is one line tall at least (24px of text, 4px above and below), its
	 * sign in a 24px cell in front, so that the text of all rows, and what sits at their
	 * end, lines up. Folding, the sign gives way to a chevron while the row is hovered (or
	 * is the chevron, where the row has no sign).
	 *
	 * A click on the row folds it (`toggles: 'row'`), or only one on its sign (`'sign'`), for
	 * a row whose content is to be read and selected, or has things of its own to click.
	 */
	let {
		sign,
		open = false,
		ontoggle,
		toggles = 'row',
		label,
		class: extra,
		children,
		end,
		trailing,
		nested
	}: {
		/** What the row is, in its cell in front: an icon, a picture, a status. */
		sign?: Snippet;
		/** Whether what is nested under it shows. */
		open?: boolean;
		/** Folds or unfolds it: without, it does not fold, and what is nested always shows. */
		ontoggle?: () => void;
		toggles?: 'row' | 'sign';
		/** What folding it is called, where what it says does not name it well. */
		label?: string;
		/** For what it says: its colour, its weight. */
		class?: string;
		children: Snippet;
		/** What follows what it says, at its end, as part of it: what still shows folded. */
		end?: Snippet;
		/** What can be done with the row, at its very end: shown beside it, never part of it. */
		trailing?: Snippet;
		nested?: Snippet;
	} = $props();

	const folds = $derived(!!ontoggle);
	/** Whether a click anywhere on it folds it. */
	const whole = $derived(folds && toggles === 'row');
	/** What it says, which names its fold button. */
	const text = $props.id();

	/** A click on the row, but not on what can be clicked in it, nor one that selects text. */
	function clickRow(event: MouseEvent) {
		if ((event.target as Element).closest('a, button, input, textarea, [role="button"]')) return;
		if (window.getSelection()?.toString()) return;
		ontoggle?.();
	}
</script>

{#snippet cell()}
	<span class="grid h-8 w-6 shrink-0 place-items-center">
		{#if sign}
			<span
				class={['col-start-1 row-start-1 grid place-items-center', folds && 'reveal:opacity-0']}
			>
				{@render sign()}
			</span>
		{/if}
		{#if folds}
			<span
				aria-hidden="true"
				class={[
					'col-start-1 row-start-1 icon-[lucide--chevron-right] size-4 text-muted transition-transform motion-reduce:transition-none',
					open && 'rotate-90',
					sign && 'opacity-0 reveal:opacity-100'
				]}
			></span>
		{/if}
	</span>
{/snippet}

{#snippet body()}
	<span id={text} class={['min-w-0 flex-1 py-1 pr-1 leading-6 break-words', extra]}>
		{@render children()}
	</span>
	{#if end}<span class="flex shrink-0 items-start gap-1 pt-1">{@render end()}</span>{/if}
{/snippet}

<!-- A click anywhere on a row that folds as a whole folds it; the keyboard does so with its
     sign, the one fold button it always has (so that folding it keeps focus where it is). -->
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div
	class={[
		'group flex min-h-8 items-start rounded-control pr-1 text-sm',
		whole && 'cursor-pointer hover:bg-hover'
	]}
	onclick={whole ? clickRow : undefined}
>
	<div class="flex min-w-0 flex-1 items-start gap-1 px-1">
		{#if folds}
			<button
				type="button"
				class={['rounded-control', !whole && 'hover:bg-hover']}
				aria-expanded={open}
				aria-label={label}
				aria-labelledby={label ? undefined : text}
				onclick={(event) => {
					event.stopPropagation();
					ontoggle?.();
				}}
			>
				{@render cell()}
			</button>
		{:else}
			{@render cell()}
		{/if}
		{@render body()}
	</div>
	{#if trailing}
		<span class="flex shrink-0 items-start gap-1 pt-1">{@render trailing()}</span>
	{/if}
</div>
{#if nested && (!folds || open)}
	<div role="group" class="tree-indent mt-px flex flex-col gap-px">{@render nested()}</div>
{/if}
