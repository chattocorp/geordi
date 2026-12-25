<script lang="ts">
	import OutlineItem from '@geordi/ui/OutlineItem.svelte';
	import Spinner from '@geordi/ui/Spinner.svelte';
	import TeamAvatar from './TeamAvatar.svelte';
	import {
		activityQuery,
		isWorking,
		sessionId,
		sessionsOf,
		type Member,
		type TeamRoster
	} from './team-work.ts';
	import OutlineNode from '@geordi/ui/OutlineNode.svelte';
	import { resolve } from '$app/paths';
	import { createAttachmentKey } from 'svelte/attachments';
	import { contextMenu } from '#lib/ui/menu.svelte.ts';
	let {
		roster,
		id,
		inspect,
		inspected,
		removeMember
	}: {
		roster: TeamRoster;
		id: string;
		inspect: (event: MouseEvent, key: string) => void;
		/** The session whose conversation is open. */
		inspected?: string;
		removeMember?: (member: string) => void;
	} = $props();
	// The lead stays, and so does who works in another repository: they are not on the team.
	function menuFor(member: Member) {
		if (!removeMember || member.id === id || member.archived || member.repoId) return;
		return {
			[createAttachmentKey()]: contextMenu(() => [
				{
					label: 'Remove from team',
					icon: 'icon-[lucide--user-minus]',
					onselect: () => removeMember(member.id)
				}
			])
		};
	}
</script>

{#snippet activity()}
	<span class="ml-auto flex shrink-0 items-center"><Spinner /></span>
{/snippet}

{#each roster.members.values() as member (member.id)}
	{@const sessions = sessionsOf(member)}
	{@const key = 'member:' + member.id}
	<OutlineNode
		title={member.name}
		rowKey={key}
		count={sessions.length}
		class="h-full text-ink"
		row={menuFor(member)}
	>
		{#snippet beforeTitle()}
			<span class="mr-1 size-4 shrink-0 *:size-full">
				<TeamAvatar name={member.name} compact working={sessions.some(isWorking)} />
			</span>
		{/snippet}
		{#snippet summary()}
			{#if sessions.some((m) => m.asking)}<span class="ml-auto item-meta text-accent-ink">
					Needs input
				</span>
			{:else if sessions.some(isWorking)}{@render activity()}{/if}
		{/snippet}

		{#each sessions as m (sessionId(m))}
			<OutlineItem
				label={roster.sessionLabel(m)}
				title={roster.sessionLabel(m)}
				class="font-mono text-xs"
				href={resolve(`/workspaces/[id]${activityQuery(m)}`, { id })}
				onclick={(event) => inspect(event, sessionId(m))}
				current={sessionId(m) === inspected}
			>
				{#snippet icon()}<span class="icon-[lucide--git-branch] size-4"></span>{/snippet}
				{#snippet summary()}{#if sessions.length > 1 && isWorking(m)}{@render activity()}{/if}{/snippet}
			</OutlineItem>
		{/each}
	</OutlineNode>
{/each}
