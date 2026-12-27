<script lang="ts">
	import { copyText } from '#lib/copy-conversation.ts';
	import { untrack } from 'svelte';
	import { resolve } from '$app/paths';
	import Loading from '@geordi/ui/Loading.svelte';
	import Notice from '#lib/ui/Notice.svelte';
	import { follow } from '#lib/live.svelte.ts';
	import type { WorkspaceLive } from '#lib/server/views.ts';

	import { subagentBlocks, subagents } from '#lib/transcript.ts';
	import { stopTask } from '../../../routes/workspaces.remote';
	import Conversation from './Conversation.svelte';
	import MessageView from './MessageView.svelte';
	import type { ThreadTarget } from './TeamThread.svelte';
	import { isWorking, sessionId, type Member } from './team-work.ts';

	import { teamFiles, hasTeamFiles } from './file-links.svelte.ts';
	import { setChangedFiles } from '#lib/changedFiles.ts';
	const navigation = hasTeamFiles() ? teamFiles() : undefined;
	let {
		onrun,
		member,
		standalone,
		inspect,
		target
	}: (
		| { member: Member; standalone?: never; inspect: (key: string) => boolean }
		| { standalone: WorkspaceLive; member?: never; inspect?: never }
	) & {
		onrun?: (command: string) => void;
		target?: ThreadTarget;
	} = $props();
	const tree = untrack(() => member?.worktreeId);
	if (navigation && tree) setChangedFiles(navigation.links(tree));
	// An individually restored session already has its own live transcript.
	const live = follow<WorkspaceLive>(
		'workspace',
		() => member && (member.archived ? sessionId(member) : member.worktreeId)
	);
	const workspace = $derived(standalone ?? live.current);
	const id = $derived(member ? sessionId(member) : standalone!.id);
	const name = $derived(member ? member.name : (standalone!.team?.name ?? standalone!.title));
	// A session outside a team has a title, but no face of its own.
	const face = $derived(member?.name ?? standalone?.team?.name);
	const working = $derived(
		member ? isWorking(member) : standalone!.status === 'running' && !standalone!.asking
	);
	const agent = $derived(
		workspace?.id === id ? workspace : workspace?.aides.find((a) => a.id === id)
	);
	let childId = $derived(target?.child);
	let questionTarget = $state<{ id: string; done(): void }>();
	export function revealQuestion() {
		const question = agent?.transcript.find(
			(item) =>
				item.kind === 'question' && item.open && item.route !== 'parent' && item.blocking !== false
		);
		if (question?.kind !== 'question') return;
		childId = undefined;
		questionTarget = { id: question.id, done: () => (questionTarget = undefined) };
	}
	export function revealConversation() {
		childId = undefined;
	}
	/** Whether a subagent's conversation shows in place of the agent's own. */
	export function nested() {
		return !!child;
	}
	/** Whether a question of a session shows here: its own, or one passed on to it. */
	export function asks(session: string, question: string) {
		if (!agent || child) return false;
		return session === id
			? agent.transcript.some((item) => item.kind === 'question' && item.id === question)
			: agent.forwardedQuestions.some((q) => q.workspaceId === session && q.id === question);
	}
	const reviewer = $derived.by(() => {
		if (!agent || !childId) return;
		for (const entry of subagents(agent.transcript)) if (entry.child.id === childId) return entry;
	});
	const child = $derived(reviewer?.child);

	export function markdown() {
		if (!agent || !workspace || live.error) return null;
		if (child)
			return copyText({
				title: child.title || 'Subagent',
				speaker: child.title || 'Subagent',
				transcript: child.items,
				parent: reviewer?.parent ? reviewer.parent.title || 'Subagent' : name,
				running: child.state === 'running' || child.state === 'waiting'
			});
		return copyText({
			title: name + ' · ' + agent.title,
			speaker: name,
			teamMember: true,
			transcript: agent.transcript,
			senders: workspace.senders,
			running: agent.status === 'running'
		});
	}
</script>

{#if live.error || (workspace && !agent)}
	<div class="px-2"><Notice>{live.error?.message ?? 'Activity unavailable'}</Notice></div>
{:else if workspace && agent}
	{#if child}
		<MessageView
			blocks={subagentBlocks(child)}
			{onrun}
			agent={agent.agent}
			running={child.state === 'running' || child.state === 'waiting'}
			parentAgent={{
				name: reviewer?.parent ? reviewer.parent.title || 'Subagent' : name,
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
			{questionTarget}
			onopenturn={navigation ? (changes) => navigation.turn(id, changes) : undefined}
			withComposer={workspace.chat?.legacy ? workspace.id !== id : agent.team?.root !== id}
			threadTarget={target?.input !== undefined ? { input: target.input } : undefined}
			workspace={agent}
			member={face ? { name: face, working } : undefined}
			senders={{ ...workspace.senders, [workspace.id]: workspace.title }}
			{onrun}
			onmessagesupervisor={(event, supervisor) => {
				if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button)
					return;
				if (inspect?.(supervisor.id)) event.preventDefault();
			}}
			onopensubagent={(id) => (childId = id)}
		/>
	{/if}
{:else}<Loading label="Loading conversation…" />{/if}
