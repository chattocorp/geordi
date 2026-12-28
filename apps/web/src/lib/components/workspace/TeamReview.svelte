<script lang="ts">
	import type { Snippet } from 'svelte';
	import Select from '#lib/ui/Select.svelte';
	import type { DiffScope } from './DiffWindow.svelte';
	import type { TeamComparison } from './team-comparisons.svelte.ts';
	import TeamChanges from './TeamChanges.svelte';
	import {
		keyOf,
		pullLabel,
		scopeTitle,
		type TeamItem,
		type Pull,
		type Work
	} from './team-work.ts';

	let {
		review,
		repositoryLink,
		item,
		scope,
		work,
		activePath,
		switchComparison,
		openDiff,
		picker
	}: {
		review: TeamComparison;
		repositoryLink: Snippet<[Pull]>;
		item: TeamItem;
		scope?: DiffScope;
		work: Work;
		activePath?: string;
		switchComparison: (item: TeamItem, scope?: DiffScope) => void;
		openDiff: (path?: string) => void;
		picker?: Snippet;
	} = $props();

	const title = $derived(
		scopeTitle(scope) ??
			('id' in item && item.title === review.comparison.files?.[0]?.path
				? 'Local changes'
				: (review.pull?.title ?? item.title))
	);
	const { item: parent } = $derived(work.forItem(item));
	const entries = $derived(work.entries);
	const options = $derived(
		entries.map(({ item: entry, key }) => ({
			value: key,
			label:
				'number' in entry
					? pullLabel(entry.number, entry.repoId) + ' · ' + entry.title
					: entry.name + ' · ' + entry.title,
			keywords: 'id' in entry ? entry.branch : undefined,
			group: 'number' in entry ? 'Pull requests' : 'Branches'
		}))
	);
	function choose(key: string) {
		const next = entries.find((entry) => entry.key === key)?.item;
		if (next) switchComparison(next);
	}
</script>

<div class="flex items-center gap-2 px-2">
	<div class="flex min-w-0 flex-1 items-center">
		{#if options.length > 1}
			<Select label="Switch diff" {options} bind:value={() => keyOf(parent), choose}>
				{#snippet trigger()}
					<span class="truncate heading" {title}>{title}</span>
				{/snippet}
			</Select>
			<h2 class="sr-only">{title}</h2>
		{:else}<h2 class="truncate heading" {title}>{title}</h2>{/if}
	</div>
	{#if 'id' in item}
		<span class="flex max-w-1/2 items-center gap-1 pr-2 text-xs text-muted" title={item.branch}>
			<span class="icon-[lucide--git-branch] size-4 shrink-0"></span>
			<span class="truncate">{item.name}</span>
		</span>
	{:else}
		{@render repositoryLink(item)}
	{/if}
</div>

<TeamChanges {review} {picker} {activePath} open={openDiff} />
