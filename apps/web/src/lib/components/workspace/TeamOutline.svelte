<script module lang="ts">
	import type { TeamComparisons } from './team-comparisons.svelte.ts';
	import { persisted, rowFolds } from '@geordi/ui/persisted';
	import {
		doneRow,
		extraRow,
		startsOpen,
		teamRow,
		workRow,
		type OutlineWork as Work,
		type RowPath,
		type WorkRow
	} from './outline-rows.ts';
	import type { ExtraTree, Pull, TeamItem } from './team-work.ts';
	import type { Snippet } from 'svelte';
	import type TeamActions from './TeamActions.svelte';
	import type TeamRun from './TeamRun.svelte';

	export type Attention = { label: string; tone: 'accent' | 'danger'; open: () => void };

	export type OutlineReview = {
		answer: (session: string) => void;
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

	/** What the row of a worktree needs of the page. */
	export type OutlineCheckouts = {
		id: string;
		runs: Record<string, TeamRun | undefined>;
		inspect: (event: MouseEvent, key: string) => void;
		/** The session whose conversation is open. */
		inspected?: string;
		closeTerminal: (tree: string, name: string) => void;
		showTerminal: (tree: string, name: string) => void;
		terminalTabs: ReadonlyMap<string, { name: string; label: string; active: boolean }[]>;
		openShell: (tree: string, initialCommand?: string, fresh?: boolean) => void;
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
	import { untrack, type ComponentProps } from 'svelte';
	import { pullLabel, type Chat, type TeamRoster } from './team-work.ts';
	import Outline from '@geordi/ui/Outline.svelte';
	import { neutralFrame } from '@geordi/ui/outline';
	import OutlineFrame from '@geordi/ui/OutlineFrame.svelte';
	import OutlineNode from '@geordi/ui/OutlineNode.svelte';
	import OutlineTeam from './OutlineTeam.svelte';
	import OutlineWork from './OutlineWork.svelte';
	import OutlineExtra from './OutlineExtra.svelte';
	import OutlineIssues, { type IssueLinks } from './OutlineIssues.svelte';
	import Button from '@geordi/ui/Button.svelte';

	let {
		id,
		folds,
		teamAttention,
		workAttention,
		removeMember,
		setupOf,
		todos,
		saveTodo,
		roster,
		work,
		unavailable = [],
		issues = [],
		issueLinks,
		repoId,
		runs,
		inspect,
		inspected,
		showTerminal,
		closeTerminal,
		terminalTabs,
		openShell,
		...review
	}: OutlineReview &
		OutlineCheckouts & {
			teamAttention?: Attention;
			workAttention?: Attention;
			folds: ReturnType<typeof outlineFolds>;
			removeMember?: (member: string) => void;
			setupOf: ComponentProps<typeof OutlineTeam>['setupOf'];
			todos?: TodoList;
			saveTodo?: SaveTodo;
			roster: TeamRoster;
			work: Work;
			/** Reported pull requests that could not be looked up. */
			unavailable?: Chat['unavailablePulls'];
			/** The issues the team works on. */
			issues?: Chat['issues'];
			issueLinks?: IssueLinks;
			repoId: string;
		} = $props();

	const storageKey = untrack(() => storageKeyOf(id));
	const hideCompleted = persisted(storageKey + ':hide-completed', false);
	let outline = $state<Outline>();
	/** Goes to a row, unfolding what it is under. */
	export function jump(path: RowPath) {
		return outline?.jump(path);
	}
	export const following = (path: RowPath) => !!outline?.following(path);
	let linking = $state(false);
	/** Shows the field that links an issue, which takes the focus. */
	export function linkIssue() {
		folds.setOpen(workRow.at(-1)!, true);
		linking = true;
	}
	/** The finished ones are folded into one row. */
	const count = $derived(
		work.all.length -
			work.done.length +
			work.extras.length +
			issues.length +
			unavailable.length +
			Number(work.done.length > 0)
	);
</script>

{#snippet group(
	title: string,
	count: number,
	children: Snippet,
	attention: Attention | undefined,
	rowKey = title,
	controls?: Snippet
)}
	<section aria-label={title}>
		<OutlineNode {title} {rowKey} {count} class="h-full font-semibold text-ink">
			{#snippet actions()}
				{#if attention && !folds.isOpen(rowKey)}
					<button
						type="button"
						class={[
							'inline-flex h-6 shrink-0 items-center rounded-full px-2 text-xs font-medium hover:bg-current/20',
							attention.tone === 'accent' ? 'tone-accent' : 'tone-danger'
						]}
						onclick={attention.open}
					>
						{attention.label}
					</button>
				{/if}
				{@render controls?.()}
			{/snippet}
			{@render children()}
			{#if !count && !(controls && linking)}<p class="px-2 py-1 text-muted">None yet</p>{/if}
		</OutlineNode>
	</section>
{/snippet}
{#snippet team()}
	<OutlineTeam {roster} {id} {runs} {setupOf} {inspect} {inspected} {removeMember} />
{/snippet}
{#snippet stack(siblings: WorkRow[], base?: WorkRow)}
	{#each siblings as row, index (row.key)}
		<div data-outline-children={base?.key} class={base && 'relative flow-root outline-indent'}>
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
			<OutlineWork
				{row}
				base={base?.pull}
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
			<!-- Stack children stay visible when the one above folds its details. -->
			{@render stack(row.stacked, row)}
		</div>
	{/each}
{/snippet}
{#snippet linkButton()}
	{#if issueLinks}<Button
			variant="ghost"
			size="sm"
			label="Link issue"
			icon="icon-[lucide--plus]"
			onclick={linkIssue}
		/>{/if}
{/snippet}
{#snippet pieces()}
	<!-- What the work is for, before the work. -->
	<OutlineIssues {issues} {repoId} links={issueLinks} bind:adding={linking} />
	{@render stack(work.rows)}
	{#each work.extras as extra (extraRow(extra).at(-1))}
		<OutlineExtra {extra} label={review.extraLabel(extra)} />
	{/each}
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
	{#if work.done.length}
		<!-- As far from the frame above as frames are from each other. -->
		<div class="mt-1">
			<OutlineNode title="Done" rowKey={doneRow.at(-1)!} count={work.done.length}>
				{@render stack(work.done)}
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
	{@render group('Team', roster.members.size, team, teamAttention, teamRow.at(-1))}
	{@render group('Work', count, pieces, workAttention, workRow.at(-1), linkButton)}
</Outline>
