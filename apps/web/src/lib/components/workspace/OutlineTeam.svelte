<script lang="ts">
	import Spinner from '@geordi/ui/Spinner.svelte';
	import TeamAvatar from './TeamAvatar.svelte';
	import { activityQuery, isWorking, sessionId, sessionsOf, type TeamRoster } from './team-work.ts';
	import OutlineNode from '@geordi/ui/OutlineNode.svelte';
	import { useOutline } from '@geordi/ui/outline';
	import { resolve } from '$app/paths';
	let {
		roster,
		id,
		inspect
	}: { roster: TeamRoster; id: string; inspect: (event: MouseEvent, key: string) => void } =
		$props();
	const { nodeId, active } = useOutline();
	const members = $derived([...roster.members.values()]);
</script>

{#snippet activity()}
	<span class="ml-auto flex shrink-0 items-center"><Spinner /></span>
{/snippet}

{#each members as member (member.id)}
	{@const sessions = sessionsOf(member)}
	{@const key = 'member:' + member.id}
	<OutlineNode
		title={member.name}
		rowKey={key}
		count={sessions.length}
		class="h-full text-ink"
		indent=""
	>
		{#snippet beforeTitle()}
			<span class="size-4 shrink-0 *:size-full">
				<TeamAvatar name={member.name} compact working={sessions.some(isWorking)} />
			</span>
		{/snippet}
		{#snippet summary()}
			{#if sessions.some((m) => m.asking)}<span class="ml-auto text-accent-ink"> Needs input </span>
			{:else if sessions.some(isWorking)}{@render activity()}{/if}
		{/snippet}

		{#each sessions as m (sessionId(m))}
			<a
				id={nodeId('session:' + sessionId(m))}
				class={[
					'item flex items-center gap-1 pr-1 pl-12 text-muted focus:item-active',
					active('session:' + sessionId(m)) && 'item-active'
				]}
				href={resolve(`/workspaces/[id]${activityQuery(m)}`, { id })}
				onclick={(event) => inspect(event, sessionId(m))}
			>
				<span class="icon-[lucide--git-branch] size-4 shrink-0"></span>
				<span class="outline-branch truncate font-mono" title={roster.sessionLabel(m)}>
					{roster.sessionLabel(m)}
				</span>
				{#if sessions.length > 1 && isWorking(m)}{@render activity()}{/if}
			</a>
		{/each}
	</OutlineNode>
{/each}
