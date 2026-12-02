<script lang="ts">
	import Button from '@geordi/ui/Button.svelte';
	import Loading from '@geordi/ui/Loading.svelte';
	import Segmented from '@geordi/ui/Segmented.svelte';
	import type { ListFilter, RepositoryItem, RepositoryList } from '@geordi/upstream';
	import RepositoryItemRow from './RepositoryItemRow.svelte';

	type Page = RepositoryList | { problem: string } | undefined;

	/**
	 * A repository's pull requests or issues, the most recently updated first, a page at a
	 * time: `pages` as far as they are loaded (`undefined` while one is), `onmore` for the next.
	 */
	let {
		kind,
		filter = $bindable('open'),
		pages,
		onmore,
		workspaceOf,
		hrefOf,
		startFrom,
		now = Date.now()
	}: {
		kind: 'pull' | 'issue';
		filter?: ListFilter;
		pages: Page[];
		onmore: (after: string) => void;
		workspaceOf: (item: RepositoryItem) => string | undefined;
		/** Where an item opens. */
		hrefOf: (item: RepositoryItem) => string;
		startFrom: (issue: RepositoryItem) => string;
		now?: number;
	} = $props();

	const items = $derived(pages.flatMap((page) => (page && 'items' in page ? page.items : [])));
	const last = $derived(pages.at(-1));
	const noun = $derived(kind === 'pull' ? 'pull requests' : 'issues');
	const nothing = $derived(
		filter === 'yours'
			? kind === 'pull'
				? 'You have no open pull requests.'
				: 'No open issues are assigned to you.'
			: `No ${filter} ${noun}.`
	);
</script>

<div class="space-y-4">
	<Segmented
		label="Show"
		bind:value={filter}
		options={[
			{ value: 'open', label: 'Open' },
			{ value: 'yours', label: kind === 'pull' ? 'Yours' : 'Assigned to you' },
			{ value: 'closed', label: 'Closed' }
		]}
	/>
	{#if items.length}
		<ul class="card p-1">
			{#each items as item (item.number)}
				<RepositoryItemRow
					{item}
					href={hrefOf(item)}
					{now}
					workspace={workspaceOf(item)}
					start={item.kind === 'issue' && item.state === 'open' ? startFrom(item) : undefined}
				/>
			{/each}
		</ul>
	{/if}
	{#if last === undefined && !items.length}
		<!-- where the list will be -->
		<div class="card"><Loading label={`Loading ${noun}…`} /></div>
	{:else if last === undefined}
		<Button variant="soft" busy>Show more</Button>
	{:else if 'problem' in last}
		<p class="flex items-center gap-2 text-sm text-muted" role="status">
			<span class="icon-[lucide--cloud-off] size-4 shrink-0"></span>{last.problem}
		</p>
	{:else if last.next}
		<Button variant="soft" onclick={() => last.next && onmore(last.next)}>Show more</Button>
	{:else if !items.length}
		<p class="empty">{nothing}</p>
	{/if}
</div>
