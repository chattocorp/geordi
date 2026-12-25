<script module lang="ts">
	import type { TeamComparisons } from './team-comparisons.svelte.ts';
	import { persisted, rowFolds } from '@geordi/ui/persisted';
	import { doneRow, extraRow, startsOpen, teamRow, type RowPath } from './outline-rows.ts';
	import type { ExtraTree, Pull, TeamItem } from './team-work.ts';
	import type { Snippet } from 'svelte';
	import type TeamActions from './TeamActions.svelte';

	export type OutlineReview = {
		ribbonFor?: TeamActions['ribbonFor'];
		/** To the pull request's own page. */
		repositoryLink: Snippet<[Pull]>;
		comparisons: TeamComparisons;
		activePath?: { key: string; path?: string };
		showDiff: (item: TeamItem, path?: string) => void;
		checkoutLabel: (tree: string) => string;
		/** What an unmanaged worktree is called: its branch, or where it is. */
		extraLabel: (extra: ExtraTree) => string;
	};

	const storageKeyOf = (id: string) => 'geordi:outline:' + id + ':v1';
	/** What is unfolded. Call during component setup; it is there while the Outline is not. */
	export const outlineFolds = (id: string) =>
		rowFolds(
			persisted<string[]>(storageKeyOf(id) + ':folds', []),
			(key) => key.startsWith('todo:') || startsOpen(key)
		);
</script>

<script lang="ts">
	import EditableOutline from '#lib/ui/EditableOutline.svelte';
	import type { SaveTodo, TodoList } from '#lib/todo.ts';
	import OutlineItem from '@geordi/ui/OutlineItem.svelte';
	import type { WorkLinks } from '#lib/workspace-links.ts';
	import type TeamRun from './TeamRun.svelte';
	import { untrack, type ComponentProps } from 'svelte';
	import { keyOf, type LoadThread, type Work, type TeamRoster } from './team-work.ts';
	import Outline from '@geordi/ui/Outline.svelte';
	import { neutralFrame } from '@geordi/ui/outline';
	import OutlineFrame from '@geordi/ui/OutlineFrame.svelte';
	import OutlineNode from '@geordi/ui/OutlineNode.svelte';
	import OutlineTeam from './OutlineTeam.svelte';
	import OutlinePull from './OutlinePull.svelte';
	import OutlineWorktree from './OutlineWorktree.svelte';
	import OutlineExtra from './OutlineExtra.svelte';

	let {
		id,
		folds,
		removeMember,
		setupOf,
		todos,
		saveTodo,
		roster,
		pullsByBase,
		runs,
		links,
		inspect,
		inspected,
		showTerminal,
		closeTerminal,
		terminalTabs,
		openShell,
		...review
	}: OutlineReview & {
		id: string;
		folds: ReturnType<typeof outlineFolds>;
		removeMember?: (member: string) => void;
		setupOf: ComponentProps<typeof OutlineTeam>['setupOf'];
		todos?: TodoList;
		saveTodo?: SaveTodo;
		roster: TeamRoster;
		pullsByBase: Work['pullsByBase'];
		runs: Record<string, TeamRun | undefined>;
		links: WorkLinks;
		inspect: (event: MouseEvent, key: string) => void;
		/** The session whose conversation is open. */
		inspected?: string;
		closeTerminal: (tree: string, name: string) => void;
		showTerminal: (tree: string, name: string) => void;
		terminalTabs: ReadonlyMap<string, { name: string; label: string; active: boolean }[]>;
		openShell: (tree: string, initialCommand?: string, fresh?: boolean) => void;
	} = $props();

	const storageKey = untrack(() => storageKeyOf(id));
	let outline = $state<Outline>();
	/** Goes to a row, unfolding what it is under. */
	export function jump(path: RowPath) {
		return outline?.jump(path);
	}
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
	const pullCount = $derived.by(() => {
		const open = pulls.filter((p) => p.state === 'open').length;
		// Folded, nothing is fetched: whether a reported one is finished is not known yet.
		if (!folds.isOpen('Pull Requests'))
			return open + reports.filter((r) => !r.archived).length + Number(open < pulls.length);
		const { resolved, finished, pending } = historyRows;
		const reportedOpen = resolved.filter((p) => p.state === 'open').length;
		return open + reportedOpen + pending.length + Number(finished.length > 0);
	});
</script>

{#snippet group(title: string, count: number, children: Snippet, rowKey = title)}
	<section aria-label={title}>
		<OutlineNode {title} {rowKey} {count} class="h-full font-semibold text-ink">
			{@render children()}
			{#if !count}<p class="px-2 py-1 text-muted">None yet</p>{/if}
		</OutlineNode>
	</section>
{/snippet}
{#snippet team()}
	<OutlineTeam {roster} {id} {runs} {setupOf} {inspect} {inspected} {removeMember} />
{/snippet}
{#snippet trees()}
	{#each checkouts as checkout (checkout.tree)}
		<OutlineWorktree
			{checkout}
			{id}
			{inspect}
			{inspected}
			{storageKey}
			{runs}
			{terminalTabs}
			{openShell}
			{showTerminal}
			{closeTerminal}
			{...review}
		/>
	{/each}
	{#each extras as extra (extraRow(extra).at(-1))}
		<OutlineExtra {extra} label={review.extraLabel(extra)} />
	{/each}
{/snippet}
{#snippet stack(siblings: Pull[], base?: string)}
	{#each siblings as pull, index (keyOf(pull))}
		<div
			data-outline-children={base || undefined}
			class={base && 'relative flow-root outline-indent'}
		>
			{#if base}
				<!-- From the bottom of the frame above to the middle of this one's first row. -->
				<span
					aria-hidden="true"
					class="stack-connector pointer-events-none absolute start-4 top-0 h-5 w-2 rounded-es-control border-s border-b border-faint dark:border-line"
				></span>
				{#if index < siblings.length - 1}
					<span
						aria-hidden="true"
						class="pointer-events-none absolute inset-y-0 start-4 border-s border-faint dark:border-line"
					></span>
				{/if}
			{/if}
			<OutlinePull
				{pull}
				{base}
				{roster}
				{runs}
				loaded={historyRows.loaded.get(keyOf(pull))}
				{...review}
			/>
			<!-- Stack children stay visible when the parent folds its review details. -->
			{@render stack(pullsByBase.get(keyOf(pull)) ?? [], keyOf(pull))}
		</div>
	{/each}
{/snippet}
{#snippet history()}
	{@render stack(historyRows.roots)}
	{#each historyRows.pending as report (report.url)}
		<OutlineFrame color={neutralFrame}>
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
		</OutlineFrame>
	{/each}
	{#if historyRows.finished.length}
		<!-- As far from the frame above as frames are from each other. -->
		<div class="mt-1">
			<OutlineNode title="Done" rowKey={doneRow.at(-1)!} count={historyRows.finished.length}>
				{@render stack(historyRows.finished)}
			</OutlineNode>
		</div>
	{/if}
{/snippet}
<Outline
	bind:this={outline}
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
	{@render group('Team', members.size, team, teamRow.at(-1))}
	{@render group('Worktrees', checkouts.length + extras.length, trees)}
	{#if pullCount}{@render group('Pull Requests', pullCount, history)}{/if}
</Outline>
