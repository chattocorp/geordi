<script lang="ts">
	import { onDestroy, type Snippet } from 'svelte';
	import { prefersReducedMotion } from 'svelte/motion';
	import { fade } from 'svelte/transition';
	import Tooltip from '#lib/ui/Tooltip.svelte';
	import { isWorking, type Member } from './team-work.ts';

	let {
		members,
		keyOf = (m) => m.id,
		within,
		foldable,
		children,
		details
	}: {
		members: Member[];
		keyOf?: (member: Member) => string;
		within: string;
		foldable?: boolean;
		children: Snippet<[Member, ReturnType<typeof trigger>]>;
		details?: Snippet<[Member]>;
	} = $props();
	const prefix = $props.id();

	// Tool calls refresh the roster much more often than an agent posts a note.
	// Only a new note should bring the bubble back.
	let notes: Record<string, string> = {};
	let timeout: ReturnType<typeof setTimeout>;
	let latest = $state<string>();
	let hovered = $state<string>();
	let focused = $state<string>();
	// A session can leave the row while its avatar has focus. A silent
	// teammate has no bubble to show in place of the latest update.
	function readable(key: string | undefined) {
		if (!key) return;
		const member = members.find((m) => keyOf(m) === key);
		if (member && (details || (isWorking(member) && member.activity?.note))) return key;
	}
	const showing = $derived(readable(hovered) ?? readable(focused) ?? latest);
	$effect(() => {
		const next: Record<string, string> = {};
		for (const m of members) {
			const note = isWorking(m) && m.activity?.note;
			if (!note) continue;
			const key = keyOf(m);
			next[key] = note;
			if (notes[key] === note) continue;
			latest = key;
			clearTimeout(timeout);
			timeout = setTimeout(() => (latest = undefined), 7000);
		}
		notes = next;
	});
	onDestroy(() => clearTimeout(timeout));

	function trigger(id: string, tipId: string, hasTip: boolean) {
		return {
			style: 'anchor-name: --' + tipId,
			'aria-describedby': hasTip ? tipId : undefined,
			onmouseenter: () => (hovered = id),
			onmouseleave: () => (hovered = undefined),
			onfocus: (event: FocusEvent & { currentTarget: HTMLElement }) => {
				if (event.currentTarget.matches(':focus-visible')) focused = id;
			},
			onblur: () => (focused = undefined),
			onkeydown: (event: KeyboardEvent) => {
				if (event.key === 'Escape') hovered = focused = latest = undefined;
			}
		};
	}
</script>

{#each members as m, index (keyOf(m))}
	{@const key = keyOf(m)}
	{@const working = isWorking(m)}
	{@const note = working && m.activity?.note}
	{@const tipId = prefix + '-note-' + index}
	{@const reading = hovered === key || focused === key}
	{@const open = showing === key && (reading || !!note)}
	<div class={details ? ['min-w-0 rounded-control', working && 'bg-bg'] : 'flex h-10 w-11 min-w-9'}>
		{@render children(m, trigger(key, tipId, !!note || !!details))}
		{#if note || details}
			<span
				class="pointer-events-none fixed z-10"
				class:thought={!!note}
				class:open
				out:fade={{ duration: prefersReducedMotion.current ? 0 : 150 }}
			>
				{#if note}
					<svg
						class={[
							'fixed h-4 w-6 fill-surface drop-shadow-sm',
							details && 'translate-x-3 translate-y-4',
							details && index === 0 && foldable && 'ml-6',
							!open && 'opacity-0'
						]}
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
						class: !details ? 'mx-2 my-4' : foldable ? 'my-1 mr-2 ml-24' : 'my-1 mr-2 ml-16'
					}}
				>
					{#snippet tip()}
						{#if !details}<span class="sr-only">Working. </span>{/if}
						<span class="block max-w-60 space-y-1 leading-tight wrap-anywhere">
							{#if note}
								<span class="line-clamp-4 text-prose italic">{note}</span>
							{:else}
								<span class="block font-semibold">{m.name}</span>
								{@render details?.(m)}
							{/if}
						</span>
					{/snippet}
				</Tooltip>
			</span>
		{/if}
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
