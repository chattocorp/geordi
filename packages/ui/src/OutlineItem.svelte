<script lang="ts">
	import type { Snippet } from 'svelte';
	import { useOutline } from './outline.ts';

	let {
		label,
		href,
		onclick,
		title,
		external,
		rowKey,
		current,
		icon,
		summary,
		actions,
		indent = 'px-1',
		class: extra
	}: {
		label: string;
		href?: string;
		onclick?: (event: MouseEvent) => void;
		title?: string;
		external?: boolean;
		rowKey?: string;
		current?: boolean;
		icon?: Snippet;
		summary?: Snippet;
		actions?: Snippet;
		indent?: string;
		class?: string;
	} = $props();
	const outline = useOutline();
	const id = $derived(rowKey ? outline.nodeId(rowKey) : undefined);
	const style = $derived(['flex h-full min-w-0 flex-1 items-center gap-1', indent]);
</script>

{#snippet content()}
	{#if icon}<span class="mx-1 grid size-4 shrink-0 place-items-center">{@render icon()}</span>{/if}
	<span class={['truncate', extra]}>{label}</span>
	{@render summary?.()}
{/snippet}

<div
	class={[
		'group/leaf outline-row item w-full gap-0 text-muted focus-within:item-active',
		(current || (rowKey && outline.active(rowKey))) && 'item-active'
	]}
>
	{#if href}
		<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- callers supply resolved links -->
		<a
			{id}
			{title}
			{href}
			{onclick}
			aria-current={current || undefined}
			target={external ? '_blank' : undefined}
			rel={external ? 'noreferrer' : undefined}
			class={style}
		>
			{@render content()}
		</a>
	{:else if onclick}
		<button type="button" {id} {title} {onclick} aria-current={current || undefined} class={style}>
			{@render content()}
		</button>
	{:else}
		<span {id} {title} tabindex="-1" class={style}>{@render content()}</span>
	{/if}
	{@render actions?.()}
</div>
