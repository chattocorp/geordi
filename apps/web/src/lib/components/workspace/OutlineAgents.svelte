<script lang="ts">
	import Button from '@geordi/ui/Button.svelte';
	import OutlineItem from '@geordi/ui/OutlineItem.svelte';
	import OutlineNode from '@geordi/ui/OutlineNode.svelte';
	import TeamAvatar from '@geordi/ui/TeamAvatar.svelte';
	import { useOutline } from '@geordi/ui/outline';
	import { resolve } from '$app/paths';
	import { face } from './OutlineCrew.svelte';
	import {
		activityQuery,
		crewShown,
		isActive,
		isWorking,
		sessionId,
		type Member
	} from './team-work.ts';

	/**
	 * The agents of a worktree. Several share one row, folded at first, whose avatars lead to
	 * those who worked there. One agent is its own row: a fold would save nothing.
	 */
	let {
		rowKey,
		agents,
		id,
		inspect,
		inspected
	}: {
		rowKey: string;
		agents: Member[];
		/** The workspace of the chat. */
		id: string;
		inspect: (event: MouseEvent, session: string) => void;
		/** The session whose conversation is open. */
		inspected?: string;
	} = $props();
	const outline = useOutline();
	/** Fits the narrowest pane, also with larger touch targets. */
	const room = 5;
	const crew = $derived(crewShown(agents, room, inspected));

	const href = (session: Member) => resolve(`/workspaces/[id]${activityQuery(session)}`, { id });
	const nameOf = (session: Member) =>
		`${session.name} (${isWorking(session) ? 'working' : isActive(session) ? 'needs input' : 'idle'})`;
	function unfold() {
		outline.folds.setOpen(rowKey, true);
		// The button goes with the avatars, and must not take the focus with it.
		document.getElementById(outline.nodeId(rowKey))?.focus();
	}
</script>

{#snippet rows()}
	{#each agents as session (sessionId(session))}
		<OutlineItem
			label={session.name}
			href={href(session)}
			onclick={(event) => inspect(event, sessionId(session))}
			current={sessionId(session) === inspected}
		>
			{#snippet icon()}<span class="size-4 *:size-full">
					<TeamAvatar name={session.name} compact working={isWorking(session)} />
				</span>{/snippet}
		</OutlineItem>
	{/each}
{/snippet}

{#if agents.length > 1}
	<OutlineNode {rowKey} title="Agents" count={agents.length}>
		{#snippet actions()}
			{#if !outline.folds.isOpen(rowKey)}
				<div class="tools">
					{#each crew.shown as session (sessionId(session))}
						{@const current = sessionId(session) === inspected}
						<a
							href={href(session)}
							title={nameOf(session)}
							aria-label={nameOf(session)}
							aria-current={current || undefined}
							onclick={(event) => inspect(event, sessionId(session))}
							class={[
								'grid size-6 place-items-center rounded-control pointer-coarse:size-8',
								current ? 'bg-surface' : 'hover:bg-hover'
							]}
						>
							{@render face(session)}
						</a>
					{/each}
					{#if crew.more}
						<Button
							variant="ghost"
							size="xs"
							aria-label="Show {crew.more} more agents"
							title="Show all agents"
							onclick={unfold}
						>
							+{crew.more}
						</Button>
					{/if}
				</div>
			{/if}
		{/snippet}
		{@render rows()}
	</OutlineNode>
{:else}
	{@render rows()}
{/if}
