<script lang="ts">
	import { fade } from 'svelte/transition';
	import { prefersReducedMotion } from 'svelte/motion';
	import { tick, type Snippet } from 'svelte';
	import Button from '@geordi/ui/Button.svelte';
	import Spinner from '@geordi/ui/Spinner.svelte';
	import RunTools from '@geordi/ui/RunTools.svelte';
	import BranchPicker from './BranchPicker.svelte';
	import TaskHint from './TaskHint.svelte';
	import TaskList from './TaskList.svelte';
	import type TeamRun from './TeamRun.svelte';
	import WorkSection from './WorkSection.svelte';
	import TeamPullSections from './TeamPullSections.svelte';
	import TeamWorkChanges from './TeamWorkChanges.svelte';
	import TeamReleaseNotes from './TeamReleaseNotes.svelte';
	import type { TeamComparisons } from './team-comparisons.svelte.ts';
	import RepoIcon from '../RepoIcon.svelte';
	import WorkAgents from './WorkAgents.svelte';
	import TeamPullRibbon from './TeamPullRibbon.svelte';
	import type { watchPullActions as watchActions } from './review.svelte.ts';
	import {
		keyOf,
		repeatsTotals,
		type ExtraTree,
		type StackBase,
		type TeamItem,
		type Tree,
		type Work,
		type WorkGroup,
		type Pull
	} from './team-work.ts';
	import type { DiffScope } from './DiffWindow.svelte';
	import Badge from '@geordi/ui/Badge.svelte';
	import DiffStat from '@geordi/ui/DiffStat.svelte';
	import StatusIcon from '@geordi/ui/StatusIcon.svelte';
	import TeamRestoreRibbon from './TeamRestoreRibbon.svelte';
	import TeamArchiveRibbon from './TeamArchiveRibbon.svelte';
	import { CLOSED, MERGED } from '@geordi/ui/actions';

	let {
		leadId,
		askForTasks,
		removeMember,
		runs,
		openShell,
		current,
		inspect,
		repoId,
		repoNames,
		comparisons,
		openDiff,
		repositoryLink,
		activePath,
		watchPullActions,
		continuePull,
		archivePull,
		archiveTree,
		restoreTree,
		visible,
		selected,
		scope: selectedScope,
		work
	}: {
		leadId: string;
		askForTasks: (tree: string, text: string) => Promise<void>;
		removeMember?: (member: string) => void;
		runs: Record<string, TeamRun | undefined>;
		openShell: (id: string) => void;
		current?: string;
		inspect: (event: MouseEvent, key: string) => void;
		repoId: string;
		repoNames: ReadonlyMap<string, string>;
		comparisons: TeamComparisons;
		openDiff: (item: TeamItem, path?: string, scope?: DiffScope) => void;
		repositoryLink: Snippet<[Pull]>;
		activePath?: string;
		watchPullActions?: typeof watchActions;
		continuePull?: (args: {
			worktreeId: string;
			branch: string;
			pullNumber: string;
			repoId?: string;
		}) => Promise<unknown>;
		/** Puts a finished pull request's card away; after a merge, with a worktree of its own. */
		archivePull?: (pull: Pull) => Promise<unknown>;
		/** Archives a teammate's worktree with its sessions, if nothing is lost by it. */
		archiveTree?: (id: string) => Promise<unknown>;
		restoreTree?: (id: string) => Promise<unknown>;
		visible: boolean;
		selected?: TeamItem;
		scope?: DiffScope;
		work: Work;
	} = $props();
	let ribbons = $state<Record<string, TeamPullRibbon | TeamArchiveRibbon | undefined>>({});
	let recoveries = $state<Record<string, TeamRestoreRibbon | undefined>>({});
	let nodes = $state<Record<string, HTMLElement | undefined>>({});
	// Outline renders the same actions, including pending commands and errors.
	// Match the comparison key: a card can keep its checkout ID after a PR opens.
	export function ribbonFor(key: string) {
		const entry = cards.find((card) => card.key === key);
		if (!entry || 'checkout' in entry) return;
		return (recoveries[entry.card] ?? ribbons[entry.card])?.content();
	}
	export function steps(card: string) {
		return (recoveries[card] ?? ribbons[card])?.steps() ?? [];
	}
	export function revealCard(card: string) {
		void tick().then(() => nodes[card]?.scrollIntoView({ block: 'nearest' }));
	}
	const cards = $derived(work.cards);
	const order = $derived(JSON.stringify(cards.map((card) => card.card)));

	// Moving a keyed card keeps its components, but the browser can
	// reset the scroll position of a nested list when it moves in the DOM.
	const positions = new WeakMap<Element, number>();
	function remember(event: Event) {
		if (event.target instanceof Element) positions.set(event.target, event.target.scrollTop);
	}
	function restore(pane: HTMLElement) {
		void order;
		for (const list of pane.querySelectorAll('.scroller')) {
			const top = positions.get(list);
			if (top && !list.scrollTop) list.scrollTop = top;
		}
	}

	// A teammate's worktree with nothing to review and nobody at work. The lead's
	// stays: archiving it would end the team.
	function idle(entry: WorkGroup): entry is WorkGroup & { item: Tree } {
		const { item } = entry;
		return 'id' in item && item.id !== leadId && !entry.trees.length && !entry.active.length;
	}

	function chosen(item: TeamItem) {
		return selected && keyOf(selected) === keyOf(item) && !selectedScope;
	}

	const pullSections = $state<Record<string, TeamPullSections>>({});
	export function revealPull(pull: Pull, checks = false) {
		pullSections[keyOf(pull)]?.reveal(checks);
	}

	// Selecting a comparison can move the review to a different card.
	function reveal(node: HTMLElement) {
		void tick().then(() => node.scrollIntoView({ block: 'nearest' }));
	}
</script>

{#snippet counts(files?: number, added?: number, removed?: number)}
	{#if files !== undefined || added || removed}
		<span class="ml-auto flex min-w-0 items-center gap-2">
			{#if files !== undefined}
				<span class="truncate">{files} {files === 1 ? 'file' : 'files'}</span>
			{/if}
			{#if added || removed}<DiffStat added={added ?? 0} removed={removed ?? 0} />{/if}
		</span>
	{/if}
{/snippet}

{#snippet branchName(name: string)}
	<span class="inline-flex min-w-0 flex-1 items-center gap-0.5" title={name}>
		<StatusIcon tone="neutral" label="Branch">
			<span class="icon-[lucide--git-branch] size-4"></span>
		</StatusIcon>
		<span class="truncate code-dense">{name}</span>
	</span>
{/snippet}

{#snippet tools(id: string)}
	{@const checkout = runs[id]}
	{#if checkout?.live.current?.available}
		<span class="ml-auto tools">
			<Button
				variant="ghost"
				size="sm"
				label="Open terminal"
				icon="icon-[lucide--square-terminal]"
				onclick={() => openShell(id)}
			/>
		</span>
	{/if}
{/snippet}

{#snippet tasks(id: string, multiple: boolean, height: { current: number | undefined })}
	{@const checkout = runs[id]}
	{#if checkout?.live.current?.available}
		{@const runner = checkout.runner}
		{@const setup = runner.setupState}
		{#if setup}
			<!-- its sign and words line up with those of the sections below -->
			<div class="flex flex-wrap items-center gap-1 py-1 pr-2 pl-1 text-xs text-muted">
				<span class="grid size-6 shrink-0 place-items-center">
					{#if setup === 'running'}<Spinner label="Running" />
					{:else if setup === 'failed'}<StatusIcon tone="danger" label="Failed">
							<span class="icon-[lucide--circle-alert] size-4"></span>
						</StatusIcon>
					{:else}<span class="icon-[lucide--package-check] size-4"></span>{/if}
				</span>
				{setup === 'running' ? 'Setting up' : setup === 'failed' ? 'Setup failed' : 'Setup not run'}
				{#if multiple}<span class="min-w-0 truncate code-dense">
						{checkout.live.current.branch ?? id.slice(0, 8)}
					</span>{/if}
				<span class="ml-auto tools">
					{#if setup === 'running' || setup === 'failed'}<Button
							size="sm"
							variant="ghost"
							onclick={() => runner.show('setup')}
						>
							Output
						</Button>{/if}
					{#if setup !== 'running'}<Button size="sm" onclick={runner.setUp}>
							{setup === 'review' ? 'Review' : setup === 'failed' ? 'Retry' : 'Set up'}
						</Button>{/if}
				</span>
			</div>
		{/if}
		{#if runner.config}
			{@const empty = !runner.tasks.length && !runner.config.problem}
			<WorkSection
				title="Tasks"
				resizable={!empty}
				bind:open={checkout.section.current}
				bind:height={height.current}
			>
				{#snippet icon()}<span class="icon-[lucide--list-checks] size-4"></span>{/snippet}
				{#snippet summary()}
					{#if multiple}<span class="truncate code-dense">
							{checkout.live.current?.branch ?? id.slice(0, 8)}
						</span>{/if}
					{#if runner.config?.problem}
						<span class="ml-auto truncate text-danger">Invalid configuration</span>
					{:else if !empty}
						<!-- the summary's buttons act on the tasks, without folding the section -->
						<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
						<span class="ml-auto tools" onclick={(event) => event.preventDefault()}>
							<RunTools
								tasks={runner.tasks}
								stateOf={runner.jobState}
								runDefault={runner.runDefault}
								stop={runner.stop}
							/>
						</span>
					{/if}
				{/snippet}
				{#if empty}
					<div class="mx-auto overflow-y-auto pt-2 text-muted">
						<TaskHint ask={(text) => askForTasks(id, text)} />
					</div>
				{:else}<TaskList {runner} />{/if}
			</WorkSection>
		{/if}
	{/if}
{/snippet}

{#snippet cardHeading(otherRepo: string | undefined, title: Snippet)}
	{@const id = otherRepo ?? repoId}
	{@const name = repoNames.get(id) ?? id}
	<span class="flex min-w-0 items-start gap-1.5">
		<span class="flex h-lh shrink-0 items-center" class:text-xs={!!otherRepo} title={name}>
			<RepoIcon {id} {name} small />
		</span>
		<span class="min-w-0 flex-1">
			{#if otherRepo}<span class="block truncate text-xs text-muted" title={name}>{name}</span>{/if}
			{@render title()}
		</span>
	</span>
{/snippet}

{#snippet checkout(tree: ExtraTree)}
	<div class="min-w-0 px-2 py-1 text-xs text-muted">
		{#snippet title()}
			<span class="flex items-center gap-2">
				<span class="truncate code-dense text-ink" title={tree.branch ?? undefined}>
					{tree.branch ?? 'Detached HEAD'}
				</span>
				<span class="ml-auto shrink-0">
					<Badge title="Worktree created outside Geordi">Unmanaged</Badge>
				</span>
			</span>
			<span class="block truncate code-dense" title={tree.path}>{tree.path}</span>
		{/snippet}
		{#if tree.pull}
			<div class="flex items-center gap-2">
				<StatusIcon tone="neutral" label="Unmanaged worktree">
					<span class="icon-[lucide--folder-git-2] size-4"></span>
				</StatusIcon>
				<div class="min-w-0 flex-1">{@render title()}</div>
			</div>
		{:else}
			{@render cardHeading(tree.repoId, title)}
		{/if}
	</div>
{/snippet}

{#snippet baseLink(base: StackBase)}
	<button
		class="shrink-0 rounded-control font-semibold hover:text-ink hover:underline"
		title={base.branch}
		aria-label={'Go to pull request #' + base.number}
		onclick={() => {
			const node = nodes[base.card];
			node?.focus({ preventScroll: true });
			node?.scrollIntoView({ block: 'start' });
		}}
	>
		#{base.number}
	</button>
{/snippet}

{#snippet card(entry: WorkGroup, ribbon?: Snippet)}
	{@const { item, trees, agents, active } = entry}
	{@const base = work.stacks.get(entry.card)?.base}
	{@const missing = entry.worktreeIds.find((id) => runs[id]?.live.current?.missing)}
	{@const prefs = comparisons.preferences(() => entry.card)}
	{@const stats = 'number' in item ? item.stats : undefined}
	<div
		role="group"
		aria-label={item.title}
		bind:this={nodes[entry.card]}
		tabindex="-1"
		data-checkout={entry.worktreeIds.length === 1 ? entry.worktreeIds[0] : ''}
		aria-current={chosen(item) || undefined}
		data-live={active.length > 0 || undefined}
		class="edge-live scroll-my-2 rounded-card bg-bg p-1 focus-visible:-outline-offset-2 focus-visible:outline-muted"
	>
		<div
			role="presentation"
			class="flex items-start gap-1 py-1 pr-1 pl-2"
			{@attach chosen(item) ? reveal : undefined}
		>
			<h3 class="min-w-0 flex-1 space-y-1 text-sm text-muted" title={item.title}>
				{#snippet title()}
					<span class="line-clamp-2 font-semibold wrap-anywhere text-ink">{item.title}</span>
				{/snippet}
				{@render cardHeading(item.repoId, title)}
			</h3>
			{#if 'number' in item}{@render repositoryLink(item)}{/if}
		</div>
		<div class="grouped-rows">
			{#each entry.worktreeIds as id (id)}
				{@const tree = trees.find((t) => t.id === id)}
				{@const local = runs[id]?.live.current}
				{@const run = runs[id]}
				{@const branch =
					tree?.branch ||
					('id' in item ? item.branch : agents.find((a) => a.worktreeId === id)?.branch) ||
					local?.branch}
				{#if branch || local?.available}
					<div
						role="presentation"
						class="flex min-w-0 items-center gap-2 py-1 pr-1 pl-1 text-xs text-muted"
						{@attach tree?.pull && chosen(tree) ? reveal : undefined}
						data-checkout={id}
					>
						{@render branchName(branch || 'Detached HEAD')}
						{#if base && (!local?.available || !local.pullTarget || local.pullTarget === base.branch)}
							<span class="icon-[lucide--arrow-left] size-3.5 shrink-0" aria-hidden="true"></span>
							{@render baseLink(base)}
						{:else if run && local?.available && (local.pullTarget || local.target)}
							{@const target = local.pullTarget || local.target}
							<span class="icon-[lucide--arrow-left] size-3.5 shrink-0" aria-hidden="true"></span>
							{#if local.pullTarget || tree?.pull}
								<span
									class="min-w-0 truncate code-dense"
									title={'Compared with ' + target + ' · Set by the pull request'}
								>
									{target}
								</span>
							{:else}
								<BranchPicker
									listBranches={run.listBranches}
									repoId={local.repoId}
									{target}
									main={local.base === target ? undefined : target}
									without={local.branch ?? undefined}
									label="Compared with"
									icon=""
									title={'Compared with ' + target}
									bind:value={
										() => (local.base === target ? local.base : ''),
										(value) => void run.changeBase(value)
									}
								/>
							{/if}
						{/if}
						{#if tree?.pull && !repeatsTotals(tree, stats)}
							{@render counts(tree.files, tree.added, tree.removed)}
						{/if}
						{@render tools(id)}
					</div>
				{/if}
			{/each}
			{#if base && !entry.worktreeIds.length}
				<div class="flex items-center gap-2 px-2 py-1 text-xs text-muted">
					<span class="icon-[lucide--arrow-left] size-3.5" aria-hidden="true"></span>
					{@render baseLink(base)}
				</div>
			{/if}
			{#each entry.linked ?? [] as tree (tree)}
				{@render checkout(tree)}
			{/each}
		</div>
		{#if 'number' in item}
			<TeamPullSections
				bind:this={pullSections[entry.key]}
				{item}
				{comparisons}
				ribbon={!!ribbon || !!missing}
			/>
		{/if}
		{#if 'number' in item ? stats?.files !== 0 : item.files > 0}
			{@const checkoutId = 'number' in item ? item.worktreeId : item.id}
			<TeamWorkChanges
				{leadId}
				{item}
				card={entry.card}
				{comparisons}
				sections={checkoutId ? runs[checkoutId]?.live.current?.config?.sections : undefined}
				activePath={chosen(item) ? activePath : undefined}
				open={(path) => openDiff(item, path)}
			>
				{#if 'number' in item}
					{#if stats}{@render counts(stats.files, stats.additions, stats.deletions)}{/if}
				{:else if trees.length}
					{@render counts(item.files, item.added, item.removed)}
				{/if}
			</TeamWorkChanges>
		{/if}
		{#each entry.worktreeIds as id (id)}
			{@const run = runs[id]}
			{@const release = run?.live.current?.release}
			{#if release && run}
				{@const open = prefs.release(id)}
				{@const height = prefs.releaseHeight(id)}
				<TeamReleaseNotes
					plan={release}
					editor={run.releaseEditor}
					onsave={run.live.current?.available ? run.saveNote : undefined}
					bind:open={open.current}
					bind:height={height.current}
					onopen={(path) => openDiff(item, path)}
					onallow={(command) => runs[id]?.allowRelease(command)}
				/>
			{/if}
		{/each}
		{#each entry.worktreeIds as id (id)}
			{@render tasks(id, entry.worktreeIds.length > 1, prefs.taskHeight(id))}
		{/each}
		{#if agents.length}
			<WorkAgents {leadId} {removeMember} {current} {inspect} {agents} {active} />
		{/if}
		{#if missing}
			<TeamRestoreRibbon
				bind:this={recoveries[entry.card]}
				tree={missing}
				restore={active.some((agent) => agent.worktreeId === missing) ? undefined : restoreTree}
			/>
		{:else if ribbon}
			<div class="p-1">{@render ribbon()}</div>
		{/if}
	</div>
{/snippet}

<div class="scroller space-y-2" onscrollcapture={remember} {@attach restore}>
	<!-- Moving a card or losing its checkout must not remount its open sections. -->
	{#each cards as entry (entry.card)}
		{@const stack = work.stacks.get(entry.card)}
		<div class="flex" transition:fade={{ duration: prefersReducedMotion.current ? 0 : 150 }}>
			{#if stack}
				<div class="flex shrink-0 text-faint" aria-hidden="true">
					{#each Array.from({ length: stack.lanes }, (_, i) => i) as lane (lane)}
						<div class="relative w-3">
							<span class="absolute top-0 -bottom-2 left-2 w-px bg-current"></span>
						</div>
					{/each}
					<div class="relative w-6">
						{#if stack.fork}
							<span class="absolute top-5 -left-1 h-px w-3 bg-current"></span>
						{:else if stack.base}
							<span class="absolute top-0 left-2 h-5 w-px bg-current"></span>
						{/if}
						{#if stack.children}
							<span class="absolute top-5 -bottom-2 left-2 w-px bg-current"></span>
						{/if}
						<span class="absolute top-4 left-1 size-2 rounded-full border-2 border-muted bg-pane"
						></span>
					</div>
				</div>
			{/if}
			<div class="min-w-0 flex-1">
				{#if 'checkout' in entry}
					<div class="rounded-card bg-bg p-1">{@render checkout(entry.checkout)}</div>
				{:else if archivePull && 'number' in entry.item && entry.item.state !== 'open'}
					{@const pull = entry.item}
					{@const tree = pull.worktreeId}
					{@const local = tree ? runs[tree]?.live.current : undefined}
					{@const branch = local?.available ? local.branch : undefined}
					{#snippet ribbon()}
						<TeamArchiveRibbon
							bind:this={ribbons[entry.card]}
							continuation={continuePull && tree && branch
								? {
										...work.continuation(tree),
										run: () =>
											continuePull({
												worktreeId: tree,
												branch,
												pullNumber: pull.number,
												repoId: pull.repoId
											})
									}
								: undefined}
							standing={pull.state === 'merged' ? MERGED : CLOSED}
							attached={!!tree}
							archive={() => archivePull(pull)}
						/>
					{/snippet}
					{@render card(entry, ribbon)}
				{:else if watchPullActions || (archiveTree && idle(entry))}
					{@const { item, trees } = entry}
					{@const pull = 'number' in item ? item : undefined}
					{@const idleTree = idle(entry) ? entry.item.id : undefined}
					<TeamPullRibbon
						bind:this={ribbons[entry.card]}
						{pull}
						archive={archiveTree && idleTree ? () => archiveTree(idleTree) : undefined}
						tree={'id' in item
							? item
							: item.state === 'open' && trees.length === 1
								? trees[0]
								: undefined}
						watch={watchPullActions}
						visible={visible || !!chosen(item)}
					>
						{#snippet children(ribbon)}{@render card(entry, ribbon)}{/snippet}
					</TeamPullRibbon>
				{:else}
					{@render card(entry)}
				{/if}
			</div>
		</div>
	{:else}
		<div class="empty">No work yet</div>
	{/each}
</div>
