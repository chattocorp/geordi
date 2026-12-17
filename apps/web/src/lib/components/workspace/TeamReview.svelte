<script lang="ts">
	import { resolve } from '$app/paths';
	import type { PullRequest, RepoSection } from '@geordi/protocol';
	import Button from '@geordi/ui/Button.svelte';
	import Changes from '@geordi/ui/Changes.svelte';
	import Loading from '@geordi/ui/Loading.svelte';
	import PullRequestPane from '@geordi/ui/PullRequestPane.svelte';
	import Markdown from '../Markdown.svelte';
	import Select from '#lib/ui/Select.svelte';
	import Notice from '#lib/ui/Notice.svelte';
	import type { DiffScope } from './DiffWindow.svelte';
	import { changesProps, type Comparison } from './comparison.ts';
	import {
		keyOf,
		pendingScopes,
		scopeTitle,
		type TeamItem,
		type Work,
		type Chat
	} from './team-work.ts';

	export type LoadThread = (args: { id: string; kind: 'pull'; number: string }) => {
		current?: { pull?: { summary: PullRequest } } | { problem: string };
		error?: { message: string } | null;
	};
	let {
		chat,
		repoId,
		item,
		scope,
		work,
		comparison,
		sections,
		activePath,
		loadThread,
		openWork,
		openDiff,
		changes = $bindable(),
		view = $bindable(),
		folds = $bindable()
	}: {
		chat: Chat;
		repoId: string;
		item: TeamItem;
		scope?: DiffScope;
		work: Work;
		comparison: Comparison;
		sections?: RepoSection[];
		activePath?: string;
		loadThread: LoadThread;
		openWork: (item?: TeamItem, scope?: DiffScope) => void;
		openDiff: (path?: string) => void;
		changes: boolean;
		view: 'list' | 'tree';
		folds: { sections: string[]; dirs: string[] };
	} = $props();

	const number = $derived('number' in item ? item.number : undefined);
	// A PR shared as a link may have no checkout or standing in this team.
	const known = $derived(number ? chat.pullDetails[number] : undefined);
	const thread = $derived(
		number && !known ? loadThread({ id: repoId, number, kind: 'pull' }) : undefined
	);
	const result = $derived(thread?.current);
	const pull = $derived(known ?? (result && 'pull' in result ? result.pull?.summary : undefined));
	const problem = $derived(result && 'problem' in result ? result.problem : thread?.error?.message);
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
		changes = true;
	}
</script>

{#snippet repositoryLink()}
	{#if number}
		<Button
			variant="ghost"
			size="sm"
			icon="icon-[lucide--arrow-up-right]"
			label={'Open #' + number + ' in repository'}
			title="Open pull request in repository"
			href={resolve('/repos/[id]/[kind=thread]/[number]', { id: repoId, kind: 'pulls', number })}
		/>
	{/if}
{/snippet}

{#snippet review()}
	<div class="flex items-center justify-between gap-1">
		<Button variant="ghost" icon="icon-[lucide--file-diff]" onclick={() => (changes = true)}>
			Review changes
		</Button>
		{@render repositoryLink()}
	</div>
{/snippet}

{#if number && !changes}
	{#if pull}
		{#if pull.title !== item.title}
			<h3 class="px-2 pt-2 heading wrap-anywhere">{pull.title}</h3>
		{/if}
		<PullRequestPane {pull} inline actions={review}>
			{#snippet description(text: string)}<Markdown {text} />{/snippet}
		</PullRequestPane>
	{:else if problem || result}
		<div class="space-y-2 p-2">
			<Notice>{problem ?? 'Pull request details are unavailable.'}</Notice>
			{@render review()}
		</div>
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
	{#snippet picker()}
		<Select
			label="Changes to show"
			options={scopes}
			bind:value={() => scopeKey(item, scope), switchScope}
		/>
	{/snippet}
	{#if comparison.warning}<div class="px-3"><Notice>{comparison.warning}</Notice></div>{/if}
	<Changes
		scope={scopes.length > 1 ? picker : undefined}
		{...changesProps(comparison, pull?.base ?? comparison.target)}
		{activePath}
		onopen={openDiff}
		onopencombined={() => openDiff()}
		bind:view
		bind:folds
		{sections}
	/>
{/if}
