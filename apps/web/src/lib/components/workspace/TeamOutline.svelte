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
	import type TeamRun from './TeamRun.svelte';
	import { untrack, type ComponentProps } from 'svelte';
	import { keyOf, pullLabel, type Chat, type Work, type TeamRoster } from './team-work.ts';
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
		unavailable = [],
		runs,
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
		/** Reported pull requests that could not be looked up. */
		unavailable?: Chat['unavailablePulls'];
		runs: Record<string, TeamRun | undefined>;
		inspect: (event: MouseEvent, key: string) => void;
		/** The session whose conversation is open. */
		inspected?: string;
		closeTerminal: (tree: string, name: string) => void;
		showTerminal: (tree: string, name: string) => void;
		terminalTabs: ReadonlyMap<string, { name: string; label: string; active: boolean }[]>;
		openShell: (tree: string, initialCommand?: string, fresh?: boolean) => void;
	} = $props();

	const storageKey = untrack(() => storageKeyOf(id));
	const hideCompleted = persisted(storageKey + ':hide-completed', false);
	let outline = $state<Outline>();
	/** Goes to a row, unfolding what it is under. */
	export function jump(path: RowPath) {
		return outline?.jump(path);
	}
	const { members, checkouts, extras } = $derived(roster);
	/** Those based on no other. Merged and closed ones are never part of a stack. */
	const roots = $derived(pullsByBase.get(undefined) ?? []);
	const open = $derived(roots.filter((p) => p.state === 'open'));
	const finished = $derived(roots.filter((p) => p.state !== 'open'));
	const pullCount = $derived(
		roster.history.filter((p) => p.state === 'open').length +
			unavailable.length +
			Number(finished.length > 0)
	);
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
			<OutlinePull {pull} {base} {roster} {runs} {...review} />
			<!-- Stack children stay visible when the parent folds its review details. -->
			{@render stack(pullsByBase.get(keyOf(pull)) ?? [], keyOf(pull))}
		</div>
	{/each}
{/snippet}
{#snippet history()}
	{@render stack(open)}
	{#each unavailable as { url, number, repoId } (url)}
		<OutlineFrame color={neutralFrame}>
			<OutlineItem
				href={url}
				title={url}
				external
				label={pullLabel(number, repoId)}
				indent="pl-7 pr-2"
			>
				{#snippet icon()}<span class="icon-[lucide--git-pull-request] size-4"></span>{/snippet}
				{#snippet summary()}<span class="text-faint">Unavailable</span>{/snippet}
			</OutlineItem>
		</OutlineFrame>
	{/each}
	{#if finished.length}
		<!-- As far from the frame above as frames are from each other. -->
		<div class="mt-1">
			<OutlineNode title="Done" rowKey={doneRow.at(-1)!} count={finished.length}>
				{@render stack(finished)}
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
		bind:hideCompleted={hideCompleted.current}
		save={saveTodo}
	/>
	{@render group('Team', members.size, team, teamRow.at(-1))}
	{@render group('Worktrees', checkouts.length + extras.length, trees)}
	{#if pullCount}{@render group('Pull Requests', pullCount, history)}{/if}
</Outline>
