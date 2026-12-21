<script lang="ts">
	import { resolve } from '$app/paths';
	import { contextMenu } from '#lib/ui/menu.svelte.ts';
	import Spinner from '@geordi/ui/Spinner.svelte';
	import { agentName, duration } from '#lib/format.ts';
	import Tooltip from '#lib/ui/Tooltip.svelte';
	import { getThoughts } from './team-thoughts.svelte.ts';
	import { presetSetup } from './HarnessPicker.svelte';
	import TeamAvatar from './TeamAvatar.svelte';
	import { activityQuery, sessionId, type Member } from './team-work.ts';

	let {
		leadId,
		removeMember,
		agents,
		active,
		current,
		inspect
	}: {
		leadId: string;
		removeMember?: (member: string) => void;
		agents: Member[];
		active: Member[];
		current?: string;
		inspect: (event: MouseEvent, key: string) => void;
	} = $props();

	const prefix = $props.id();
	const waiting = $derived(active.find((s) => s.asking));
	const single = $derived(active.length === 1 ? active[0] : undefined);
	const tool = $derived(single?.activity?.tool);
	let now = $state(Date.now());
	$effect(() => {
		if (!single?.turnStartedAt || waiting || tool) return;
		now = Date.now();
		const timer = setInterval(() => (now = Date.now()), 1000);
		return () => clearInterval(timer);
	});
	const thoughts = getThoughts();
	const reading = $derived(thoughts.hovered ?? thoughts.focused);

	// A session may leave a card without firing mouseleave or blur.
	function forget(id: string) {
		if (thoughts.hovered === id) thoughts.hovered = undefined;
		if (thoughts.focused === id) thoughts.focused = undefined;
	}
</script>

<div class="flex flex-wrap items-center gap-x-2 px-1 py-0.5" style:anchor-name="--{prefix}-agents">
	<div class="flex min-w-0 flex-wrap items-center">
		{#each agents as m (sessionId(m))}
			{@const key = sessionId(m)}
			{@const busy = active.includes(m)}
			{@const working = busy && !m.asking}
			{@const selected = current === key}
			{@const note = busy && thoughts.note(m)}
			{@const tipId = prefix + '-note-' + key}
			{@const open = reading ? reading === tipId : !!note && thoughts.latest === key}
			<div class="shrink-0" {@attach () => () => forget(tipId)}>
				<a
					{@attach contextMenu(() =>
						removeMember && m.id !== leadId && !m.archived && !m.repoId
							? [
									{
										label: 'Remove from team',
										icon: 'icon-[lucide--user-minus]',
										onselect: () => removeMember?.(m.id)
									}
								]
							: []
					)}
					style:anchor-name="--{tipId}"
					aria-describedby={tipId}
					onmouseenter={() => {
						thoughts.hovered = tipId;
						thoughts.latest = undefined;
					}}
					onmouseleave={() => (thoughts.hovered = undefined)}
					onfocus={(event) => {
						if (event.currentTarget.matches(':focus-visible')) {
							thoughts.focused = tipId;
							thoughts.latest = undefined;
						}
					}}
					onblur={() => (thoughts.focused = undefined)}
					href={resolve(`/workspaces/[id]${activityQuery(m)}`, { id: m.worktreeId })}
					onclick={(event) => inspect(event, key)}
					aria-current={selected ? 'true' : undefined}
					aria-label={'View ' + m.name + ' activity'}
					class={[
						'item justify-center p-0.5',
						selected && 'item-active',
						!selected && !busy && 'opacity-60 hover:opacity-100 focus-visible:opacity-100'
					]}
				>
					<TeamAvatar name={m.name} compact desk {working} />
				</a>
				<span class="pointer-events-none fixed z-10" class:thought={!!note} class:open>
					{#if note}
						<svg
							class={['fixed h-4 w-6 fill-faint drop-shadow-sm', !open && 'opacity-0']}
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
							within: prefix + '-agents',
							class: note ? 'mx-2 my-4' : 'mx-2 my-1'
						}}
					>
						{#snippet tip()}
							<span class="block max-w-60 space-y-1 leading-tight wrap-anywhere">
								{#if note}
									<span class="line-clamp-4 text-prose italic">{note}</span>
								{:else}
									<span class="block font-semibold">{m.name}</span>
									<span class="block text-muted">
										{[agentName[m.agent], presetSetup(m)].filter(Boolean).join(' · ')}
									</span>
								{/if}
							</span>
						{/snippet}
					</Tooltip>
				</span>
			</div>
		{/each}
	</div>
	{#if active.length}
		<div class="flex min-w-16 flex-1 items-center justify-end gap-1 pr-1 text-xs text-muted">
			{#if waiting}
				<span class="icon-[lucide--message-circle-question] size-4 shrink-0 text-accent-ink"></span>
				<span class="truncate text-accent-ink">{waiting.name} · Question</span>
			{:else}
				{#if !single}
					<span>{active.length} working</span>
				{:else if tool}
					<span
						class={[
							'size-3.5 shrink-0',
							tool.failed ? 'icon-[lucide--circle-alert] text-danger' : tool.icon
						]}
					></span>
					<span class="truncate" title={tool.label}>
						{tool.label.replace(/^(?:Read|Edit|Delete|Move) .+\/(?=\S)/, '')}
					</span>
				{:else if single.status === 'idle' && single.backgroundCount}
					<span class="truncate">Background</span>
				{:else if single.turnStartedAt}
					<time class="tabular-nums" datetime={single.turnStartedAt}>
						{duration(now - Date.parse(single.turnStartedAt))}
					</time>
				{:else}
					<span class="truncate">{single.name}</span>
				{/if}
				<span class="flex text-accent-ink">
					<Spinner label={single ? single.name + ' is working' : 'Working'} />
				</span>
			{/if}
		</div>
	{/if}
</div>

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
