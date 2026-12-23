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
	import { keyOf, type Chat, type TeamRoster } from './team-work.ts';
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
		runs: Record<string, TeamRun | undefined>;
		links: WorkLinks;
		inspect: (event: MouseEvent, key: string) => void;
		closeTerminal: (tree: string, name: string) => void;
		showTerminal: (tree: string, name: string) => void;
		terminalTabs: ReadonlyMap<string, { name: string; label: string; active: boolean }[]>;
		newTerminal: (tree: string) => void;
		repoId: string;
	} = $props();

	const storageKey = 'geordi:outline:' + untrack(() => id);
	// Older arrays recorded closed members, worktrees and PRs. Those rows now
	// start closed, so don't interpret those entries as requests to expand them.
	const saved = persisted<string[] | { overrides: string[] }>(storageKey, { overrides: [] });
	const overrides = $derived(
		Array.isArray(saved.current)
			? saved.current.filter((key) => !/^(member|tree|pull):/.test(key))
			: saved.current.overrides
	);
	const folds = rowFolds(
		{
			get current() {
				return overrides;
			},
			set current(next: string[]) {
				saved.current = { overrides: next };
			}
		},
		(key) => !key.includes(':')
	);
	const { history: pulls, checkouts, extras } = $derived(roster); // Keep explicit creation reports visible while upstream is unavailable. A URL in prose may only be a reference.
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
{#snippet history()}
	{#each pulls as pull (keyOf(pull))}
		<OutlinePull {pull} {roster} {repoId} {...review} />
	{/each}
	{#each reports as url (url)}
		<!-- eslint-disable svelte/no-navigation-without-resolve -- external creation report -->
		<a
			class="item flex items-center gap-2 px-2 text-muted"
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

<style>
	:global(.workspace-outline .disclosure-chevron) {
		color: var(--color-faint);
	}

	:global(.workspace-outline .item:has(> [role='alert'])) {
		height: auto;
		min-height: calc(var(--spacing) * 8);
	}
	:global(.workspace-outline .item > [role='alert']) {
		flex-basis: 100%;
	}
	/* Branch labels use a smaller font, but every node has the same hit area. */
	:global(.workspace-outline .item) {
		height: calc(var(--spacing) * 8);
		padding-block: 0;
	}

	/* Keep shared task and file rows at the same size as the rest of Outline. */
	:global(.workspace-outline :is(.item, .text-sm, .text-xs, .code-dense, .code)) {
		font-size: inherit;
	}
	:global(.workspace-outline :is(.outline-branch, .outline-action)) {
		font-size: var(--text-xs);
	}
</style>
