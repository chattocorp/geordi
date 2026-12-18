<script lang="ts">
	import { resolve } from '$app/paths';
	import Loading from '@geordi/ui/Loading.svelte';
	import Notice from '#lib/ui/Notice.svelte';
	import { follow } from '#lib/live.svelte.ts';
	import type { WorkspaceLive } from '#lib/server/views.ts';

	import { getConversationActivity } from './window-tools.svelte.ts';
	import { subagentBlocks, subagents } from '#lib/transcript.ts';
	import { stopTask } from '../../../routes/workspaces.remote';
	import Conversation from './Conversation.svelte';
	import MessageView from './MessageView.svelte';
	import type { ThreadTarget } from './TeamThread.svelte';
	import { sessionId, type Member } from './team-work.ts';

	let {
		onrun,
		member,
		inspect,
		target
	}: {
		onrun?: (command: string) => void;
		member: Member;
		target?: ThreadTarget;
		inspect: (key: string) => boolean;
	} = $props();
	// A member sharing a checkout has its own transcript, but uses the owner's shells.
	const activity = getConversationActivity();
	const live = follow<WorkspaceLive>('workspace', () => member.worktreeId);
	const workspace = $derived(live.current);
	const id = $derived(sessionId(member));
	const agent = $derived(
		workspace?.id === id ? workspace : workspace?.aides.find((a) => a.id === id)
	);
	let childId = $derived(target?.child);
	export function revealConversation() {
		childId = undefined;
	}
	const reviewer = $derived.by(() => {
		if (!agent || !childId) return;
		for (const entry of subagents(agent.transcript)) if (entry.child.id === childId) return entry;
	});
	const child = $derived(reviewer?.child);
</script>

{#if live.error || (workspace && !agent)}
	<div class="px-2"><Notice>{live.error?.message ?? 'Activity unavailable'}</Notice></div>
{:else if workspace && agent}
	{#if child}
		<MessageView
			blocks={subagentBlocks(child, activity.current)}
			{onrun}
			agent={agent.agent}
			running={child.state === 'running' || child.state === 'waiting'}
			parentAgent={{
				name: reviewer?.parent ? reviewer.parent.title || 'Subagent' : member.name,
				open: () => (childId = reviewer?.parent?.id)
			}}
			onstoptask={(stopId) => stopTask({ workspaceId: id, stopId })}
			background={agent.background?.filter((task) => task.session === child?.id)}
			cwd={workspace.worktree?.path}
			pictures={resolve('/workspaces/[id]/picture', { id })}
			onopensubagent={(id) => (childId = id)}
		/>
	{:else}
		<Conversation
			withComposer={agent.team?.root !== id}
			threadTarget={target?.input !== undefined ? { input: target.input } : undefined}
			workspace={agent}
			senders={{ ...workspace.senders, [workspace.id]: workspace.title }}
			{onrun}
			onmessagesupervisor={(event, supervisor) => {
				if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button)
					return;
				if (inspect(supervisor.id)) event.preventDefault();
			}}
			onopensubagent={(id) => (childId = id)}
		/>
	{/if}
{:else}<Loading label="Loading conversation…" />{/if}
