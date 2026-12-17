<script lang="ts">
	import { tick, type Snippet } from 'svelte';
	import WorkAgents from './WorkAgents.svelte';
	import TeamPullRibbon from './TeamPullRibbon.svelte';
	import type { watchPullActions as watchActions } from './review.svelte.ts';
	import {
		isBusy,
		repeatsTotals,
		pendingScopes,
		type TeamItem,
		type Work,
		type WorkGroup,
		type Tree,
		type Pull
	} from './team-work.ts';
	import type { DiffScope } from './DiffWindow.svelte';
	import Badge from '@geordi/ui/Badge.svelte';
	import DiffStat from '@geordi/ui/DiffStat.svelte';
	import RowLabel from '@geordi/ui/RowLabel.svelte';
	import StatusIcon from '@geordi/ui/StatusIcon.svelte';

	export type LoadStats = (args: { id: string; number: string; revision: string }) => {
		current?: Pull['stats'] | null;
	};
	let {
		lead,
		current,
		inspect,
		repoId,
		loadStats,
		watchPullActions,
		visible,
		openWork,
		expanded,
		details,
		work
	}: {
		lead: string;
		current?: string;
		inspect: (event: MouseEvent, key: string) => void;
		repoId: string;
		loadStats: LoadStats;
		watchPullActions?: typeof watchActions;
		visible: boolean;
		openWork: (item?: TeamItem, scope?: DiffScope) => void;
		expanded?: string;
		details: Snippet;
		work: Work;
	} = $props();
	const { active, history, unmanaged, ongoing, finished } = $derived(work);
	const hasActive = $derived(!!(active.length || unmanaged.length || ongoing.length));
	const historyCount = $derived(history.length + finished.length);
	let folded = $state<boolean>();
	const collapsed = $derived(folded ?? (hasActive || history.length > 0));
	const inHistory = $derived(
		history.some(({ item }) => 'number' in item && item.number === expanded)
	);
	$effect(() => {
		if (inHistory) folded = false;
	});
	function toggleHistory() {
		if (inHistory) openWork();
		folded = !collapsed;
	}

	// Links from chat and the Changes toolbar can open a card outside the viewport.
	function reveal(node: HTMLElement) {
		void tick().then(() => node.parentElement?.scrollIntoView({ block: 'nearest' }));
	}

	function statsOf(p: Pull) {
		const stats = p.stats;
		if (
			stats?.files !== undefined &&
			stats.additions !== undefined &&
			stats.deletions !== undefined
		)
			return stats;
		const extra = loadStats({ id: repoId, number: p.number, revision: p.revision ?? '' }).current;
		if (!extra) return stats;
		return {
			files: stats?.files ?? extra.files,
			additions: stats?.additions ?? extra.additions,
			deletions: stats?.deletions ?? extra.deletions
		};
	}

	function status(p: Pull) {
		if (p.state === 'merged') return 'Merged';
		if (p.state === 'closed') return 'Closed';
		if (p.state === 'linked') return 'Linked';
		if (p.conflicts) return 'Merge conflicts';
		if (p.checks === 'failure') return 'Checks failed';
		if (p.review === 'changes_requested') return 'Changes requested';
		if (p.checks === 'pending') return 'Checks running';
		if (p.review === 'approved') return 'Approved';
		if (p.checks === 'success') return 'Checks passed';
		if (p.review === 'pending') return 'Awaiting review';
		return p.draft ? 'Draft' : 'Open';
	}
</script>

{#snippet counts(files?: number, added?: number, removed?: number)}
	{#if files !== undefined || added || removed}
		<span class="ml-auto flex items-center gap-2">
			{#if files !== undefined}
				<span class="shrink-0">{files} {files === 1 ? 'file' : 'files'}</span>
			{/if}
			{#if added || removed}<DiffStat added={added ?? 0} removed={removed ?? 0} />{/if}
		</span>
	{/if}
{/snippet}

{#snippet pullNumber(p: Pull)}
	<span class="inline-flex shrink-0 items-center gap-0.5">
		<StatusIcon
			label={p.draft ? 'Draft pull request' : 'Pull request'}
			tone={p.state === 'merged'
				? 'merged'
				: p.state === 'closed'
					? 'danger'
					: p.state === 'linked' || p.draft
						? 'neutral'
						: 'ok'}
		>
			<span
				class={[
					'size-4',
					p.state === 'merged'
						? 'icon-[lucide--git-merge]'
						: p.state === 'closed'
							? 'icon-[lucide--git-pull-request-closed]'
							: p.state === 'linked'
								? 'icon-[lucide--link]'
								: p.draft
									? 'icon-[lucide--git-pull-request-draft]'
									: 'icon-[lucide--git-pull-request]'
				]}
			></span>
		</StatusIcon>
		#{p.number}
	</span>
{/snippet}

{#snippet checks(p: Pull)}
	{@const alert = p.conflicts || p.checks === 'failure' || p.review === 'changes_requested'}
	{@const label = status(p)}
	{#if p.draft && label !== 'Draft'}<span>Draft</span>{/if}
	<span class={['inline-flex items-center gap-1', alert && 'text-danger']}>
		{#if alert}<span class="icon-[lucide--circle-alert] size-3.5"></span>
		{:else if p.checks === 'pending'}<span class="icon-[lucide--clock] size-3.5 text-accent-ink"
			></span>
		{:else if p.review === 'approved' || p.checks === 'success'}<span
				class="icon-[lucide--check] size-4 text-ok"
			></span>{/if}
		{label}
	</span>
{/snippet}

{#snippet branchName(name: string)}
	<span class="inline-flex min-w-0 flex-1 items-center gap-0.5" title={name}>
		<StatusIcon tone="neutral" label="Branch">
			<span class="icon-[lucide--git-branch] size-4"></span>
		</StatusIcon>
		<span class="truncate code-dense">{name}</span>
	</span>
{/snippet}

{#snippet branch(tree: Tree, stats?: Pull['stats'])}
	<span class="-ml-1 flex min-w-0 flex-1 items-center gap-x-2 text-xs">
		{@render branchName(tree.branch)}

		{#if !repeatsTotals(tree, stats)}{@render counts(tree.files, tree.added, tree.removed)}{/if}
	</span>
{/snippet}

{#snippet pending(tree: Tree, multiple: boolean)}
	{#each pendingScopes as scope (scope)}
		{@const edits = scope === 'uncommitted'}
		{@const count = tree[scope]}
		{@const stats = edits ? tree.uncommittedStats : tree.unpushedStats}
		{#if count}
			<button
				type="button"
				class="item w-full flex-wrap gap-y-0.5 py-1 pr-2 pl-5 text-left text-xs"
				title={tree.branch}
				onclick={() => openWork(tree, scope)}
			>
				<span
					class={[
						'size-4 shrink-0',
						edits ? 'icon-[lucide--file-pen-line]' : 'icon-[lucide--git-commit-horizontal]'
					]}
				></span>
				<span>
					<span class:sr-only={!multiple}>{tree.name} ·</span>
					{count}
					{scope}
					{edits ? 'file' : 'commit'}{count === 1 ? '' : 's'}
				</span>
				{@render counts(
					edits ? undefined : tree.unpushedStats?.files,
					stats?.added,
					stats?.removed
				)}
			</button>
		{/if}
	{/each}
{/snippet}

{#snippet checkout(tree: Work['unmanaged'][number])}
	<div class="flex min-w-0 items-center gap-2 px-2 py-1 text-xs text-muted">
		<StatusIcon tone="neutral" label="Unmanaged worktree">
			<span class="icon-[lucide--folder-git-2] size-4"></span>
		</StatusIcon>
		<div class="min-w-0 flex-1">
			<div class="flex items-center gap-2">
				<span class="truncate code-dense text-ink" title={tree.branch ?? undefined}>
					{tree.branch ?? 'Detached HEAD'}
				</span>
				<span class="ml-auto shrink-0">
					<Badge title="Worktree created outside Geordi">Unmanaged</Badge>
				</span>
			</div>
			<div class="truncate code-dense" title={tree.path}>{tree.path}</div>
		</div>
	</div>
{/snippet}

{#snippet activityCard(entry: Work['ongoing'][number])}
	<div
		role="group"
		aria-label={entry.title}
		data-live={entry.busy || undefined}
		class="edge-live rounded-card bg-bg p-1"
	>
		<div class="space-y-1 px-2 py-1">
			<div class="line-clamp-2 font-semibold wrap-anywhere text-ink" title={entry.title}>
				{entry.title}
			</div>
			{#if entry.branch}
				<div class="-ml-1 flex min-w-0 items-center text-xs text-muted">
					{@render branchName(entry.branch)}
				</div>
			{/if}
		</div>
		<WorkAgents {lead} {current} {inspect} agents={entry.agents} live />
	</div>
{/snippet}

{#snippet card(entry: WorkGroup, inWork: boolean, ribbon?: Snippet)}
	{@const { item, trees, agents } = entry}
	{@const stats = 'number' in item ? statsOf(item) : undefined}
	{@const open = 'number' in item && expanded === item.number}
	{@const live = inWork && (trees.length > 0 || ('number' in item && !!item.worktreeId))}
	<div
		role="group"
		aria-label={item.title}
		data-live={(live && agents.some(isBusy)) || undefined}
		class="edge-live scroll-my-2 rounded-card bg-bg p-1"
	>
		<button
			type="button"
			aria-expanded={'number' in item ? open : undefined}
			class="item w-full flex-col items-stretch gap-1 px-2 py-1 text-left"
			title={item.title}
			onclick={() => openWork(open ? undefined : item)}
		>
			<span class="flex items-center gap-2">
				<span
					class={[
						'min-w-0 flex-1 self-center font-semibold wrap-anywhere text-ink',
						!open && 'line-clamp-2'
					]}
				>
					{item.title}
				</span>
				{#if 'number' in item}
					<span
						class={[
							'size-4 shrink-0',
							open ? 'icon-[lucide--chevron-up]' : 'icon-[lucide--chevron-down]'
						]}
					></span>
				{/if}
			</span>
			{#if 'number' in item}
				<span class="-ml-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
					{@render pullNumber(item)}
					{#if !ribbon && (!open || item.conflicts)}
						{@render checks(item)}
					{:else if !open && item.draft}
						<span>Draft</span>
					{/if}
					{#if stats}{@render counts(stats.files, stats.additions, stats.deletions)}{/if}
				</span>
			{:else}
				{@render branch(item)}
			{/if}
		</button>
		<div class="grouped-rows">
			{#each trees as tree (tree.id)}
				{#if tree.pull}
					<button
						type="button"
						class="item w-full px-2 py-1 text-left text-xs"
						title={tree.branch}
						onclick={() => openWork(tree)}
					>
						{@render branch(tree, stats)}
					</button>
				{/if}
				{#if tree.pull || tree.unpushed}{@render pending(tree, trees.length > 1)}{/if}
			{/each}
			{#each entry.linked ?? [] as tree (tree)}
				{@render checkout(tree)}
			{/each}
		</div>
		{#if agents.length}
			<WorkAgents {lead} {current} {inspect} {agents} {live} />
		{/if}
		{#if ribbon}
			<div class="p-1">{@render ribbon()}</div>
		{/if}
		{#if open}
			<div {@attach reveal}>
				{@render details()}
			</div>
		{/if}
	</div>
{/snippet}

{#if hasActive || historyCount}
	<div class="scroller">
		{#if hasActive}
			<div class="space-y-2">
				{#each ongoing as entry (entry.key)}{@render activityCard(entry)}{/each}
				{#each active as entry (entry.key)}
					{@const { item, trees } = entry}
					<!-- A past author can receive feedback. Only a unique current checkout can act. -->
					{#if watchPullActions && 'number' in item && item.state === 'open' && trees.length === 1}
						<TeamPullRibbon pull={item} tree={trees[0]} watch={watchPullActions} {visible}>
							{#snippet children(ribbon)}{@render card(entry, true, ribbon)}{/snippet}
						</TeamPullRibbon>
					{:else}
						{@render card(entry, true)}
					{/if}
				{/each}
				{#each unmanaged as tree (tree)}
					<div class="rounded-card bg-bg p-1">{@render checkout(tree)}</div>
				{/each}
			</div>
		{/if}
		{#if historyCount}
			<div class="mt-2 item flex py-1">
				<RowLabel
					title="History"
					fold={{ folded: collapsed, count: historyCount, toggle: toggleHistory }}
				/>
			</div>
			{#if !collapsed}
				<div class="space-y-2">
					{#each finished as entry (entry.key)}{@render activityCard(entry)}{/each}
					{#each history as p (p.key)}{@render card(p, false)}{/each}
				</div>
			{/if}
		{/if}
	</div>
{:else}
	<div class="empty">No work yet</div>
{/if}
