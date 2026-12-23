<script lang="ts">
	import type { Snippet, ComponentProps } from 'svelte';
	import type { HTMLAttributes } from 'svelte/elements';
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
		indent = 'pl-4',
		row,
		...label
	}: Omit<ComponentProps<typeof RowLabel>, 'fold' | 'id' | 'children'> & {
		rowKey: string;
		count?: number;
		unread?: boolean;
		actions?: Snippet;
		summary?: Snippet;
		children?: Snippet;
		oncollapse?: () => void;
		indent?: string;
		row?: HTMLAttributes<HTMLDivElement>;
	} = $props();
	const outline = useOutline();
	const open = $derived(outline.folds.isOpen(rowKey));
	function toggle() {
		const closing = open;
		outline.folds.setOpen(rowKey, !closing);
		if (closing) oncollapse?.();
	}
</script>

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
	<div data-outline-children class={indent}>{@render children()}</div>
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
