<script lang="ts">
	import Button from '@geordi/ui/Button.svelte';
	import Loading from '@geordi/ui/Loading.svelte';
	import Segmented from '@geordi/ui/Segmented.svelte';
	import type { ListFilter, RepositoryItem, RepositoryList } from '@geordi/upstream';
	import RepositoryItemRow, { type WorkspaceLink } from './RepositoryItemRow.svelte';
	import { fuzzyFilter } from '#lib/fuzzy.ts';

	type Page = RepositoryList | { problem: string } | undefined;

	/**
	 * A repository's pull requests or issues, the most recently updated first: `pages` as far
	 * as they are loaded (`undefined` while one is), `onmore` for the next. What is open comes
	 * whole, and `query` finds in it as it is typed (fuzzy, by title, else by number or
	 * author); what is closed the caller searches upstream (`searching` while it does). A
	 * milestone's list (`kind` `all`: issues and pull requests) comes whole, open and closed,
	 * and is found in as it is typed either way; nothing in it is anyone's.
	 */
	let {
		kind,
		filter = $bindable('open'),
		query = $bindable(''),
		searching = false,
		looking = false,
		problem,
		canRefresh = true,
		pages,
		onrefresh,
		onmore,
		workspacesOf,
		hrefOf,
		startFrom,
		now = Date.now()
	}: {
		kind: 'pull' | 'issue' | 'all';
		filter?: ListFilter;
		query?: string;
		searching?: boolean;
		looking?: boolean;
		problem?: string;
		canRefresh?: boolean;
		onrefresh?: () => void;
		pages: Page[];
		onmore: (after: string) => void;
		workspacesOf: (item: RepositoryItem) => WorkspaceLink[];
		/** Where an item opens. */
		hrefOf: (item: RepositoryItem) => string;
		startFrom: (issue: RepositoryItem) => string;
		now?: number;
	} = $props();

	const loaded = $derived.by(() => {
		// eslint-disable-next-line svelte/prefer-svelte-reactivity -- temporary index for this derivation
		const items = new Map<string, RepositoryItem>();
		for (const page of pages) {
			if (!page || !('items' in page)) continue;
			for (const item of page.items) {
				const key = `${item.kind}/${item.number}`;
				if (!items.has(key)) items.set(key, item);
			}
		}
		return [...items.values()];
	});
	/** What is shown, and where in each title the query was found. */
	const items = $derived(
		filter === 'closed' && kind !== 'all'
			? loaded.map((item) => ({ item, indices: [] as number[] }))
			: fuzzyFilter(
					query,
					loaded,
					(item) => item.title,
					(item) => `#${item.number} ${item.author ?? ''}`
				)
	);
	const truncated = $derived(pages.some((page) => page && 'truncated' in page && page.truncated));
	const last = $derived(pages.at(-1));
	const noun = $derived(
		kind === 'pull' ? 'pull requests' : kind === 'issue' ? 'issues' : 'issues and pull requests'
	);
	const nothing = $derived(
		filter === 'yours'
			? kind === 'pull'
				? 'You have no open pull requests.'
				: 'No open issues are assigned to you.'
			: `No ${filter} ${noun}.`
	);
	const placeholder = $derived(
		filter === 'closed' && kind !== 'all'
			? `Search closed ${noun}`
			: `Filter ${filter === 'yours' ? 'your' : filter} ${noun}`
	);
</script>

<div class="space-y-4">
	<div class="flex flex-wrap items-center gap-3">
		<input
			type="search"
			class="min-w-0 flex-1 input"
			aria-label={placeholder}
			{placeholder}
			bind:value={query}
		/>
		<Segmented
			label="Show"
			bind:value={filter}
			options={[
				{ value: 'open', label: 'Open' },
				...(kind === 'all'
					? []
					: [{ value: 'yours' as const, label: kind === 'pull' ? 'Yours' : 'Assigned to you' }]),
				{ value: 'closed', label: 'Closed' }
			]}
		/>
		{#if onrefresh}
			<Button
				variant="ghost"
				icon="icon-[lucide--refresh-cw]"
				label="Refresh from the forge"
				busy={looking && !searching && !problem}
				disabled={!canRefresh || looking}
				onclick={onrefresh}
			/>
		{/if}
	</div>
	{#if problem}
		<p class="flex items-center gap-2 text-sm text-muted" role="status">
			<span class="icon-[lucide--cloud-off] size-4 shrink-0"></span>{problem}
		</p>
	{/if}
	{#if items.length}
		<ul class="card-list">
			{#each items as { item, indices } (item.kind + '/' + item.number)}
				<RepositoryItemRow
					{item}
					highlight={indices}
					href={hrefOf(item)}
					{now}
					workspaces={workspacesOf(item)}
					start={item.kind === 'issue' && item.state === 'open' ? startFrom(item) : undefined}
				/>
			{/each}
		</ul>
	{/if}
	{#if truncated && !query.trim()}
		<p class="text-sm text-muted">Showing the {loaded.length} most recently updated.</p>
	{/if}
	{#if problem && last === undefined}
		<!-- The reason is shown above the list. -->
	{:else if (last === undefined || searching) && !items.length}
		<!-- where the list will be -->
		<div class="card"><Loading label={`Loading ${noun}…`} /></div>
	{:else if last === undefined}
		<Button variant="soft" busy>Show more</Button>
	{:else if 'problem' in last}
		<p class="flex items-center gap-2 text-sm text-muted" role="status">
			<span class="icon-[lucide--cloud-off] size-4 shrink-0"></span>{last.problem}
		</p>
	{:else if last.next}
		<Button
			variant="soft"
			disabled={looking || searching}
			onclick={() => last.next && onmore(last.next)}
		>
			Show more
		</Button>
	{:else if !items.length}
		<p class="empty">{query.trim() ? `Nothing matches “${query.trim()}”.` : nothing}</p>
	{/if}
</div>
