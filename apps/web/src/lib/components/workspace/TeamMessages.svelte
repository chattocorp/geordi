<script lang="ts">
	import type { Snippet } from 'svelte';
	import { SvelteSet, SvelteMap } from 'svelte/reactivity';
	import type { WorkspaceLive } from '#lib/server/views.ts';
	import type { TranscriptItem } from '#lib/server/workspaces.ts';
	import { teamConversation, type Entry } from './team-conversation.ts';
	import MessageView, { workspaceMessages } from './MessageView.svelte';
	import UserMessage from '@geordi/ui/UserMessage.svelte';
	import Badge from '@geordi/ui/Badge.svelte';
	import Button from '@geordi/ui/Button.svelte';
	import Disclosure from '@geordi/ui/Disclosure.svelte';
	import TeamThreadLink from './TeamThreadLink.svelte';
	import TeamAvatar from '@geordi/ui/TeamAvatar.svelte';
	import { threadAnswer } from '#lib/transcript.ts';
	import { teamPullKey, teamPullRef } from '#lib/review.ts';
	import { setWorkLinks, type WorkLinks } from '#lib/workspace-links.ts';
	import type { TeamReference } from '#lib/server/workspace-projection.ts';
	import {
		handoffPreview,
		scopeTitle,
		postPictures,
		type Member,
		type TeamRoster,
		pullLabel,
		isWorking,
		resolveReference,
		sessionId,
		sessionsOf,
		type Chat,
		type TeamItem
	} from './team-work.ts';
	import { teamFiles, hasTeamFiles } from './file-links.svelte.ts';

	import Markdown from '../Markdown.svelte';
	import MessageImages from '../MessageImages.svelte';
	import QuestionCard from '../QuestionCard.svelte';

	const navigation = hasTeamFiles() ? teamFiles() : undefined;
	let {
		links,
		chat,
		roster,
		id,
		pending,
		ping,
		onanswer,
		questionTarget,
		onthread,
		onagent,
		onwithdraw,
		openPost,
		transcript = [],
		workspace,
		onopensubagent,
		notices,
		onstoptask,
		onrun,
		shellFor,
		onremove,
		revisit
	}: {
		links?: WorkLinks;
		chat: Chat;
		roster: TeamRoster;
		id: string;
		pending: boolean;
		ping?: (id: string) => void;
		onanswer?: (workspaceId: string, question: string, answers: string[]) => unknown;
		transcript?: TranscriptItem[];
		workspace?: WorkspaceLive;
		onopensubagent?: (child: string) => void;
		notices?: Snippet;
		onstoptask?: (stopId: string) => Promise<void>;
		onrun?: (command: string) => void;
		shellFor?: (member?: Member) => ((command: string) => void) | undefined;
		onremove?: (index: number, text: string, images: string[]) => void;
		openPost?: number;
		onthread: (input: number, trigger: HTMLButtonElement) => void;
		onagent?: (session: string, trigger: HTMLButtonElement) => void;
		onwithdraw?: (waiting: NonNullable<Chat['waiting']>[number]) => void;
		questionTarget?: { seq: number; lead?: string; done(): void };
		revisit?: (ref: TeamReference, target: TeamItem) => void;
	} = $props();
	setWorkLinks(() => ({ links }));
	const { members, sessions } = $derived(roster);
	const lead = $derived(members.get(id)!);
	const time = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' });
	const expanded = new SvelteSet<number>();

	type Post = Chat['posts'][number];
	// Only explicit attachments without an inline destination need their own shortcut.
	function attachments(post: Post, inline: ReadonlySet<string>) {
		const refs: TeamReference[] = [];
		const ref = post.reference;
		const key = ref && 'pull' in ref ? teamPullKey(ref.pull, ref.repoId) : undefined;
		if (ref && (ref.path || !key || !inline.has(key))) refs.push(ref);
		for (const url of post.createdPulls ?? []) {
			const pull = links?.pull(url);
			if (!pull || inline.has(pull.key)) continue;
			if (!refs.some((r) => 'pull' in r && teamPullKey(r.pull, r.repoId) === pull.key))
				refs.push(teamPullRef(pull.key));
		}
		return refs;
	}
	let messages = $state<MessageView>();
	export function toLatest() {
		messages?.toLatest();
	}
	const conversation = $derived(teamConversation(id, transcript, chat));
	// Ribbon actions already have a row with their PR and recipient.
	const hiddenQueue = $derived(
		new Set(
			workspace?.queuedTeam?.flatMap((q, i) =>
				q.post && conversation.entries.has(q.post) ? [i] : []
			)
		)
	);
	export function readingPosition() {
		return messages?.readingPosition();
	}
	export function restorePosition(position: Parameters<MessageView['restorePosition']>[0]) {
		messages?.restorePosition(position);
	}

	function handoff(
		post?: Entry
	): post is Post & { author: string; mentions: [string, ...string[]] } {
		return !!post?.author && 'mentions' in post && post.mentions.length > 0;
	}

	// Group adjacent public messages from one teammate. Only animate their
	// latest avatar, never a handoff or a reply in the conversation history.
	const avatars = $derived.by(() => {
		const grouped = new SvelteSet<number>();
		const latest = new SvelteMap<string, number>();
		let previous: Entry | undefined;
		for (const block of conversation.blocks) {
			const post = block.kind === 'insert' ? conversation.entries.get(block.seq) : undefined;
			if (post?.author && 'mentions' in post && !handoff(post)) {
				if (
					previous?.author === post.author &&
					'mentions' in previous &&
					!handoff(previous) &&
					Date.parse(post.at) - Date.parse(previous.at) < 300000
				)
					grouped.add(post.seq);
				else latest.set(post.author, post.seq);
			}
			previous = post;
		}
		return { grouped, latest };
	});
	const root = $derived(sessions.get(id));
	const waiting = $derived(Map.groupBy(chat.waiting ?? [], (w) => w.post));
</script>

{#snippet jump(ref: TeamReference)}
	{@const target = revisit && resolveReference(chat, ref)}
	<button
		disabled={!target}
		title={!target
			? 'This comparison is no longer available'
			: ref.path
				? 'Open file diff'
				: 'pull' in ref
					? 'Open pull request'
					: 'Show changes'}
		class="mt-1 quiet-action max-w-full text-xs"
		onclick={() => target && revisit?.(ref, target)}
	>
		<span
			class={[
				'size-4 shrink-0',
				'pull' in ref && !ref.path ? 'icon-[lucide--git-pull-request]' : 'icon-[lucide--file-diff]'
			]}
		></span>
		<span class="truncate">
			{'pull' in ref
				? pullLabel(ref.pull, ref.repoId)
				: (scopeTitle(ref.scope) ?? ref.branch)}{ref.path ? ' · ' + ref.path : ''}
		</span>
		{#if target}<span class="icon-[lucide--arrow-right] size-3 shrink-0"></span>{:else}Earlier
			version{/if}
	</button>
{/snippet}
<div role="log" class="@container relative flex min-h-0 flex-1 flex-col">
	<MessageView
		onopenturn={navigation ? (changes) => navigation.turn(id, changes) : undefined}
		bind:this={messages}
		blocks={conversation.blocks}
		openInsert={openPost}
		{...workspace
			? workspaceMessages(workspace)
			: { agent: lead.agent, running: root?.status === 'running' }}
		member={{ name: lead.name, working: !!root && isWorking(root) }}
		withComposer={!!onanswer}
		showJump
		{hiddenQueue}
		senders={workspace?.senders}
		{notices}
		{onstoptask}
		{onrun}
		{onopensubagent}
		{onremove}
		onanswer={onanswer ? (key, answers) => onanswer?.(id, key, answers) : undefined}
		questionTarget={questionTarget?.lead
			? { id: questionTarget.lead, done: questionTarget.done }
			: undefined}
		insertTarget={questionTarget?.lead ? undefined : questionTarget}
	>
		{#snippet insert(seq)}
			{@const post = conversation.entries.get(seq)}
			{#if post}
				{@const grouped = avatars.grouped.has(seq)}
				{@const threads = conversation.assignments.get(post.seq) ?? []}
				{@const waits = waiting.get(post.seq) ?? []}
				{@const assigned = [...threads, ...waits].some((t) => sessions.has(t.session))}
				{@const person = post.author ? members.get(post.author) : undefined}
				{@const author = post.author ? roster.nameOf(post.author) : 'You'}
				{@const recipients = 'mentions' in post ? post.mentions.map(roster.nameOf) : []}
				{#snippet avatar()}
					<TeamAvatar
						name={author}
						compact
						working={!!person &&
							avatars.latest.get(person.id) === seq &&
							sessionsOf(person).some(isWorking)}
					/>
				{/snippet}
				{@const pullRepo = 'mentions' in post ? roster.postRepo(post) : undefined}
				{@const senderSession =
					'mentions' in post && post.senderSession
						? sessions.get(post.senderSession)
						: person && !person.sessions
							? person
							: undefined}
				{@const postFiles = senderSession
					? navigation?.links(senderSession.worktreeId)
					: post.author
						? null
						: undefined}
				{@const runPost = shellFor?.(senderSession)}
				{@const pictures = 'mentions' in post ? postPictures(post) : undefined}
				{#snippet footer(inline: ReadonlySet<string>)}
					{#if 'mentions' in post}
						<MessageImages images={post.images} />
						{#each attachments(post, inline) as ref, index (index)}{@render jump(ref)}{/each}
					{/if}
				{/snippet}
				{#if handoff(post) && !assigned}
					{@const sender = post.author}
					<article class="@container flex items-start gap-3.5">
						{#if ping}<button
								class="grid size-8 shrink-0 place-items-center rounded-control hover:bg-hover"
								title={'Ping ' + author}
								disabled={pending || !person || person.archived}
								onclick={() => ping?.(sender)}
							>
								{@render avatar()}
							</button>{:else}{@render avatar()}{/if}
						<Disclosure
							class="min-w-0 flex-1"
							summaryClass="min-h-8 py-1 pr-1 text-xs text-muted hover:bg-hover"
							bind:open={
								() => expanded.has(post.seq),
								(open) => (open ? expanded.add(post.seq) : expanded.delete(post.seq))
							}
						>
							{#snippet heading()}
								<span class="flex min-w-0 flex-1 flex-col gap-x-3 @xl:flex-row @xl:items-center">
									<span
										class="flex min-w-0 items-center gap-1.5 font-medium text-ink @xl:max-w-1/2"
									>
										<span class="truncate" title={author}>{author}</span>
										<span
											class="icon-[lucide--arrow-right] size-3.5 shrink-0 text-muted"
											aria-hidden="true"
										></span>
										<span class="sr-only">to</span>
										<span class="truncate" title={recipients.join(', ')}>
											{recipients.join(', ')}
										</span>
									</span>
									<span class="min-w-0 flex-1 truncate" title={post.summary}>
										{handoffPreview(post)}
									</span>
								</span>
								<time class="hidden tabular-nums @xl:block" datetime={post.at}>
									{time.format(new Date(post.at))}
								</time>
							{/snippet}
							{#if expanded.has(post.seq)}
								<div class="pt-1 pr-1 pb-3">
									<Markdown
										fileLinks={postFiles}
										onrun={runPost}
										text={post.text}
										{pictures}
										mentions={recipients}
										{pullRepo}
										{footer}
									/>
								</div>
							{/if}
						</Disclosure>
					</article>
				{:else if !post.author && 'mentions' in post}
					<article>
						<UserMessage text={post.text}>
							<span class="sr-only">You</span>
							{#each recipients as name, i (i)}<Badge tone="accent">@{name}</Badge>{/each}
							<Markdown text={post.text} preserveLineBreaks {pullRepo} {footer} />
							{#if post.skipped}<p class="mt-1 text-xs text-muted">
									Skipped · This action was no longer needed.
								</p>{/if}
						</UserMessage>
					</article>
				{:else if !handoff(post)}
					<article class="flex items-start gap-3.5">
						<span class="grid w-8 shrink-0 place-items-center">
							{#if !grouped}{@render avatar()}{/if}
						</span>
						<div class="min-w-0 flex-1">
							{#snippet header(remaining: string[])}
								{#if !grouped}<header class="mb-1 flex flex-wrap items-baseline gap-2 text-sm">
										{#if ping && post.author && !person?.archived}
											{@const sender = post.author}
											<button
												class="font-semibold hover:text-accent-ink"
												title={'Ping ' + author}
												disabled={pending}
												onclick={() => ping?.(sender)}
											>
												{author}
											</button>
										{:else}<strong class="font-semibold">{author}</strong>{/if}
										{#each remaining as name, i (i)}
											<Badge tone="accent">@{name}</Badge>
										{/each}
										{#if 'request' in post}
											{@const session = person?.sessions?.find(
												(s) => sessionId(s) === post.workspaceId
											)}
											{#if session}
												<span class="truncate code-dense text-muted">
													{session.branch ?? session.worktreeId.slice(0, 8)}
												</span>
											{/if}
										{/if}
										<time class="text-xs text-muted" datetime={post.at}>
											{time.format(new Date(post.at))}
										</time>
									</header>{:else}<span class="sr-only">{author}</span>{/if}
							{/snippet}
							{#if 'request' in post}
								{@const request = post.request}
								{@render header([])}
								<QuestionCard
									questions={request.questions}
									answers={request.answers}
									open={request.open && !!onanswer}
									delivery={request.delivery}
									blocking={request.blocking}
									onreveal={questionTarget?.seq === post.seq ? questionTarget.done : undefined}
									onanswer={(answers) => onanswer?.(post.workspaceId, request.id, answers)}
								/>
							{:else}
								<Markdown
									fileLinks={postFiles}
									text={post.text}
									onrun={runPost}
									{pictures}
									preserveLineBreaks={!post.author}
									mentions={recipients.length ? recipients : undefined}
									{header}
									{pullRepo}
									{footer}
								/>
							{/if}
						</div>
					</article>
				{/if}
				{#each threads as thread, index (thread.input)}
					{@const session = sessions.get(thread.session)}
					{#if session}
						{@const answer = threadAnswer(thread, session.id)}
						<article class:mt-1={index > 0}>
							<TeamThreadLink
								{session}
								{thread}
								onopen={(trigger) => onthread(thread.input, trigger)}
								summary={handoff(post) ? handoffPreview(post) : undefined}
								showBranch={!!members.get(session.id)?.sessions}
							/>
							<!-- The row above is its header: it says who answered, and opens the thread. -->
							{#if answer}
								<div class="flex gap-3.5 pb-3">
									<span class="w-8 shrink-0"></span>
									<div class="min-w-0 flex-1">
										<Markdown
											agentDirectives
											preserveLineBreaks
											text={answer.text}
											fileLinks={navigation?.links(session.worktreeId) ?? null}
											onrun={shellFor?.(session)}
											pictures={postPictures(answer)}
											pullRepo={roster.postRepo(answer)}
										/>
									</div>
								</div>
							{/if}
						</article>
					{/if}
				{/each}
				{#each waits as item (item.session + item.index)}
					{@const session = sessions.get(item.session)}
					{#if session}
						<article class="flex items-center gap-1">
							<TeamThreadLink
								{session}
								onopen={(trigger) => onagent?.(item.session, trigger)}
								summary={handoff(post) ? handoffPreview(post) : undefined}
								showBranch={!!members.get(session.id)?.sessions}
							/>
							{#if onwithdraw}
								<Button
									variant="ghost"
									size="sm"
									icon="icon-[lucide--x]"
									label="Don't send this"
									onclick={() => onwithdraw(item)}
								/>
							{/if}
						</article>
					{/if}
				{/each}
			{/if}
		{/snippet}
	</MessageView>
</div>
