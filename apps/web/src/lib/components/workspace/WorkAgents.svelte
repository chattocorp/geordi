<script lang="ts">
	import { resolve } from '$app/paths';
	import { contextMenu } from '#lib/ui/menu.svelte.ts';
	import Spinner from '@geordi/ui/Spinner.svelte';
	import { agentName, duration } from '#lib/format.ts';
	import Tooltip from '#lib/ui/Tooltip.svelte';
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
	// The avatar whose tooltip shows: under the pointer, or else focused by keyboard.
	let hovered = $state<string>();
	let focused = $state<string>();
	const shown = $derived(hovered ?? focused);

	// A session may leave a card without firing mouseleave or blur.
	function forget(id: string) {
		if (hovered === id) hovered = undefined;
		if (focused === id) focused = undefined;
	}
</script>

<svelte:window
	onkeydown={(event) => {
		if (event.key === 'Escape') hovered = focused = undefined;
	}}
/>

<div class="flex flex-wrap items-center gap-x-2 px-1 py-0.5" style:anchor-name="--{prefix}-agents">
	<div class="flex min-w-0 flex-wrap items-center">
		{#each agents as m (sessionId(m))}
			{@const key = sessionId(m)}
			{@const busy = active.includes(m)}
			{@const working = busy && !m.asking}
			{@const selected = current === key}
			{@const tipId = prefix + '-tip-' + key}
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
					onmouseenter={() => (hovered = tipId)}
					onmouseleave={() => (hovered = undefined)}
					onfocus={(event) => {
						if (event.currentTarget.matches(':focus-visible')) focused = tipId;
					}}
					onblur={() => (focused = undefined)}
					href={resolve(`/workspaces/[id]${activityQuery(m)}`, { id: leadId })}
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
				<Tooltip
					control={{
						id: tipId,
						open: shown === tipId,
						within: prefix + '-agents',
						class: 'mx-2 my-1'
					}}
				>
					{#snippet tip()}
						<span class="block max-w-60 space-y-1 leading-tight wrap-anywhere">
							<span class="block font-semibold">{m.name}</span>
							<span class="block text-muted">
								{[agentName[m.agent], presetSetup(m)].filter(Boolean).join(' · ')}
							</span>
						</span>
					{/snippet}
				</Tooltip>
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
