<script module lang="ts">
	import { follow } from '#lib/live.svelte.ts';
	import type { WorkspaceLive } from '#lib/server/views.ts';
	import type { Pill } from '@geordi/ui/pills';
	import type { Workspace } from '#lib/server/workspaces.ts';
	import type { Chat, Member, TeamRoster } from './team-work.ts';

	export type ThreadTarget = { input: number; child?: string } | { child: string; input?: never };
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
	import { copyThread } from './team-conversation.ts';
	import { resolve } from '$app/paths';
	import { untrack, type ComponentProps } from 'svelte';
	import Markdown from '../Markdown.svelte';
	import MessageImages from '../MessageImages.svelte';
	import Button from '@geordi/ui/Button.svelte';
	import Loading from '@geordi/ui/Loading.svelte';
	import Spinner from '@geordi/ui/Spinner.svelte';
	import { duration } from '#lib/format.ts';
	import { threadExchanges } from '#lib/transcript.ts';
	import { postPictures, THREAD_OUTCOMES } from './team-work.ts';
	import type { TeamThread } from '#lib/server/team-threads.ts';
	import QuestionCard from '../QuestionCard.svelte';
	import type TeamMessages from './TeamMessages.svelte';
	import TeamThreadComposer, { type ThreadActions } from './TeamThreadComposer.svelte';
	import AgentPart from './AgentPart.svelte';
	import TurnButton from './TurnButton.svelte';
	import TeamAvatar from '@geordi/ui/TeamAvatar.svelte';

	import { teamFiles, hasTeamFiles } from './file-links.svelte.ts';
	import { setChangedFiles } from '#lib/changedFiles.ts';
	const navigation = hasTeamFiles() ? teamFiles() : undefined;
	let {
		positions,
		thread,
		session,
		chat,
		roster,
		actions,
		onanswer,
		onrun,
		onopensubagent,
		watch = watchWorkspace
	}: {
		positions: Map<number, number>;
		thread: TeamThread;
		session: Member;
		chat: Chat;
		roster: TeamRoster;
		actions?: ThreadActions;
		onanswer?: ComponentProps<typeof TeamMessages>['onanswer'];
		onrun?: (command: string) => void;
		onopensubagent?: (child: string) => void;
		watch?: WatchThread;
	} = $props();
	if (navigation) setChangedFiles(navigation.links(untrack(() => session.worktreeId)));

	function post(seq?: number) {
		if (seq === undefined) return;
		return chat.posts.find((p) => p.seq === seq) ?? chat.handoffs?.find((p) => p.seq === seq);
	}
	const request = $derived(post(thread.post));
	const requestFiles = $derived.by(() => {
		if (!request?.author) return;
		const sender = roster.sessions.get(request.senderSession ?? request.author);
		return sender && (request.senderSession || !sender.sessions)
			? navigation?.links(sender.worktreeId)
			: null;
	});
	const replies = $derived(thread.replies?.map(post).filter((p) => p !== undefined) ?? []);
	const working = $derived(thread.took === undefined);
	const live = untrack(() => watch(() => (session.archived ? thread.session : session.worktreeId)));
	const workspace = $derived(live.current);
	const agent = $derived(
		workspace?.id === thread.session
			? workspace
			: workspace?.aides.find((a) => a.id === thread.session)
	);
	const exchanges = $derived(
		agent && threadExchanges(agent.transcript, thread.input, replies.at(-1)?.text)
	);
	/** Whether a question is on this thread. It can stay open after the assignment it came up in. */
	export function asks(question: string) {
		return !!exchanges?.some(({ parts }) =>
			parts.some((part) => part.kind === 'question' && part.id === question)
		);
	}
	export function markdown() {
		return !live.error && exchanges?.length
			? copyThread(session.name, roster, request, exchanges, replies)
			: null;
	}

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
	let followReplies = true;
	let previousOffset = 0;

	function toLatest() {
		followReplies = true;
		feed.scrollTop = feed.scrollHeight;
		previousOffset = feed.scrollTop;
	}

	function scrolled() {
		const offset = feed.scrollTop;
		// New content can move the bottom away before a pending scroll event arrives.
		if (feed.scrollHeight - offset - feed.clientHeight < 60) followReplies = true;
		else if (offset < previousOffset) followReplies = false;
		previousOffset = offset;
	}

	function followActivity(viewport: HTMLElement) {
		feed = viewport;
		const input = thread.input;
		let offset = positions.get(input);
		if (offset !== undefined) {
			followReplies = false;
			previousOffset = offset;
		}
		// Activity loads asynchronously, and the composer can resize the viewport.
		const observer = new ResizeObserver(() => {
			if (followReplies) toLatest();
			else if (offset !== undefined && exchanges) {
				// The first paint can contain only the loading indicator.
				feed.scrollTop = offset;
				offset = undefined;
			}
		});
		observer.observe(feed);
		observer.observe(feed.firstElementChild!, { box: 'border-box' });
		return () => {
			if (followReplies) positions.delete(input);
			else positions.set(input, previousOffset);
			observer.disconnect();
		};
	}
</script>

{#snippet activity()}
	{#snippet message(
		name: string | null,
		at: string,
		text: string,
		images?: string[],
		pills?: Pill[],
		pullRepo?: string,
		pictures?: string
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
				<Markdown
					fileLinks={name ? requestFiles : undefined}
					{text}
					{pills}
					{pullRepo}
					{pictures}
					preserveLineBreaks={!name}
				/>
				<MessageImages {images} />
			</div>
		</article>
	{/snippet}
	{#if request}
		{@render message(
			request.author ? roster.nameOf(request.author) : null,
			request.at,
			request.text,
			request.images,
			undefined,
			roster.postRepo(request),
			postPictures(request)
		)}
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
			{#if exchange.changes || parts.length || (exchange.root && replies.length) || latest}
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
									{THREAD_OUTCOMES[thread.outcome]}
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
									open={part.open && !!onanswer}
									delivery={part.delivery}
									blocking={part.blocking}
									onanswer={(answers) => onanswer?.(thread.session, part.id, answers)}
								/>
							{:else}
								<AgentPart
									{onrun}
									{part}
									cwd={workspace?.worktree?.path}
									pictures={resolve('/workspaces/[id]/picture', { id: thread.session }) +
										'?at=' +
										exchange.request.teamInput +
										'.' +
										index}
									live={active && index === parts.length - 1}
									{onopensubagent}
								/>
							{/if}
						{:else}
							{#if active && !(exchange.root && replies.length)}
								<p class="text-sm text-muted">Waiting for activity…</p>
							{/if}
						{/each}
						{#if exchange.root && replies.length}
							{#each replies as reply (reply.seq)}
								<Markdown
									{onrun}
									text={reply.text}
									pictures={postPictures(reply)}
									pullRepo={roster.postRepo(reply)}
								/>
								<MessageImages images={reply.images} />
							{/each}
						{/if}
						{#if navigation && exchange.changes}<div class="text-xs">
								<TurnButton
									turn={exchange.changes}
									onopenturn={(changes) => navigation.turn(thread.session, changes)}
								/>
							</div>{/if}
					</div>
				</article>
			{/if}
		{/each}
	{/if}
	{#each queued as item (item.index)}
		<div class="ml-auto message ring-1 ring-line">
			<div class="flex items-center justify-between">
				<p class="label">Queued</p>
				{#if actions}<Button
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
					/>{/if}
			</div>
			{#if item.text}<Markdown text={item.text} pills={item.pills} preserveLineBreaks dimmed />{/if}
			<MessageImages images={item.images} />
		</div>
	{/each}
{/snippet}

<div class="scroller" {@attach followActivity} onscroll={scrolled}>
	<div class="space-y-6 p-4 @xl:p-6">
		{@render activity()}
	</div>
</div>
{#if actions && !session.archived && exchanges?.length && !live.error}
	<TeamThreadComposer {thread} {session} {actions} posted={toLatest} />
{/if}
