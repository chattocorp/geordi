<script lang="ts">
	import type { ComponentProps } from 'svelte';
	import AgentAvatar from '@geordi/ui/AgentAvatar.svelte';
	import { agentName, duration } from '#lib/format.ts';
	import PaneTabs from '@geordi/ui/PaneTabs.svelte';
	import { resolve } from '$app/paths';
	import Spinner from '@geordi/ui/Spinner.svelte';
	import TeamThoughts from './TeamThoughts.svelte';
	import TeamAvatar from './TeamAvatar.svelte';
	import { activityQuery, isWorking, sessionId, type Member } from './team-work.ts';
	let {
		fold,
		id,
		members,
		current,
		inspect
	}: {
		fold?: ComponentProps<typeof PaneTabs>['fold'];
		id: string;
		members: Member[];
		current?: string;
		inspect: (event: MouseEvent, key: string) => void;
	} = $props();
	const prefix = $props.id();
	const ticking = $derived(!fold?.folded && members.some((m) => isWorking(m) && m.turnStartedAt));
	let now = $state(Date.now());
	$effect(() => {
		if (!ticking) return;
		now = Date.now();
		const timer = setInterval(() => (now = Date.now()), 1000);
		return () => clearInterval(timer);
	});
</script>

<section class="@container flex min-h-0 flex-1 flex-col">
	<PaneTabs {prefix} tabs={['team']} current="team" {fold}>
		{#snippet tab()}Team{/snippet}
	</PaneTabs>
	<div
		role="tabpanel"
		style:anchor-name="--{prefix}-panel"
		id="{prefix}-panel-0"
		aria-labelledby="{prefix}-tab-0"
		class={[
			'scroller grid grid-cols-2 content-start gap-1 px-2 pb-2 @xs:grid-cols-3 @md:grid-cols-4 @xl:grid-cols-5 @2xl:grid-cols-6 @3xl:grid-cols-7',
			fold?.folded && 'hidden'
		]}
	>
		<TeamThoughts {members} within="{prefix}-panel" foldable={!!fold}>
			{#snippet children(m, trigger)}
				{@const working = isWorking(m)}
				{@const tool = working ? m.activity?.tool : undefined}
				<a
					{...trigger}
					onclick={(event) => inspect(event, m.id)}
					href={resolve(`/workspaces/[id]${activityQuery(m)}`, { id: m.worktreeId })}
					class={[
						'relative item flex-col gap-0.5 px-1 pt-3 pb-2',
						current === m.id && 'item-active'
					]}
					aria-current={current === m.id ? 'true' : undefined}
					aria-label={'View ' + m.name + ' activity'}
				>
					<TeamAvatar name={m.name} desk {working} />
					{#if m.id === id}
						<span
							class="absolute top-2 left-2 icon-[lucide--crown] size-3.5 text-accent-ink"
							role="img"
							aria-label="Lead"
						></span>
					{:else if m.sessions && m.sessions.length > 1}
						<span class="absolute top-1.5 left-1.5 flex items-center gap-0.5 text-xs text-muted">
							<span class="icon-[lucide--git-branch] size-3.5"></span>
							{m.sessions.length}<span class="sr-only"> worktrees</span>
						</span>
					{/if}
					{#if working}
						<span class="absolute top-2 right-2 flex text-xs text-accent-ink">
							<Spinner label={m.name + ' is working'} />
						</span>
					{/if}
					<span class="max-w-full truncate leading-5 font-semibold text-ink">{m.name}</span>
					<span class="flex max-w-full items-center gap-1 text-xs leading-4">
						{#if m.archived}
							Archived
						{:else if m.asking}
							<span class="icon-[lucide--message-circle-question] size-4 shrink-0 text-accent-ink"
							></span>
							<span class="text-accent-ink">Question</span>
						{:else if tool}
							<span
								class={[
									'size-3.5 shrink-0',
									tool.failed ? 'icon-[lucide--circle-alert] text-danger' : tool.icon
								]}
							></span>
							<!-- The icon identifies a file operation. Keep its full path in the tooltip. -->
							<span class="truncate">
								{tool.label.replace(/^(?:Read|Edit|Delete|Move) .+\/(?=\S)/, '')}
							</span>
						{:else if m.status === 'idle' && m.backgroundCount}
							<span class="truncate">Background</span>
						{:else if working && m.worktreeId === sessionId(m) && !m.branch}
							<span class="truncate">Preparing…</span>
						{:else if working && m.turnStartedAt}
							<time class="tabular-nums" datetime={m.turnStartedAt}>
								{duration(now - Date.parse(m.turnStartedAt))}
							</time>
						{:else}
							<AgentAvatar agent={m.agent} bare="muted" />
							<span class="truncate">{m.model ?? agentName[m.agent]}</span>
						{/if}
					</span>
				</a>
			{/snippet}
			{#snippet details(m)}
				{@const live = isWorking(m) ? m.activity : undefined}
				{@const tool = live?.tool}
				<span class="line-clamp-3 text-muted">
					{[agentName[m.agent], m.model, m.description].filter(Boolean).join(' · ')}
				</span>
				{#if m.asking}
					<span class="block">Waiting for an answer</span>
				{:else if tool}
					<span class="block">
						{tool.label}{#if m.turnStartedAt}
							· {duration(now - Date.parse(m.turnStartedAt))}{/if}
					</span>
					{#if live && live.count > 1}<span class="block text-muted">
							{live.count} tool calls this turn
						</span>{/if}
				{/if}
				{#if m.backgroundCount}
					<span class="block">
						{m.backgroundCount} background {m.backgroundCount === 1 ? 'task' : 'tasks'}
					</span>
				{/if}
				{#if m.sessions}
					{@const active = m.sessions.filter(isWorking).length}
					<span class="flex items-center gap-1">
						<span class="icon-[lucide--git-branch] size-3.5 shrink-0"></span>
						{m.sessions.length} worktrees{#if active > 1}
							· {active} active{/if}
					</span>
					<span class="line-clamp-3 text-muted">
						{m.sessions.map((s) => s.branch ?? s.worktreeId).join(', ')}
					</span>
				{/if}
			{/snippet}
		</TeamThoughts>
	</div>
</section>
