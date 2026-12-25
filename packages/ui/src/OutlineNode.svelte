<script lang="ts">
	import type { Snippet, ComponentProps } from 'svelte';
	import type { HTMLAttributes } from 'svelte/elements';
	import OutlineFrame from './OutlineFrame.svelte';
	import RowLabel from './RowLabel.svelte';
	import { useOutline } from './outline.ts';

	let {
		rowKey,
		count,
		unread,
		actions,
		summary,
		children,
		oncollapse,
		row,
		color,
		...label
	}: Omit<ComponentProps<typeof RowLabel>, 'fold' | 'id' | 'children'> & {
		rowKey: string;
		/** How many rows are directly under it, which it shows when folded. */
		count: number;
		unread?: boolean;
		actions?: Snippet;
		summary?: Snippet;
		children?: Snippet;
		oncollapse?: () => void;
		row?: HTMLAttributes<HTMLDivElement>;
		/** Any CSS colour: frames the row and everything under it. */
		color?: string;
	} = $props();
	const outline = useOutline();
	const open = $derived(outline.folds.isOpen(rowKey));
	function toggle() {
		const closing = open;
		outline.folds.setOpen(rowKey, !closing);
		if (closing) oncollapse?.();
	}
</script>

{#snippet node()}
	<!-- Keep sibling controls inside the same hit area without nesting interactive elements. -->
	<div
		{...row}
		data-outline-row
		class={[
			row?.class ?? [
				'outline-row @container/outline item flex-wrap gap-0 focus-within:item-active',
				actions && 'pr-1'
			],
			outline.active(rowKey) && 'item-active'
		]}
	>
		<RowLabel
			{...label}
			id={outline.nodeId(rowKey)}
			class={label.class ?? 'h-full'}
			fold={{ count, unread, folded: !open, toggle }}
		>
			{@render summary?.()}
		</RowLabel>
		{@render actions?.()}
	</div>
	{#if open && children}
		<div data-outline-children class="outline-indent">{@render children()}</div>
	{/if}
{/snippet}

{#if color}
	<OutlineFrame {color}>{@render node()}</OutlineFrame>
{:else}
	{@render node()}
{/if}

<style>
	.outline-row:has(> :global([role='alert'])) {
		min-height: calc(var(--spacing) * 8);
		height: auto;
	}
	.outline-row > :global([role='alert']) {
		flex-basis: 100%;
	}
</style>
