<script module lang="ts">
	import type { TeamComparisons } from './team-comparisons.svelte.ts';
	import type { TeamItem } from './team-work.ts';
	import type TeamActions from './TeamActions.svelte';

	export type OutlineReview = {
		ribbonFor?: TeamActions['ribbonFor'];
		comparisons: TeamComparisons;
		activePath?: { key: string; path?: string };
		showDiff: (item: TeamItem, path?: string) => void;
		checkoutLabel: (tree: string) => string;
	};
</script>

<script lang="ts">
	import EditableOutline from '#lib/ui/EditableOutline.svelte';
	import type { SaveTodo, TodoList } from '#lib/todo.ts';
	import OutlineItem from '@geordi/ui/OutlineItem.svelte';
	import { persisted, rowFolds } from '@geordi/ui/persisted';
	import type { WorkLinks } from '#lib/workspace-links.ts';
	import type TeamRun from './TeamRun.svelte';
	import { untrack, type Snippet } from 'svelte';
	import { keyOf, type LoadThread, type Work, type TeamRoster } from './team-work.ts';
	import Outline from '@geordi/ui/Outline.svelte';
	import OutlineNode from '@geordi/ui/OutlineNode.svelte';
	import OutlineTeam from './OutlineTeam.svelte';
	import OutlinePull from './OutlinePull.svelte';
	import OutlineWorktree from './OutlineWorktree.svelte';
	import OutlineExtra from './OutlineExtra.svelte';

	let {
		id,
		todos,
		saveTodo,
		roster,
		pullsByBase,
		runs,
		links,
		inspect,
		showTerminal,
		closeTerminal,
		terminalTabs,
		openShell,
		...review
	}: OutlineReview & {
		id: string;
		todos?: TodoList;
		saveTodo?: SaveTodo;
		roster: TeamRoster;
		pullsByBase: Work['pullsByBase'];
		runs: Record<string, TeamRun | undefined>;
		links: WorkLinks;
		inspect: (event: MouseEvent, key: string) => void;
		closeTerminal: (tree: string, name: string) => void;
		showTerminal: (tree: string, name: string) => void;
		terminalTabs: ReadonlyMap<string, { name: string; label: string; active: boolean }[]>;
		openShell: (tree: string, initialCommand?: string, fresh?: boolean) => void;
	} = $props();

	const storageKey = 'geordi:outline:' + untrack(() => id) + ':v1';
	const root = (key: string) =>
		key.startsWith('todo:') || ['Todo', 'Team', 'Worktrees', 'Pull Requests'].includes(key);
	const folds = rowFolds(persisted<string[]>(storageKey + ':folds', []), root);
	const { history: pulls } = $derived(roster);
	const reports = $derived(review.comparisons.reports(links));
	// Non-reactive handles scoped to this Outline. Their current values are reactive.
	const threads = new Map<string, ReturnType<LoadThread>>();
	const historyRows = $derived(review.comparisons.history(pullsByBase, reports, threads));
	// Let reported PRs use the same actions without fetching threads for a folded section.
	export function reportedFinished() {
		return folds.isOpen('Pull Requests')
			? historyRows.resolved.filter((p) => p.state !== 'open')
			: [];
	}
	const { members, checkouts, extras } = $derived(roster);
	const pullCount = $derived(
		folds.isOpen('Pull Requests')
			? pulls.length + historyRows.resolved.length + historyRows.pending.length
			: pulls.length + reports.filter((r) => !r.archived).length
	);
</script>

{#snippet group(title: string, count: number, children: Snippet)}
	<section aria-label={title}>
		<OutlineNode {title} rowKey={title} {count} class="h-full font-semibold text-ink">
			{@render children()}
			{#if !count}<p class="px-2 py-1 text-muted">None yet</p>{/if}
		</OutlineNode>
	</section>
{/snippet}
{#snippet team()}
	<OutlineTeam {roster} {id} {inspect} />
{/snippet}
{#snippet trees()}
	{#each checkouts as checkout (checkout.tree)}
		<OutlineWorktree
			{checkout}
			{id}
			{inspect}
			{storageKey}
			{runs}
			{terminalTabs}
			{openShell}
			{showTerminal}
			{closeTerminal}
			{...review}
		/>
	{/each}
	{#each extras as extra (extra.path)}
		<OutlineExtra {extra} />
	{/each}
{/snippet}
{#snippet stack(base?: string)}
	{@const siblings = base ? (pullsByBase.get(base) ?? []) : historyRows.roots}
	{#each siblings as pull, index (keyOf(pull))}
		{@const hasChildren = pullsByBase.has(keyOf(pull))}
		<div
			data-outline-children={base || undefined}
			class:relative={!!base}
			class:outline-indent={!!base}
		>
			{#if base}
				<span
					aria-hidden="true"
					class="stack-connector pointer-events-none absolute start-4 top-0 h-4 w-2 rounded-es-control border-s border-b border-faint dark:border-line"
				></span>
				{#if index < siblings.length - 1}
					<span
						aria-hidden="true"
						class="pointer-events-none absolute inset-y-0 start-4 border-s border-faint dark:border-line"
					></span>
				{/if}
			{/if}
			<!-- Keep the last open section’s margin inside the connector’s height. -->
			<div class:relative={hasChildren} class:flow-root={hasChildren}>
				{#if hasChildren}
					<span
						aria-hidden="true"
						class="stack-connector pointer-events-none absolute start-4 top-8 bottom-0 border-s border-faint dark:border-line"
					></span>
				{/if}
				<OutlinePull {pull} {base} {roster} {...review} />
			</div>
			<!-- Stack children stay visible when the parent folds its review details. -->
			{#if hasChildren}{@render stack(keyOf(pull))}{/if}
		</div>
	{/each}
{/snippet}
{#snippet history()}
	{@render stack()}
	{#each historyRows.pending as report (report.url)}
		<OutlineItem
			href={report.url}
			title={report.url}
			external
			label={(report.repoId ?? '') + '#' + report.number}
			indent="pl-7 pr-2"
		>
			{#snippet icon()}<span class="icon-[lucide--git-pull-request] size-4"></span>{/snippet}
			{#snippet summary()}<span class="text-faint">
					{report.loading ? 'Loading…' : 'Unavailable'}
				</span>{/snippet}
		</OutlineItem>
	{/each}
{/snippet}
<Outline
	{folds}
	{storageKey}
	class="workspace-outline flex min-h-0 flex-1 flex-col gap-3 px-2 pb-2 text-base"
>
	<EditableOutline
		title="Todo"
		itemName="todo"
		emptyPlaceholder="Enter a todo item here"
		list={todos}
		save={saveTodo}
	/>
	{@render group('Team', members.size, team)}
	{@render group('Worktrees', checkouts.length + extras.length, trees)}
	{#if pullCount}{@render group('Pull Requests', pullCount, history)}{/if}
</Outline>
