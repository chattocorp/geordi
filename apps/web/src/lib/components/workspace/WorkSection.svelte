<script lang="ts">
	import type { Snippet } from 'svelte';
	import { cubicOut } from 'svelte/easing';
	import { prefersReducedMotion } from 'svelte/motion';
	import type { TransitionConfig } from 'svelte/transition';
	import Disclosure from '@geordi/ui/Disclosure.svelte';

	let {
		title,
		icon,
		summary,
		children,
		onexpanded,
		open = $bindable(false)
	}: {
		title: string;
		icon: Snippet;
		summary: Snippet;
		children: Snippet;
		onexpanded?: () => void;
		open?: boolean;
	} = $props();

	// Checks and files can arrive mid-transition. Follow their natural height.
	const expand: (node: Element) => TransitionConfig = () => ({
		duration: prefersReducedMotion.current ? 0 : 120,
		easing: cubicOut,
		css: (t) => `grid-template-rows: ${t}fr`
	});
</script>

<Disclosure
	bind:open
	class="work-section group/section rounded-control open:mb-1 open:bg-sidebar motion-safe:transition-[background-color,margin-bottom] motion-safe:duration-120"
	summaryClass="item w-full py-1 pr-2 pl-1 text-xs whitespace-nowrap group-open/section:rounded-b-none group-open/section:text-ink motion-safe:*:duration-120"
>
	{#snippet heading()}
		<span class="flex min-w-0 flex-1 items-center gap-2">
			<span class="flex shrink-0 items-center gap-1 font-medium">
				<span class="grid size-6 shrink-0 place-items-center">{@render icon()}</span>
				<span>{title}</span>
			</span>
			{@render summary()}
		</span>
	{/snippet}
	{#if open}
		<div
			class="grid grid-cols-1 items-start overflow-clip"
			transition:expand
			onintroend={onexpanded}
		>
			<div
				class="section-body flex max-h-80 min-w-0 flex-col overflow-hidden rounded-b-control text-xs"
			>
				{@render children()}
			</div>
		</div>
	{/if}
</Disclosure>

<style>
	/* Keep the content visible until Svelte finishes the closing transition. */
	:global(.work-section)::details-content {
		content-visibility: visible;
	}

	/* Keep Markdown, checks and files at the header size. Diagrams size their own labels. */
	.section-body :global(:not(svg, svg *)) {
		font-size: inherit;
		line-height: inherit;
	}
</style>
