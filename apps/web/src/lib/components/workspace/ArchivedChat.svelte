<script lang="ts">
	import { tick } from 'svelte';
	import Button from '@geordi/ui/Button.svelte';
	import TitleBar from '@geordi/ui/TitleBar.svelte';
	import { problemOf } from '#lib/problem.ts';
	import type { WorkspaceLive } from '#lib/server/views.ts';
	import { toBlocks } from '#lib/transcript.ts';
	import WorkspaceHeading from './WorkspaceHeading.svelte';
	import TeamMessages from './TeamMessages.svelte';
	import MessageView, { workspaceMessages } from './MessageView.svelte';
	import TeamOverlay from './TeamOverlay.svelte';
	import TeamThread, { type WatchThread } from './TeamThread.svelte';
	import { teamRoster, type Chat } from './team-work.ts';
	import { conversationCopy } from './conversation-copy.svelte.ts';

	let {
		id,
		title,
		repo,
		chat,
		workspace,
		restore,
		watchThread
	}: {
		id: string;
		title: string;
		repo?: string;
		chat?: Chat | null;
		workspace?: WorkspaceLive;
		restore: (id: string) => Promise<unknown>;
		watchThread?: WatchThread;
	} = $props();
	let busy = $state(false);
	let problem = $state('');
	async function resume() {
		if (busy) return;
		busy = true;
		problem = '';
		try {
			await restore(id);
		} catch (error) {
			problem = problemOf(error, 'Could not restore the workspace');
			busy = false;
		}
	}
	const roster = $derived(chat && teamRoster(chat));
	const positions = new Map<number, number>();
	let selected = $state<{ input: number; trigger: HTMLButtonElement }>();
	const thread = $derived(chat?.threads?.find((t) => t.input === selected?.input));
	const session = $derived(thread && roster?.sessions.get(thread.session));
	let pane = $state<TeamThread>();
	const copy = conversationCopy(
		() => pane?.markdown() ?? null,
		() => 'Copy thread'
	);
	function close() {
		const trigger = selected?.trigger;
		selected = undefined;
		void tick().then(() => trigger?.focus({ preventScroll: true }));
	}
</script>

<svelte:head><title>{title} · Geordi</title></svelte:head>
<main class="flex h-below-bar min-w-0 flex-col overflow-hidden md:h-dvh">
	<TitleBar>
		<div class="min-w-0 flex-1">
			<WorkspaceHeading {title} />
			<p class="truncate text-xs text-muted">
				{repo ? repo + ' · ' : ''}Team Chat
			</p>
		</div>
	</TitleBar>
	<div class="relative mx-2 mb-2 flex min-h-0 flex-1 flex-col sheet">
		{#if chat && roster}
			<TeamMessages
				{chat}
				{roster}
				{id}
				{workspace}
				transcript={workspace?.transcript}
				pending={false}
				onthread={(input, trigger) => (selected = { input, trigger })}
			/>
		{:else if workspace}
			<MessageView
				{...workspaceMessages(workspace)}
				blocks={toBlocks(workspace.transcript)}
				senders={workspace.senders}
				showJump
			/>
		{/if}
		<div
			class="m-2 flex flex-wrap items-center justify-between gap-2 rounded-control bg-sunken px-3 py-2 text-sm text-muted"
		>
			<span class="flex items-center gap-2">
				<span class="icon-[lucide--archive] size-4"></span>This workspace is archived.
			</span>
			{#if problem}<span role="alert" class="text-danger">{problem}</span>{/if}
			<Button icon="icon-[lucide--rotate-ccw]" {busy} onclick={resume}>Restore</Button>
		</div>
		{#if chat && roster && thread && session}
			<TeamOverlay {copy} {roster} {session} {thread} onclose={close}>
				<TeamThread
					bind:this={pane}
					{positions}
					{roster}
					{thread}
					{session}
					{chat}
					watch={watchThread}
				/>
			</TeamOverlay>
		{/if}
	</div>
</main>
