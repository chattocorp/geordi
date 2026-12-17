<script lang="ts">
	import { resolve } from '$app/paths';
	import Spinner from '@geordi/ui/Spinner.svelte';
	import { agentName, duration } from '#lib/format.ts';
	import TeamThoughts from './TeamThoughts.svelte';
	import TeamAvatar from './TeamAvatar.svelte';
	import { activityQuery, isBusy, isWorking, sessionId, type Member } from './team-work.ts';

	let {
		agents,
		lead,
		current,
		inspect,
		live
	}: {
		agents: Member[];
		lead: string;
		current?: string;
		inspect: (event: MouseEvent, key: string) => void;
		/** A past author on a PR without a checkout may be busy elsewhere. */
		live: boolean;
	} = $props();

	const prefix = $props.id();
	const active = $derived(live ? agents.filter(isBusy) : []);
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
</script>

<div class="flex flex-wrap items-center gap-x-2 px-1 py-0.5" style:anchor-name="--{prefix}-agents">
	<div class="flex min-w-0 flex-wrap items-center">
		<TeamThoughts members={agents} within="{prefix}-agents" {live}>
			{#snippet children(m, trigger)}
				{@const key = sessionId(m)}
				{@const working = live && isWorking(m)}
				{@const selected = current === key}
				<a
					{...trigger}
					href={resolve(`/workspaces/[id]${activityQuery(m)}`, { id: m.worktreeId })}
					onclick={(event) => inspect(event, key)}
					aria-current={selected ? 'true' : undefined}
					aria-label={'View ' + m.name + ' activity'}
					class={[
						'item justify-center p-0.5',
						selected && 'item-active',
						!selected &&
							!(live && isBusy(m)) &&
							'opacity-60 hover:opacity-100 focus-visible:opacity-100'
					]}
				>
					<TeamAvatar name={m.name} compact desk {working} />
				</a>
			{/snippet}
			{#snippet details(m)}
				<span class="block text-muted">
					{[m.id === lead && 'Lead', agentName[m.agent], m.model].filter(Boolean).join(' · ')}
				</span>
				{#if m.description}<span class="line-clamp-3 text-muted">{m.description}</span>{/if}
				{#if live && m.branch}<span class="block truncate code-dense">{m.branch}</span>{/if}
				{#if live && m.asking}
					<span class="block">Waiting for an answer</span>
				{:else if live && isWorking(m) && m.activity?.tool}
					<span class="block">{m.activity.tool.label}</span>
				{/if}
				{#if live && m.backgroundCount}
					<span class="block">
						{m.backgroundCount} background {m.backgroundCount === 1 ? 'task' : 'tasks'}
					</span>
				{/if}
			{/snippet}
		</TeamThoughts>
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
