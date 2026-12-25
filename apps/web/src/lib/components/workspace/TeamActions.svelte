<script lang="ts">
	import TeamPullRibbon from './TeamPullRibbon.svelte';
	import TeamRestoreRibbon from './TeamRestoreRibbon.svelte';
	import TeamArchiveRibbon from './TeamArchiveRibbon.svelte';
	import { CLOSED, MERGED } from '@geordi/ui/actions';
	import type { watchPullActions as watchActions } from './review.svelte.ts';
	import type TeamRun from './TeamRun.svelte';
	import { checkout, isBusy, keyOf, type TeamRoster, type Pull } from './team-work.ts';

	let {
		leadId,
		roster,
		reported = [],
		runs,
		watchPullActions,
		continuePull,
		dismissPull,
		archiveTree,
		restoreTree,
		visible
	}: {
		leadId: string;
		roster: TeamRoster;
		reported?: Pull[];
		runs: Record<string, TeamRun | undefined>;
		watchPullActions?: typeof watchActions;
		continuePull?: (args: {
			worktreeId: string;
			branch: string;
			pullNumber: string;
			repoId?: string;
		}) => Promise<unknown>;
		/** Puts a finished pull request away. Its worktree stays. */
		dismissPull?: (pull: Pull) => Promise<unknown>;
		/** Archives a teammate's worktree with its sessions, if nothing is lost by it. */
		archiveTree?: (id: string) => Promise<unknown>;
		restoreTree?: (id: string) => Promise<unknown>;
		visible: boolean;
	} = $props();

	// By the key of the row they are on: a checkout's ID or a pull request's key.
	const ribbons = $state<Record<string, TeamPullRibbon | TeamRestoreRibbon | undefined>>({});
	const finished = $state<Record<string, TeamArchiveRibbon | undefined>>({});
	const missing = (tree: string) => !!runs[tree]?.live.current?.missing;
	/** The finished pull request whose Continue and Archive this checkout offers. */
	function endedOn(tree: string) {
		const pull = roster.linkedByTree.get(tree);
		return pull && pull.state !== 'open' && roster.treeFor(pull) === tree && !missing(tree)
			? keyOf(pull)
			: undefined;
	}
	/** What can be done from a row, if anything. */
	export function ribbonFor(key: string) {
		const ended = endedOn(key);
		if (ended) return finished[ended]?.content('tree');
		return ribbons[key]?.content() ?? finished[key]?.content('pull');
	}
	export function steps(key: string) {
		const ended = endedOn(key);
		if (ended) return finished[ended]?.steps('tree') ?? [];
		return ribbons[key]?.steps() ?? finished[key]?.steps('pull') ?? [];
	}
</script>

{#each roster.checkouts as { tree, local, agents } (tree)}
	{@const busy = agents.some(isBusy)}
	{#if missing(tree)}
		<TeamRestoreRibbon bind:this={ribbons[tree]} {tree} restore={busy ? undefined : restoreTree} />
	{:else if !endedOn(tree) && (local ? !local.pull : !roster.linkedByTree.has(tree))}
		{@const owner = roster.sessions.get(tree)!}
		<!-- Nothing to review and nobody at work. The lead's stays: archiving it would end the team. -->
		{@const idle = tree !== leadId && !local && !busy}
		<TeamPullRibbon
			bind:this={ribbons[tree]}
			archive={archiveTree && idle ? () => archiveTree(tree) : undefined}
			tree={local ?? checkout(owner, owner.title)}
			watch={watchPullActions}
			{visible}
		/>
	{/if}
{/each}

{#each roster.history as pull (keyOf(pull))}
	{#if pull.state === 'open'}
		{@const trees = roster.treesFor.get(keyOf(pull)) ?? []}
		<TeamPullRibbon
			bind:this={ribbons[keyOf(pull)]}
			{pull}
			tree={trees.length === 1 ? trees[0] : undefined}
			watch={watchPullActions}
			{visible}
		/>
	{/if}
{/each}

{#if dismissPull}
	{#each [...roster.finished, ...reported] as pull (keyOf(pull))}
		{@const tree = roster.treeFor(pull)}
		{@const local = tree ? runs[tree]?.live.current : undefined}
		{@const branch = local?.available ? local.branch : undefined}

		<TeamArchiveRibbon
			bind:this={finished[keyOf(pull)]}
			continuation={continuePull && tree && branch
				? {
						busy: !!roster.byTree.get(tree)?.some(isBusy),
						dirty: !!roster.localById.get(tree)?.uncommitted,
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
			dismiss={pull.archived ? undefined : () => dismissPull(pull)}
			archiveTree={archiveTree && tree && tree !== leadId ? () => archiveTree(tree) : undefined}
		/>
	{/each}
{/if}
