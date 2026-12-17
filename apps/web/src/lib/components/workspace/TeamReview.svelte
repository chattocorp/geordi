<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { PullRequest, RepoSection } from '@geordi/protocol';
	import Changes from '@geordi/ui/Changes.svelte';
	import ComparisonHeading from '@geordi/ui/ComparisonHeading.svelte';
	import Loading from '@geordi/ui/Loading.svelte';
	import PullRequestPane from '@geordi/ui/PullRequestPane.svelte';
	import Markdown from '../Markdown.svelte';
	import Select from '#lib/ui/Select.svelte';
	import Notice from '#lib/ui/Notice.svelte';
	import type { DiffScope } from './DiffWindow.svelte';
	import { changesProps, type Comparison } from './comparison.ts';
	import { keyOf, pendingScopes, scopeTitle, type TeamItem, type Work } from './team-work.ts';

	let {
		pull,
		problem,
		sidebar,
		repositoryLink,
		item,
		scope,
		work,
		comparison,
		sections,
		activePath,
		openWork,
		openDiff,
		view = $bindable(),
		folds = $bindable()
	}: {
		pull?: PullRequest;
		problem?: string;
		sidebar: boolean;
		repositoryLink: Snippet;
		item: TeamItem;
		scope?: DiffScope;
		work: Work;
		comparison: Comparison;
		sections?: RepoSection[];
		activePath?: string;
		openWork: (item: TeamItem, scope?: DiffScope) => void;
		openDiff: (path?: string) => void;
		view: 'list' | 'tree';
		folds: { sections: string[]; dirs: string[] };
	} = $props();

	const title = $derived(
		scopeTitle(scope) ??
			('id' in item && item.title === comparison.files?.[0]?.path
				? 'Local changes'
				: (pull?.title ?? item.title))
	);
	const { item: parent, trees: related } = $derived(work.forItem(item));
	const entries = $derived(work.entries);
	const options = $derived(
		entries.map(({ item: entry, key }) => ({
			value: key,
			label:
				'number' in entry
					? '#' + entry.number + ' · ' + entry.title
					: entry.name + ' · ' + entry.title,
			keywords: 'id' in entry ? entry.branch : undefined,
			group: 'number' in entry ? 'Pull requests' : 'Branches'
		}))
	);
	function choose(key: string) {
		const next = entries.find((entry) => entry.key === key)?.item;
		if (next) openWork(next);
	}
	// Use the Changes toolbar to switch comparisons, including on narrow sidebars.
	const scopeKey = (entry: TeamItem, part?: DiffScope) => keyOf(entry) + ':' + (part ?? '');
	function choice(entry: TeamItem, label: string, part?: DiffScope) {
		return { value: scopeKey(entry, part), label, entry, part };
	}
	const scopes = $derived.by(() => {
		const choices = [choice(parent, 'number' in parent ? 'PR #' + parent.number : 'All changes')];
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
		openWork(next.entry, next.part);
	}
</script>

{#if !sidebar}
	{#if 'id' in item}
		<ComparisonHeading {title} head={item.branch} base={comparison.target} />
	{:else if pull}
		<PullRequestPane {pull} overview head={comparison.branch}>
			{#snippet description(text: string)}<Markdown {text} />{/snippet}
		</PullRequestPane>
	{:else if problem}
		<h2 class="title wrap-anywhere">{title}</h2>
		<Notice>{problem}</Notice>
	{:else}
		<Loading label="Loading the pull request…" />
	{/if}
{:else}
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
			{@render repositoryLink()}
		{/if}
	</div>
{/if}
{#snippet picker()}
	<Select
		label="Changes to show"
		options={scopes}
		bind:value={() => scopeKey(item, scope), switchScope}
	/>
{/snippet}
{#if comparison.warning}<div class="px-3"><Notice>{comparison.warning}</Notice></div>{/if}
<Changes
	overview={!sidebar}
	scope={sidebar && scopes.length > 1 ? picker : undefined}
	{...changesProps(comparison)}
	{activePath}
	onopen={openDiff}
	onopencombined={() => openDiff()}
	bind:view
	bind:folds
	{sections}
/>
