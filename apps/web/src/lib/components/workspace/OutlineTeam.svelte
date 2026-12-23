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
	let {
		members,
		roster,
		id,
		inspect
	}: {
		members: Member[];
		roster: TeamRoster;
		id: string;
		inspect: (event: MouseEvent, key: string) => void;
	} = $props();
</script>

{#snippet activity()}
	<span class="ml-auto flex shrink-0 items-center"><Spinner /></span>
{/snippet}

{#each members as member (member.id)}
	{@const sessions = sessionsOf(member)}
	{@const key = 'member:' + member.id}
	<OutlineNode title={member.name} rowKey={key} class="h-full text-ink" indent="">
		{#snippet beforeTitle()}
			<span class="size-4 shrink-0 *:size-full">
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
				indent="pl-11 pr-1"
				class="font-mono text-xs"
				href={resolve(`/workspaces/[id]${activityQuery(m)}`, { id })}
				onclick={(event) => inspect(event, sessionId(m))}
			>
				{#snippet icon()}<span class="icon-[lucide--git-branch] size-4"></span>{/snippet}
				{#snippet summary()}{#if sessions.length > 1 && isWorking(m)}{@render activity()}{/if}{/snippet}
			</OutlineItem>
		{/each}
	</OutlineNode>
{/each}
