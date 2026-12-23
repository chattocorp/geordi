<script lang="ts">
	import TeamPullRibbon from './TeamPullRibbon.svelte';
	import TeamRestoreRibbon from './TeamRestoreRibbon.svelte';
	import TeamArchiveRibbon from './TeamArchiveRibbon.svelte';
	import { CLOSED, MERGED } from '@geordi/ui/actions';
	import type { watchPullActions as watchActions } from './review.svelte.ts';
	import type TeamRun from './TeamRun.svelte';
	import type { Work, WorkGroup, Pull, Tree } from './team-work.ts';

	let {
		leadId,
		runs,
		work,
		watchPullActions,
		continuePull,
		archivePull,
		archiveTree,
		restoreTree,
		visible,
		selectedKey
	}: {
		leadId: string;
		runs: Record<string, TeamRun | undefined>;
		work: Work;
		selectedKey?: string;
		watchPullActions?: typeof watchActions;
		continuePull?: (args: {
			worktreeId: string;
			branch: string;
			pullNumber: string;
			repoId?: string;
		}) => Promise<unknown>;
		/** Puts a finished pull request's card away; after a merge, with a worktree of its own. */
		archivePull?: (pull: Pull) => Promise<unknown>;
		/** Archives a teammate's worktree with its sessions, if nothing is lost by it. */
		archiveTree?: (id: string) => Promise<unknown>;
		restoreTree?: (id: string) => Promise<unknown>;
		visible: boolean;
	} = $props();

	// One live controller per stable card, shared by both views and the palette.
	type Ribbon = TeamPullRibbon | TeamArchiveRibbon | TeamRestoreRibbon;
	const ribbons = $state<Record<string, Ribbon | undefined>>({});
	const cards = $derived(new Map(work.cards.map((entry) => [entry.key, entry.card])));
	export function ribbonFor(key: string) {
		const card = cards.get(key);
		return card ? ribbons[card]?.content() : undefined;
	}
	export function steps(card: string) {
		return ribbons[card]?.steps() ?? [];
	}

	// A teammate's worktree with nothing to review and nobody at work. The lead's
	// stays: archiving it would end the team.
	function idle(entry: WorkGroup): entry is WorkGroup & { item: Tree } {
		const { item } = entry;
		return 'id' in item && item.id !== leadId && !entry.trees.length && !entry.active.length;
	}
</script>

{#each work.cards as entry (entry.card)}
	{#if !('checkout' in entry)}
		{@const missing = entry.worktreeIds.find((id) => runs[id]?.live.current?.missing)}
		{#if missing}
			<TeamRestoreRibbon
				bind:this={ribbons[entry.card]}
				tree={missing}
				restore={entry.active.some((agent) => agent.worktreeId === missing)
					? undefined
					: restoreTree}
			/>
		{:else if archivePull && 'number' in entry.item && entry.item.state !== 'open'}
			{@const pull = entry.item}
			{@const tree = pull.worktreeId}
			{@const local = tree ? runs[tree]?.live.current : undefined}
			{@const branch = local?.available ? local.branch : undefined}

			<TeamArchiveRibbon
				bind:this={ribbons[entry.card]}
				continuation={continuePull && tree && branch
					? {
							...work.continuation(tree),
							run: () =>
								continuePull({
									worktreeId: tree,
									branch,
									pullNumber: pull.number,
									repoId: pull.repoId
								})
						}
					: undefined}
				standing={pull.state === 'merged' ? MERGED : CLOSED}
				attached={!!tree}
				archive={() => archivePull(pull)}
			/>
		{:else if watchPullActions || (archiveTree && idle(entry))}
			{@const { item, trees } = entry}
			{@const pull = 'number' in item ? item : undefined}
			{@const idleTree = idle(entry) ? entry.item.id : undefined}
			<TeamPullRibbon
				bind:this={ribbons[entry.card]}
				{pull}
				archive={archiveTree && idleTree ? () => archiveTree(idleTree) : undefined}
				tree={'id' in item
					? item
					: item.state === 'open' && trees.length === 1
						? trees[0]
						: undefined}
				watch={watchPullActions}
				visible={visible || selectedKey === entry.key}
			/>
		{/if}
	{/if}
{/each}
