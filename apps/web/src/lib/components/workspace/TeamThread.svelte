<script module lang="ts">
	import { follow } from '#lib/live.svelte.ts';
	import type { WorkspaceLive } from '#lib/server/views.ts';
	import type { Pill } from '@geordi/ui/pills';
	import type { Workspace } from '#lib/server/workspaces.ts';
	import type { Chat, Member } from './team-work.ts';

	export type ThreadTarget = { input: number; child?: string };
	type ThreadSession = Pick<Workspace, 'id' | 'transcript' | 'queuedTeam' | 'queuedPills'> &
		Partial<Pick<Workspace, 'attachments' | 'queue'>>;
	export type WatchThread = (key: () => string | undefined) => {
		current?: ThreadSession & {
			worktree?: { path: string } | null;
			aides: ThreadSession[];
		};
		error?: { message: string } | null;
	};
	const watchWorkspace: WatchThread = (key) => follow<WorkspaceLive>('workspace', key);
</script>

<script lang="ts">
	import { resolve } from '$app/paths';
	import { onMount, untrack, tick, type ComponentProps } from 'svelte';
	import { prefersReducedMotion } from 'svelte/motion';
	import { fly } from 'svelte/transition';
	import PaneTabs from '@geordi/ui/PaneTabs.svelte';
	import Markdown from '../Markdown.svelte';
	import MessageImages from '../MessageImages.svelte';
	import Button from '@geordi/ui/Button.svelte';
	import Loading from '@geordi/ui/Loading.svelte';
	import Spinner from '@geordi/ui/Spinner.svelte';
	import { duration } from '#lib/format.ts';
	import { threadExchanges } from '#lib/transcript.ts';
	import type { TeamThread } from '#lib/server/team-threads.ts';
	import QuestionCard from '../QuestionCard.svelte';
	import type TeamMessages from './TeamMessages.svelte';
	import TeamThreadComposer, { type ThreadActions } from './TeamThreadComposer.svelte';
	import AgentPart from './AgentPart.svelte';
	import TeamAvatar from './TeamAvatar.svelte';

	let {
		thread,
		session,
		chat,
		actions,
		onanswer,
		inspect,
		watch = watchWorkspace,
		onclose
	}: {
		thread: TeamThread;
		session: Member;
		chat: Chat;
		actions?: ThreadActions;
		onanswer: ComponentProps<typeof TeamMessages>['onanswer'];
		inspect?: (key: string, target: ThreadTarget) => void;
		watch?: WatchThread;
		onclose: () => void;
	} = $props();

	const prefix = $props.id();
	let pane: HTMLDialogElement;
	onMount(() => pane.focus({ preventScroll: true }));
	function post(seq?: number) {
		if (seq === undefined) return;
		return chat.posts.find((p) => p.seq === seq) ?? chat.handoffs?.find((p) => p.seq === seq);
	}
	const request = $derived(post(thread.post));
	const reply = $derived(post(thread.reply));
	const author = $derived(
		request?.author
			? (chat.members.find((m) => m.id === request?.author)?.name ?? 'Former member')
			: 'You'
	);
	const working = $derived(thread.took === undefined);
	const live = untrack(() => watch(() => session.worktreeId));
	const workspace = $derived(live.current);
	const agent = $derived(
		workspace?.id === thread.session
			? workspace
			: workspace?.aides.find((a) => a.id === thread.session)
	);
	const exchanges = $derived(agent && threadExchanges(agent.transcript, thread.input, reply?.text));
	const queued = $derived(
		agent?.queuedTeam?.flatMap((q, index) =>
			q.threadInput === thread.input
				? [
						{
							index,
							text: agent?.queue?.[index] ?? '',
							images: agent?.attachments?.queue[index] ?? [],
							pills: agent?.queuedPills?.[index]
						}
					]
				: []
		) ?? []
	);
	let feed: HTMLElement;
	let followReplies = false;
	function toLatest() {
		followReplies = true;
		void tick().then(() => {
			if (feed && followReplies) feed.scrollTop = feed.scrollHeight;
		});
	}
	$effect(() => {
		void exchanges;
		void queued;
		if (followReplies) toLatest();
	});
	function show(child?: string) {
		inspect?.(thread.session, { input: thread.input, child });
	}
</script>

<svelte:window
	onkeydown={(event) => {
		if (
			event.key === 'Escape' &&
			!event.defaultPrevented &&
			(document.activeElement === document.body ||
				document.activeElement?.closest('dialog') === pane)
		) {
			event.preventDefault();
			onclose();
		}
	}}
/>

<!-- Only the conversation is covered. Work stays usable beside it. -->
<div class="@container absolute inset-0 z-10 overflow-hidden rounded-card">
	<button
		class="absolute inset-0 bg-frame/60"
		tabindex="-1"
		aria-label="Dismiss thread"
		onclick={onclose}
	></button>
	<dialog
		bind:this={pane}
		open
		aria-label={session.name + ' thread'}
		tabindex="-1"
		class="absolute inset-y-0 right-0 left-auto m-0 flex h-full w-full max-w-2xl flex-col sheet p-0 text-ink shadow-card-float outline-none @xl:w-4/5"
		in:fly={{ x: 40, duration: prefersReducedMotion.current ? 0 : 160 }}
	>
		<PaneTabs {prefix} tabs={['thread']} current="thread">
			{#snippet tab()}
				<span class="icon-[lucide--messages-square] size-4 shrink-0"></span>Thread
			{/snippet}
			{#snippet actions()}
				{#if inspect}
					<Button
						size="sm"
						variant="ghost"
						icon="icon-[lucide--arrow-up-right]"
						onclick={() => show()}
					>
						Open conversation
					</Button>
				{/if}
				<Button
					size="sm"
					variant="ghost"
					icon="icon-[lucide--x]"
					label="Close thread"
					onclick={onclose}
				/>
			{/snippet}
		</PaneTabs>
		<div
			role="tabpanel"
			id="{prefix}-panel-0"
			aria-labelledby="{prefix}-tab-0"
			class="scroller space-y-6 p-4 @xl:p-6"
			bind:this={feed}
			onscroll={() => (followReplies = feed.scrollHeight - feed.scrollTop - feed.clientHeight < 60)}
		>
			{#snippet message(
				name: string | null,
				at: string,
				text: string,
				images?: string[],
				pills?: Pill[]
			)}
				<article class="flex items-start gap-3">
					{#if name}
						<TeamAvatar {name} compact />
					{:else}
						<span
							aria-hidden="true"
							class="grid size-6 shrink-0 place-items-center rounded-control bg-bubble text-muted"
						>
							<span class="icon-[lucide--user-round] size-4"></span>
						</span>
					{/if}
					<div class="min-w-0 flex-1">
						<header class="mb-1 flex min-h-6 items-center gap-2 text-sm">
							<strong class="font-semibold">{name ?? 'You'}</strong>
							<time class="text-xs text-muted" datetime={at}>
								{new Date(at).toLocaleTimeString(undefined, {
									hour: '2-digit',
									minute: '2-digit'
								})}
							</time>
						</header>
						<Markdown {text} {pills} preserveLineBreaks={!name} />
						<MessageImages {images} />
					</div>
				</article>
			{/snippet}
			{#if request}
				{@render message(request.author ? author : null, request.at, request.text, request.images)}
			{/if}
			{#if live.error || (workspace && !exchanges?.length)}
				<p class="text-sm text-muted">Activity unavailable</p>
			{:else if !exchanges}
				<Loading label="Loading activity…" />
			{:else}
				{#each exchanges as exchange, i (exchange.request.teamInput)}
					{@const latest = i === exchanges.length - 1}
					{@const active = working && latest}
					{@const parts = exchange.parts}
					{#if !exchange.root}
						{@const sent = exchange.request}
						{@render message(null, sent.at, sent.text, sent.images, sent.pills)}
					{/if}
					{#if parts.length || (exchange.root && reply) || latest}
						<article class="flex items-start gap-3">
							<TeamAvatar name={session.name} compact working={active && !session.asking} />
							<div class="min-w-0 flex-1 space-y-2">
								<header class="flex min-h-6 flex-wrap items-center gap-x-2 text-xs text-muted">
									<strong class="text-sm font-semibold text-ink">{session.name}</strong>
									{#if exchange.root && session.branch}
										<span class="truncate code-dense" title={session.branch}>{session.branch}</span>
									{/if}
									{#if active}
										{#if session.asking}Waiting{:else}<Spinner label="Working" />{/if}
									{:else if latest && thread.outcome}
										<span class:text-danger={thread.outcome === 'failed'}>
											{thread.outcome === 'failed' ? 'Failed' : 'Stopped'}
										</span>
									{:else if latest && thread.took !== undefined}
										<span class="tabular-nums">{duration(thread.took)}</span>
									{/if}
								</header>

								{#each parts as part, index (index)}
									{#if part.kind === 'question'}
										<QuestionCard
											questions={part.questions}
											answers={part.answers}
											open={part.open}
											delivery={part.delivery}
											blocking={part.blocking}
											onanswer={(answers) => onanswer(thread.session, part.id, answers)}
										/>
									{:else}
										<AgentPart
											{part}
											cwd={workspace?.worktree?.path}
											pictures={resolve('/workspaces/[id]/picture', { id: thread.session }) +
												'?at=' +
												exchange.request.teamInput +
												'.' +
												index}
											live={active && index === parts.length - 1}
											onopensubagent={inspect ? show : undefined}
										/>
									{/if}
								{:else}
									{#if active && !(exchange.root && reply)}
										<p class="text-sm text-muted">Waiting for activity…</p>
									{/if}
								{/each}
								{#if exchange.root && reply}
									<Markdown text={reply.text} />
									<MessageImages images={reply.images} />
								{/if}
							</div>
						</article>
					{/if}
				{/each}
			{/if}
			{#each queued as item (item.index)}
				<div class="ml-auto message ring-1 ring-line">
					<div class="flex items-center justify-between">
						<p class="label">Queued</p>
						<Button
							variant="ghost"
							size="sm"
							icon="icon-[lucide--x]"
							label="Don't send this"
							onclick={() =>
								actions?.remove({
									workspaceId: thread.session,
									index: item.index,
									text: item.text,
									images: item.images
								})}
						/>
					</div>
					{#if item.text}<Markdown
							text={item.text}
							pills={item.pills}
							preserveLineBreaks
							dimmed
						/>{/if}
					<MessageImages images={item.images} />
				</div>
			{/each}
		</div>
		{#if actions && !session.archived && exchanges?.length && !live.error}
			<TeamThreadComposer {thread} {session} {actions} posted={toLatest} />
		{/if}
	</dialog>
</div>
