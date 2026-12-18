<script lang="ts">
	import type { Snippet } from 'svelte';
	import Select from '#lib/ui/Select.svelte';
	import type { DiffScope } from './DiffWindow.svelte';
	import type { TeamComparison } from './team-comparisons.svelte.ts';
	import TeamChanges from './TeamChanges.svelte';
	import {
		keyOf,
		pendingScopes,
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
		openDiff
	}: {
		review: TeamComparison;
		repositoryLink: Snippet<[Pull]>;
		item: TeamItem;
		scope?: DiffScope;
		work: Work;
		activePath?: string;
		switchComparison: (item: TeamItem, scope?: DiffScope) => void;
		openDiff: (path?: string) => void;
	} = $props();

	const title = $derived(
		scopeTitle(scope) ??
			('id' in item && item.title === review.comparison.files?.[0]?.path
				? 'Local changes'
				: (review.pull?.title ?? item.title))
	);
	const { item: parent, trees: related } = $derived(work.forItem(item));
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
	// Use the Changes toolbar to switch comparisons, including on narrow sidebars.
	const scopeKey = (entry: TeamItem, part?: DiffScope) => keyOf(entry) + ':' + (part ?? '');
	function choice(entry: TeamItem, label: string, part?: DiffScope) {
		return { value: scopeKey(entry, part), label, entry, part };
	}
	const scopes = $derived.by(() => {
		const choices = [
			choice(
				parent,
				'number' in parent ? 'PR ' + pullLabel(parent.number, parent.repoId) : 'All changes'
			)
		];
		for (const work of related) {
			const prefix = related.length > 1 ? work.name + ' · ' : '';
			if ('number' in parent) choices.push(choice(work, prefix + 'Worktree'));
			for (const part of pendingScopes) {
				if (work[part] || (scope === part && keyOf(work) === keyOf(item)))
					choices.push(
						choice(work, prefix + (part === 'unpushed' ? 'Unpushed' : 'Uncommitted'), part)
					);
			}
		}
		return choices;
	});
	function switchScope(value: string) {
		if (value === scopeKey(item, scope)) return;
		const next = scopes.find((choice) => choice.value === value);
		if (!next) return;
		switchComparison(next.entry, next.part);
	}
</script>

{#snippet picker()}
	<Select
		label="Changes to show"
		options={scopes}
		bind:value={() => scopeKey(item, scope), switchScope}
	/>
{/snippet}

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

<TeamChanges
	follow={() => review}
	picker={scopes.length > 1 ? picker : undefined}
	{activePath}
	open={openDiff}
/>
