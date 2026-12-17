<script lang="ts">
	import type { Snippet } from 'svelte';
	import Tooltip from '#lib/ui/Tooltip.svelte';
	import { isWorking, sessionId, type Member } from './team-work.ts';

	let {
		members,
		within,
		live,
		children,
		details
	}: {
		members: Member[];
		within: string;
		live: boolean;
		children: Snippet<[Member, ReturnType<typeof trigger>]>;
		details: Snippet<[Member]>;
	} = $props();
	const prefix = $props.id();

	let hovered = $state<string>();
	let focused = $state<string>();
	// A session can leave the card without firing mouseleave.
	const showing = $derived(
		hovered && members.some((m) => sessionId(m) === hovered) ? hovered : focused
	);

	function trigger(id: string, tipId: string) {
		return {
			style: 'anchor-name: --' + tipId,
			'aria-describedby': tipId,
			onmouseenter: () => (hovered = id),
			onmouseleave: () => (hovered = undefined),
			onfocus: (event: FocusEvent & { currentTarget: HTMLElement }) => {
				if (event.currentTarget.matches(':focus-visible')) focused = id;
			},
			onblur: () => (focused = undefined),
			onkeydown: (event: KeyboardEvent) => {
				if (event.key === 'Escape') hovered = focused = undefined;
			}
		};
	}
</script>

{#each members as m (sessionId(m))}
	{@const key = sessionId(m)}
	{@const working = live && isWorking(m)}
	{@const note = working && m.activity?.note}
	{@const tipId = prefix + '-note-' + key}
	{@const open = showing === key}
	<div class="shrink-0">
		{@render children(m, trigger(key, tipId))}
		<span class="pointer-events-none fixed z-10" class:thought={!!note} class:open>
			{#if note}
				<svg
					class={['fixed h-4 w-6 fill-surface drop-shadow-sm', !open && 'opacity-0']}
					style:position-anchor="--{tipId}"
					style:position-area="top"
					style:position-visibility="anchors-visible"
					viewBox="0 0 24 16"
					aria-hidden="true"
				>
					<circle cx="7" cy="13" r="2.75" />
					<circle cx="18" cy="4.5" r="4.5" />
				</svg>
			{/if}
			<Tooltip
				control={{
					id: tipId,
					open,
					within,
					class: note ? 'mx-2 my-4' : 'mx-2 my-1'
				}}
			>
				{#snippet tip()}
					<span class="block max-w-60 space-y-1 leading-tight wrap-anywhere">
						{#if note}
							<span class="line-clamp-4 text-prose italic">{note}</span>
						{:else}
							<span class="block font-semibold">{m.name}</span>
							{@render details(m)}
						{/if}
					</span>
				{/snippet}
			</Tooltip>
		</span>
	</div>
{/each}

<style>
	@media (prefers-reduced-motion: no-preference) {
		.thought :global([role='tooltip']) {
			transform-origin: bottom center;
			transition:
				opacity 150ms ease-out,
				scale 150ms ease-out,
				translate 150ms ease-out;
		}

		.thought:not(.open) :global([role='tooltip']) {
			scale: 0.94;
			translate: 0 0.25rem;
		}

		.thought.open :global([role='tooltip']) {
			transition-delay: 90ms;
			transition-timing-function: ease-out, cubic-bezier(0.2, 1.6, 0.4, 1), ease-out;
		}

		@starting-style {
			.thought.open :global([role='tooltip']) {
				opacity: 0;
				scale: 0.94;
				translate: 0 0.25rem;
			}
		}

		.thought svg {
			transition: opacity 150ms ease-out;
		}

		.open circle {
			transform-box: fill-box;
			transform-origin: center;
			animation: rise 160ms ease-out both;
		}

		.open circle + circle {
			animation-delay: 55ms;
		}
	}

	@keyframes rise {
		from {
			opacity: 0;
			scale: 0.5;
			translate: 0 0.25rem;
		}
	}
</style>
