<script lang="ts">
	import { resolve } from '$app/paths';
	import { JOB_TERMINAL } from '@geordi/protocol';
	import Button from '@geordi/ui/Button.svelte';
	import Loading from '@geordi/ui/Loading.svelte';
	import Segmented from '@geordi/ui/Segmented.svelte';
	import Notice from '#lib/ui/Notice.svelte';
	import { follow } from '#lib/live.svelte.ts';
	import type { WorkspaceLive } from '#lib/server/views.ts';
	import type { SubagentItem, Workspace } from '#lib/server/workspaces.ts';
	import { subagentBlocks } from '#lib/transcript.ts';
	import { startTerminal, closeTerminal, stopTask } from '../../../routes/workspaces.remote';
	import Conversation from './Conversation.svelte';
	import Terminal from './Terminal.svelte';
	import MessageView from './MessageView.svelte';
	import { sessionId } from './team-work.ts';

	type Member = NonNullable<WorkspaceLive['chat']>['members'][number];
	let { member, inspect }: { member: Member; inspect: (key: string) => boolean } = $props();
	// A member sharing a checkout has its own transcript, but uses the owner's shells.
	const live = follow<WorkspaceLive>('workspace', () => member.worktreeId);
	const workspace = $derived(live.current);
	const id = $derived(sessionId(member));
	const agent = $derived(
		workspace?.id === id ? workspace : workspace?.aides.find((a) => a.id === id)
	);
	const canRun = $derived(workspace?.worktree && !workspace.archivedAt && !workspace.git?.missing);
	const currentShell = $derived(
		workspace?.terminals.findLast((t) => !t.startsWith(JOB_TERMINAL) && !(t in workspace.finished))
	);
	let opening = $state<{ name: string; start: Promise<unknown> }>();
	let showTerminal = $state(false);
	let failed = $state(false);
	let selected = $state<string>();
	const shell = $derived(
		opening?.name ?? (selected && workspace?.terminals.includes(selected) ? selected : undefined)
	);
	function openShell(initialCommand?: string) {
		if (!canRun || opening) return;
		showTerminal = true;
		failed = false;
		if (currentShell && !initialCommand) {
			selected = currentShell;
			return;
		}
		const name = Date.now().toString(36) + '-' + crypto.randomUUID().slice(0, 4);
		const start = startTerminal({
			workspaceId: member.worktreeId,
			terminal: name,
			cols: 80,
			rows: 24,
			initialCommand
		}).catch(() => {
			opening = undefined;
			failed = true;
		});
		selected = name;
		opening = { name, start };
	}
	$effect(() => {
		if (opening && workspace?.terminals.includes(opening.name)) opening = undefined;
	});
	let stack = $state<string[]>([]);
	export function revealConversation() {
		showTerminal = false;
		stack = [];
	}
	const child = $derived.by(() => {
		let items: (Workspace['transcript'][number] | SubagentItem['items'][number])[] =
			agent?.transcript ?? [];
		let current: SubagentItem | undefined;
		for (const id of stack) {
			current = items.find(
				(item): item is SubagentItem => item.kind === 'subagent' && item.id === id
			);
			if (!current) return;
			items = current.items;
		}
		return current;
	});
</script>

{#if live.error || (workspace && !agent)}
	<div class="px-2"><Notice>{live.error?.message ?? 'Activity unavailable'}</Notice></div>
{:else if workspace && agent}
	{#if canRun}
		<div class="flex items-center justify-between px-2 pb-2">
			<Segmented
				label="Agent view"
				size="sm"
				options={[
					{ value: 'conversation', label: 'Conversation' },
					{ value: 'terminal', label: 'Terminal', icon: 'icon-[lucide--square-terminal]' }
				]}
				bind:value={
					() => (showTerminal ? 'terminal' : 'conversation'),
					(view) => {
						if (view === 'terminal') openShell();
						else showTerminal = false;
					}
				}
			/>
			{#if showTerminal && shell && !opening}
				{@const terminal = shell}
				<Button
					variant="ghost"
					size="sm"
					icon="icon-[lucide--x]"
					label="Close terminal"
					onclick={() => {
						void closeTerminal({ workspaceId: member.worktreeId, terminal });
						showTerminal = false;
					}}
				/>
			{/if}
		</div>
	{/if}
	{#if showTerminal && canRun}
		{#if failed}
			<div class="px-2"><Notice>Could not open terminal.</Notice></div>
		{:else if shell}
			{#key shell}<Terminal
					workspaceId={member.worktreeId}
					terminal={shell}
					start={opening?.start}
					autofocus
				/>{/key}
		{:else}<p class="empty">Terminal closed</p>{/if}
	{:else if child}
		<MessageView
			blocks={subagentBlocks(child)}
			onrun={canRun ? openShell : undefined}
			agent={agent.agent}
			running={child.state === 'running' || child.state === 'waiting'}
			parentAgent={{ name: member.name, open: () => stack.pop() }}
			onstoptask={(stopId) => stopTask({ workspaceId: id, stopId })}
			background={agent.background?.filter((task) => task.session === child?.id)}
			cwd={workspace.worktree?.path}
			pictures={resolve('/workspaces/[id]/picture', { id })}
			onopensubagent={(id) => stack.push(id)}
		/>
	{:else}
		<Conversation
			workspace={agent}
			senders={{ ...workspace.senders, [workspace.id]: workspace.title }}
			onrun={canRun ? openShell : undefined}
			onmessagesupervisor={(event, supervisor) => {
				if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button)
					return;
				if (inspect(supervisor.id)) event.preventDefault();
			}}
			onopensubagent={(id) => (stack = [id])}
		/>
	{/if}
{:else}<Loading label="Loading conversation…" />{/if}
