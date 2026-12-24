<script lang="ts">
	import { useOutline } from '@geordi/ui/outline';
	import type { Snippet } from 'svelte';
	import { cubicOut } from 'svelte/easing';
	import { prefersReducedMotion } from 'svelte/motion';
	import type { TransitionConfig } from 'svelte/transition';
	import Disclosure from '@geordi/ui/Disclosure.svelte';

	const outline = useOutline();
	let {
		title,
		rowKey,
		resizable = false,
		height = $bindable(),
		icon,
		summary,
		children,
		onexpanded,
		open = $bindable(false)
	}: {
		title: string;
		/** Where the Outline can jump to it. */
		rowKey?: string;
		resizable?: boolean;
		height?: number;
		icon: Snippet;
		summary: Snippet;
		children: Snippet;
		onexpanded?: () => void;
		open?: boolean;
	} = $props();

	// Let short lists fit their contents until someone chooses a height.
	let preview = $state<number>();
	const size = $derived(preview ?? height);
	let measured = $state(0);
	let start: { y: number; height: number } | undefined;
	const minimum = 96;
	const maximum = 1200;

	function clamp(value: number) {
		return Math.min(maximum, Math.max(minimum, value));
	}

	function drag(event: PointerEvent & { currentTarget: HTMLElement }) {
		if (!event.isPrimary || event.button !== 0) return;
		event.preventDefault();
		event.currentTarget.setPointerCapture(event.pointerId);
		start = { y: event.clientY, height: measured };
	}

	function nudge(event: KeyboardEvent) {
		if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
		event.preventDefault();
		height = clamp(measured + (event.key === 'ArrowDown' ? 32 : -32));
	}

	// Checks and files can arrive mid-transition. Follow their natural height.
	const expand: (node: Element) => TransitionConfig = () => ({
		duration: prefersReducedMotion.current ? 0 : 120,
		easing: cubicOut,
		css: (t) => `grid-template-rows: ${t}fr`
	});
</script>

<Disclosure
	leading={!!outline}
	summaryId={rowKey && outline?.nodeId(rowKey)}
	bind:open
	class="work-section group/section open:mb-1 motion-safe:transition-[margin-bottom] motion-safe:duration-120"
	summaryClass={`item w-full pr-2 pl-1 whitespace-nowrap group-open/section:text-ink motion-safe:*:duration-120 ${outline ? 'outline-row' : 'py-1 text-xs'} ${rowKey && outline?.active(rowKey) ? 'item-active' : ''}`}
>
	{#snippet heading()}
		<span class="flex min-w-0 flex-1 items-center gap-2">
			<span class={['flex shrink-0 items-center font-medium', outline ? 'gap-2' : 'gap-1']}>
				<span class={['grid shrink-0 place-items-center', outline ? 'size-4' : 'size-6']}>
					{@render icon()}
				</span>
				<span>{title}</span>
			</span>
			{@render summary()}
		</span>
	{/snippet}
	{#if open && outline}
		<div class="outline-indent">{@render children()}</div>
	{:else if open}
		<div class="grid grid-cols-1 items-start fold-body" transition:expand onintroend={onexpanded}>
			<div
				bind:clientHeight={measured}
				style:height={size === undefined ? undefined : size + 'px'}
				class={[
					'section-body flex min-w-0 flex-col overflow-hidden text-xs',
					size === undefined && 'max-h-80'
				]}
			>
				{@render children()}
				{#if resizable}
					<!-- svelte-ignore a11y_no_noninteractive_element_interactions, a11y_no_noninteractive_tabindex -->
					<div
						role="separator"
						tabindex="0"
						aria-label={`Resize ${title}`}
						aria-valuemin={Math.min(minimum, measured)}
						aria-valuemax={maximum}
						aria-valuenow={measured}
						title="Drag to resize. Double-click to reset."
						class="group/resize flex h-3 shrink-0 cursor-row-resize touch-none items-center justify-center select-none"
						onpointerdown={drag}
						onpointermove={(event) => {
							if (start && event.currentTarget.hasPointerCapture(event.pointerId))
								preview = clamp(start.height + event.clientY - start.y);
						}}
						onlostpointercapture={() => {
							if (preview !== undefined) height = preview;
							preview = undefined;
							start = undefined;
						}}
						ondblclick={() => (height = undefined)}
						onkeydown={nudge}
					>
						<span
							class="h-1 w-8 rounded-full bg-faint group-hover/resize:bg-muted group-focus-visible/resize:bg-accent"
						></span>
					</div>
				{/if}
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
