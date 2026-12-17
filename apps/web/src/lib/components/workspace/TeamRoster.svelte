<script lang="ts">
	import { onDestroy, type ComponentProps } from 'svelte';
	import AgentAvatar from '@geordi/ui/AgentAvatar.svelte';
	import { agentName, duration } from '#lib/format.ts';
	import PaneTabs from '@geordi/ui/PaneTabs.svelte';
	import { resolve } from '$app/paths';
	import Spinner from '@geordi/ui/Spinner.svelte';
	import type { WorkspaceLive } from '#lib/server/views.ts';
	import Tooltip from '#lib/ui/Tooltip.svelte';
	import TeamAvatar from './TeamAvatar.svelte';
	import { activityQuery, isWorking, sessionId } from './team-work.ts';
	type Member = NonNullable<WorkspaceLive['chat']>['members'][number];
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

	// Tool calls refresh the roster much more often than an agent posts a note.
	// Only a new note should bring the bubble back.
	let notes: Record<string, string> = {};
	let timeout: ReturnType<typeof setTimeout>;
	let latest = $state<string>();
	let hovered = $state<string>();
	let focused = $state<string>();
	const showing = $derived(hovered ?? focused ?? latest);
	$effect(() => {
		const next: Record<string, string> = {};
		for (const m of members) {
			const note = isWorking(m) && m.activity?.note;
			if (!note) continue;
			next[m.id] = note;
			if (notes[m.id] === note) continue;
			latest = m.id;
			clearTimeout(timeout);
			timeout = setTimeout(() => (latest = undefined), 7000);
		}
		notes = next;
	});
	onDestroy(() => clearTimeout(timeout));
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
		{#each members as m, index (m.id)}
			{@const working = isWorking(m)}
			{@const live = working ? m.activity : undefined}
			{@const tool = live?.tool}
			{@const tipId = prefix + '-note-' + index}
			{@const provider = agentName[m.agent]}
			{@const reading = hovered === m.id || focused === m.id}
			{@const open = showing === m.id && (reading || !!live?.note)}
			<div class={['min-w-0 rounded-control', working && 'bg-bg']}>
				<a
					style:anchor-name={'--' + tipId}
					aria-describedby={tipId}
					onmouseenter={() => (hovered = m.id)}
					onmouseleave={() => (hovered = undefined)}
					onfocus={(event) => {
						if (event.currentTarget.matches(':focus-visible')) focused = m.id;
					}}
					onblur={() => (focused = undefined)}
					onkeydown={(event) => {
						if (event.key === 'Escape') hovered = focused = latest = undefined;
					}}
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
							<span class="truncate">{m.model ?? provider}</span>
						{/if}
					</span>
					{#if live?.note}
						<svg
							class={[
								'absolute top-0 left-1/2 h-4 w-6 fill-surface drop-shadow-sm motion-safe:transition-opacity',
								index === 0 && fold && 'ml-3',
								!open && 'opacity-0'
							]}
							viewBox="0 0 24 16"
							aria-hidden="true"
						>
							<circle cx="18" cy="4.5" r="4.5" />
							<circle cx="7" cy="13" r="2.75" />
						</svg>
					{/if}
				</a>
				<Tooltip
					control={{
						id: tipId,
						open,
						within: prefix + '-panel',
						class: fold ? 'my-1 mr-2 ml-24' : 'my-1 mr-2 ml-16'
					}}
				>
					{#snippet tip()}
						<span class="block max-w-60 space-y-1 leading-tight wrap-anywhere">
							{#if live?.note}
								<span class={['text-prose italic', reading ? 'block' : 'line-clamp-4']}>
									{live.note}
								</span>
							{/if}
							{#if reading || !live?.note}
								<span class="block font-semibold">{m.name}</span>
								<span class="line-clamp-3 text-muted">
									{[provider, m.model, m.description].filter(Boolean).join(' · ')}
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
							{/if}
						</span>
					{/snippet}
				</Tooltip>
			</div>
		{/each}
	</div>
</section>
