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
	import { SvelteSet } from 'svelte/reactivity';
	import { persisted, rowFolds } from '@geordi/ui/persisted';
	import { webUrl } from '#lib/url.ts';
	import type { WorkLinks } from '#lib/workspace-links.ts';
	import type TeamRun from './TeamRun.svelte';
	import { untrack, type Snippet } from 'svelte';
	import { keyOf, type Chat, type Work, type TeamRoster } from './team-work.ts';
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
		repoId,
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
		repoId: string;
	} = $props();

	const storageKey = 'geordi:outline:' + untrack(() => id) + ':v1';
	const folds = rowFolds(
		persisted<string[]>(storageKey + ':folds', []),
		(key) => !key.includes(':')
	);
	const { history: pulls, checkouts, extras } = $derived(roster);
	// Keep explicit creation reports visible while upstream is unavailable. A URL in prose may only be a reference.
	const reports = $derived.by(() => {
		const urls = new SvelteSet<string>();
		for (const post of chat.posts) {
			if (!post.author) continue;
			for (const url of post.createdPulls ?? []) {
				if (webUrl(url) && !links.pull(url))
					urls.add(url.replace(/[?#].*$/, '').replace(/\/+$/, ''));
			}
		}
		return [...urls];
	});
</script>

{#snippet group(title: string, count: number, children: Snippet)}
	<section aria-label={title}>
		<OutlineNode {title} rowKey={title} {count} class="h-full font-semibold text-ink" indent="pl-3">
			{@render children()}
			{#if !count}<p class="px-5 py-1 text-muted">None yet</p>{/if}
		</OutlineNode>
	</section>
{/snippet}
{#snippet team()}
	<OutlineTeam {roster} {id} {inspect} />
{/snippet}
{#snippet trees()}
	{#each checkouts as checkout (checkout.tree)}
		<OutlineWorktree
			{checkout}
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
	{@const siblings = pullsByBase.get(base) ?? []}
	{#each siblings as pull, index (keyOf(pull))}
		{@const hasChildren = pullsByBase.has(keyOf(pull))}
		<div class:relative={!!base} class:pl-7={!!base}>
			{#if base}
				<span
					aria-hidden="true"
					class="pointer-events-none absolute start-4 top-0 h-4 w-3 rounded-es-control border-s border-b border-faint dark:border-line"
				></span>
				{#if index < siblings.length - 1}
					<span
						aria-hidden="true"
						class="pointer-events-none absolute inset-y-0 start-4 border-s border-faint dark:border-line"
					></span>
				{/if}
			{/if}
			<div class:relative={hasChildren}>
				{#if hasChildren}
					<span
						aria-hidden="true"
						class="pointer-events-none absolute start-4 top-8 bottom-0 border-s border-faint dark:border-line"
					></span>
				{/if}
				<OutlinePull {pull} {base} {roster} {repoId} {...review} />
			</div>
			<!-- Stack children stay visible when the parent folds its review details. -->
			{#if hasChildren}{@render stack(keyOf(pull))}{/if}
		</div>
	{/each}
{/snippet}
{#snippet history()}
	{@render stack()}
	{#each reports as url (url)}
		<!-- eslint-disable svelte/no-navigation-without-resolve -- external creation report -->
		<a
			class="outline-row item flex items-center gap-2 px-2 text-muted"
			href={url}
			title={url}
			target="_blank"
			rel="noreferrer"
		>
			<span class="icon-[lucide--external-link] size-4 shrink-0"></span><span class="truncate">
				{new URL(url).pathname.slice(1)}
			</span>
		</a>
	{/each}
{/snippet}
<Outline
	{folds}
	{storageKey}
	class="workspace-outline flex min-h-0 flex-1 flex-col gap-3 px-2 pb-2 text-base"
>
	{@render group('Team', chat.members.length, team)}

	{@render group('Worktrees', checkouts.length + extras.length, trees)}

	{@render group('Pull Requests', pulls.length + reports.length, history)}
</Outline>
