<script lang="ts">
	import type { TurnUsage } from '@geordi/protocol';
	import { tick } from 'svelte';
	import Markdown from '#lib/components/Markdown.svelte';
	import Button from '@geordi/ui/Button.svelte';
	import ConversationPage from './ConversationPage.svelte';
	import { problemOf } from '#lib/problem.ts';
	import type { WorkspaceLive } from '#lib/server/views.ts';
	import { toBlocks } from '#lib/transcript.ts';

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
		usage = workspace?.workspaceTokenUsage,
		scratchpad = workspace?.archivedScratchpad,
		restore,
		openThread = $bindable(),
		watchThread
	}: {
		id: string;
		title: string;
		repo?: string;
		chat?: Chat | null;
		usage?: TurnUsage;
		scratchpad?: string;
		workspace?: WorkspaceLive;
		restore: (id: string) => Promise<unknown>;
		/** The assignment whose thread is open. */
		openThread?: number;
		watchThread?: WatchThread;
	} = $props();
	let showNotes = $state(false);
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
	let trigger: HTMLButtonElement | undefined;
	const thread = $derived(chat?.threads?.find((t) => t.input === openThread));
	const session = $derived(thread && roster?.sessions.get(thread.session));
	let pane = $state<TeamThread>();
	const copy = conversationCopy(
		() => pane?.markdown() ?? null,
		() => 'Copy thread'
	);
	function close() {
		openThread = undefined;
		void tick().then(() => trigger?.focus({ preventScroll: true }));
	}
</script>

<ConversationPage
	{title}
	{repo}
	{usage}
	label={chat && !chat.legacy
		? 'Team tokens'
		: workspace?.worktreeId === id
			? 'Workspace tokens'
			: 'Conversation tokens'}
>
	{#if chat && roster}
		<TeamMessages
			{chat}
			{roster}
			{id}
			{workspace}
			transcript={workspace?.transcript}
			pending={false}
			onthread={(input, button) => {
				trigger = button;
				openThread = input;
			}}
		/>
	{:else if workspace}
		<MessageView
			{...workspaceMessages(workspace)}
			member={workspace.team && { name: workspace.team.name, working: false }}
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
		<div class="flex items-center gap-2">
			{#if scratchpad}
				<Button
					variant="ghost"
					icon="icon-[lucide--notebook-pen]"
					aria-expanded={showNotes}
					onclick={() => (showNotes = !showNotes)}
				>
					Scratchpad
				</Button>
			{/if}
			<Button icon="icon-[lucide--rotate-ccw]" {busy} onclick={resume}>Restore</Button>
		</div>
		{#if scratchpad && showNotes}
			<section
				aria-label="Scratchpad"
				class="max-h-64 w-full min-w-0 overflow-auto rounded-control bg-surface px-4 py-3 text-prose"
			>
				<Markdown text={scratchpad} />
			</section>
		{/if}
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
</ConversationPage>
