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
	import { filterOutline } from './outline-filter.ts';
	import OutlineFileIndex from './OutlineFileIndex.svelte';
	import Button from '@geordi/ui/Button.svelte';
	import OutlineItem from '@geordi/ui/OutlineItem.svelte';
	import { persisted, rowFolds } from '@geordi/ui/persisted';
	import type { WorkLinks } from '#lib/workspace-links.ts';
	import type TeamRun from './TeamRun.svelte';
	import { untrack, type Snippet } from 'svelte';
	import { keyOf, type LoadThread, type Chat, type Work, type TeamRoster } from './team-work.ts';
	import Outline from '@geordi/ui/Outline.svelte';
	import OutlineNode from '@geordi/ui/OutlineNode.svelte';
	import OutlineTeam from './OutlineTeam.svelte';
	import OutlinePull from './OutlinePull.svelte';
	import OutlineWorktree from './OutlineWorktree.svelte';
	import OutlineExtra from './OutlineExtra.svelte';

	let {
		id,
		chat,
		roster,
		pullsByBase,
		runs,
		links,
		inspect,
		showTerminal,
		closeTerminal,
		terminalTabs,
		newTerminal,
		...review
	}: OutlineReview & {
		id: string;
		chat: Chat;
		roster: TeamRoster;
		pullsByBase: Work['pullsByBase'];
		runs: Record<string, TeamRun | undefined>;
		links: WorkLinks;
		inspect: (event: MouseEvent, key: string) => void;
		closeTerminal: (tree: string, name: string) => void;
		showTerminal: (tree: string, name: string) => void;
		terminalTabs: ReadonlyMap<string, { name: string; label: string; active: boolean }[]>;
		newTerminal: (tree: string) => void;
	} = $props();

	const storageKey = 'geordi:outline:' + untrack(() => id) + ':v1';
	const root = (key: string) => ['Team', 'Worktrees', 'Pull Requests'].includes(key);
	const folds = rowFolds(persisted<string[]>(storageKey + ':folds', []), root);
	const { history: pulls } = $derived(roster);
	const reports = $derived(review.comparisons.reports(links));
	// Non-reactive handles scoped to this Outline. Their current values are reactive.
	const threads = new Map<string, ReturnType<LoadThread>>();
	const historyRows = $derived(review.comparisons.history(pullsByBase, reports, pulls, threads));
	let query = $state('');
	const filter = $derived(query.trim().toLowerCase());
	// Let reported PRs use the same actions without fetching threads for a folded section.
	export function reportedFinished() {
		return filter || folds.isOpen('Pull Requests')
			? historyRows.resolved.filter((p) => p.state !== 'open')
			: [];
	}
	let input: HTMLInputElement;
	let outline: Outline;
	let searchRemote = $state(false);
	const sources = $state<Record<string, OutlineFileIndex | undefined>>({});
	const remaining = $derived(
		historyRows.all.filter((p) => review.comparisons.knownPaths(p) === undefined)
	);
	const unavailable = $derived(
		historyRows.all.some((p) => review.comparisons.knownPaths(p) === null)
	);
	const localFiles = $derived(chat.work.filter((t) => t.files));
	function paths(item: TeamItem) {
		return 'number' in item ? review.comparisons.knownPaths(item) : sources[item.id]?.paths();
	}
	const results = $derived(
		filter
			? filterOutline(filter, roster, chat, historyRows, pullsByBase, review.checkoutLabel, paths)
			: undefined
	);
	const members = $derived(results?.members ?? [...roster.members.values()]);
	const checkouts = $derived(results?.checkouts ?? roster.checkouts);
	const extras = $derived(results?.extras ?? roster.extras);
	const shown = $derived(results ?? historyRows);
	const branches = $derived(results?.children ?? pullsByBase);
	const pullCount = $derived(
		filter
			? shown.roots.length + shown.pending.length
			: folds.isOpen('Pull Requests')
				? historyRows.all.length + historyRows.pending.length
				: pulls.length + reports.filter((r) => !r.archived).length
	);
	let temporary = $state({ current: [] as string[] });
	const filteredFolds = rowFolds(temporary, (key) => root(key) || !!results?.open.has(key));
	function change(value: string) {
		query = value;
		temporary.current = [];
		if (!filter) searchRemote = false;
	}
	function clear() {
		change('');
	}
</script>

{#snippet group(title: string, count: number, children: Snippet)}
	{#if !filter || count}<section aria-label={title}>
			<OutlineNode
				{title}
				rowKey={title}
				{count}
				class="h-full font-semibold text-ink"
				indent="pl-3"
			>
				{@render children()}
				{#if !count}<p class="px-5 py-1 text-muted">None yet</p>{/if}
			</OutlineNode>
		</section>{/if}
{/snippet}
{#snippet team()}
	<OutlineTeam {members} {roster} {id} {inspect} />
{/snippet}
{#snippet trees()}
	{#each checkouts as checkout (checkout.tree)}
		<OutlineWorktree
			{checkout}
			childMatch={!!results?.open.has('tree:' + checkout.tree)}
			fileFilter={results?.open.has('changes:' + checkout.tree) ? filter : ''}
			{id}
			{inspect}
			{storageKey}
			{runs}
			{terminalTabs}
			{newTerminal}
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
	{@const siblings = base ? (branches.get(base) ?? []) : shown.roots}
	{#each siblings as pull, index (keyOf(pull))}
		{@const hasChildren = branches.has(keyOf(pull))}
		<div data-outline-children={base || undefined} class:relative={!!base} class:pl-7={!!base}>
			{#if base}
				<span
					aria-hidden="true"
					class="stack-connector pointer-events-none absolute start-4 top-0 h-4 w-3 rounded-es-control border-s border-b border-faint dark:border-line"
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
				<OutlinePull
					fileFilter={results?.open.has('pull:' + keyOf(pull)) ? filter : ''}
					{pull}
					{base}
					{roster}
					{...review}
				/>
			</div>
			<!-- Stack children stay visible when the parent folds its review details. -->
			{#if hasChildren}{@render stack(keyOf(pull))}{/if}
		</div>
	{/each}
{/snippet}
{#snippet history()}
	{@render stack()}
	{#each shown.pending as report (report.url)}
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
<div
	class="mx-2 mb-2 flex h-8 shrink-0 items-center gap-2 input focus-within:outline-2 focus-within:outline-accent"
>
	<span class="icon-[lucide--search] size-4 shrink-0 text-muted"></span>
	<input
		bind:this={input}
		type="search"
		aria-label="Filter outline"
		placeholder="Filter outline"
		class="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-faint"
		bind:value={() => query, change}
		onkeydown={(event) => {
			if (event.isComposing) return;
			if (event.key === 'Escape') {
				event.preventDefault();
				clear();
			}
			if (event.key === 'ArrowDown' || event.key === 'Enter') {
				event.preventDefault();
				outline.focusFirst();
			}
		}}
	/>
</div>
{#if filter}
	{#each localFiles as item (item.id)}
		<OutlineFileIndex {item} comparisons={review.comparisons} bind:this={sources[item.id]} />
	{/each}
	{#if searchRemote}
		{#each remaining.slice(0, 3) as item (keyOf(item))}
			<OutlineFileIndex {item} comparisons={review.comparisons} />
		{/each}
	{/if}
{/if}
<Outline
	bind:this={outline}
	folds={filter ? filteredFolds : folds}
	filtering={!!filter}
	onclear={clear}
	onfilter={(letter) => {
		if (letter) change(query + letter);
		input.focus();
	}}
	{storageKey}
	class="workspace-outline flex min-h-0 flex-1 flex-col gap-3 px-2 pb-2 text-base"
>
	{#key !!filter}
		{@render group('Team', members.length, team)}
		{@render group('Worktrees', checkouts.length + extras.length, trees)}
		{@render group('Pull Requests', pullCount, history)}
	{/key}
	{#if filter}
		{@const loading =
			localFiles.some((t) => paths(t) === undefined) || (searchRemote && remaining.length > 0)}
		{#if loading}<p class="px-2 text-sm text-muted" role="status">Searching files…</p>
		{:else if !members.length && !checkouts.length && !extras.length && !pullCount}
			<p class="px-2 text-sm text-muted" role="status">No matches</p>
		{/if}
		{#if localFiles.some((t) => paths(t) === null) || unavailable}
			<p class="px-2 text-sm text-muted" role="status">Some file lists are unavailable.</p>
		{/if}
		{#if unavailable && !loading}
			<Button
				variant="ghost"
				size="sm"
				class="self-start"
				onclick={() => {
					review.comparisons.retryFiles();
					searchRemote = true;
				}}
			>
				Retry PR files
			</Button>
		{:else if remaining.length && !searchRemote}
			<Button variant="ghost" size="sm" class="self-start" onclick={() => (searchRemote = true)}>
				Search remaining PR files
			</Button>
		{/if}
	{/if}
</Outline>
