<script lang="ts">
	import { SvelteSet } from 'svelte/reactivity';
	import { resolve } from '$app/paths';
	import Badge from '@geordi/ui/Badge.svelte';
	import Disclosure from '@geordi/ui/Disclosure.svelte';
	import TeamAvatar from './TeamAvatar.svelte';
	import type { TeamPost, TeamReference } from '#lib/server/workspace-projection.ts';
	import {
		activityQuery,
		isWorking,
		resolveReference,
		sessionId,
		sessionsOf,
		type Chat,
		type Member,
		type TeamItem
	} from './team-work.ts';
	import Markdown from '../Markdown.svelte';
	import MessageImages from '../MessageImages.svelte';
	import QuestionCard from '../QuestionCard.svelte';

	let {
		chat,
		id,
		pending,
		ping,
		inspectActive,
		onanswer,
		questionTarget,
		revisit
	}: {
		chat: Chat;
		id: string;
		pending: boolean;
		ping: (id: string) => void;
		inspectActive: (event: MouseEvent & { currentTarget: HTMLElement }, sessions: Member[]) => void;
		onanswer: (workspaceId: string, question: string, answers: string[]) => unknown;
		questionTarget?: { seq: number; done(): void };
		revisit: (ref: TeamReference, target: TeamItem) => void;
	} = $props();
	const lead = $derived(chat.members.find((m) => m.id === id)!);
	const member = (key: string) => chat.members.find((m) => m.id === key);
	const time = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' });
	const expanded = new SvelteSet<number>();

	type Post = Chat['posts'][number];
	type Entry = Post | NonNullable<Chat['questions']>[number];
	const entries: Entry[] = $derived(
		chat.questions?.length || chat.handoffs?.length
			? [...chat.posts, ...(chat.questions ?? []), ...(chat.handoffs ?? [])].sort(
					(a, b) => a.seq - b.seq
				)
			: chat.posts
	);
	function handoff(
		post?: Entry
	): post is Post & { author: string; mentions: [string, ...string[]] } {
		return !!post?.author && 'mentions' in post && post.mentions.length > 0;
	}

	// Older agents can send a full brief without a summary. Keep its opening line.
	function preview(post: TeamPost) {
		if (post.summary) return post.summary;
		const text = post.text.trim().slice(0, 180);
		return (text.replace(/^(@[^\s,:]+[,:]?\s+)+/, '') || text).split('\n', 1)[0];
	}

	function continues(post: Entry, previous?: Entry) {
		return (
			previous &&
			'mentions' in previous &&
			'mentions' in post &&
			!handoff(post) &&
			previous.author === post.author &&
			previous.mentions.join() === post.mentions.join() &&
			Date.parse(post.at) - Date.parse(previous.at) < 300000
		);
	}

	const active = $derived(
		chat.members
			.map((member) => ({ member, sessions: sessionsOf(member).filter(isWorking) }))
			.filter(({ sessions }) => sessions.length > 0)
	);

	// Only the first post in a group has an avatar. Animate the latest one per agent.
	const liveAvatars = $derived.by(() => {
		const working = new SvelteSet(active.map(({ member }) => member.id));
		const live = new SvelteSet<number>();
		for (let i = entries.length - 1; i >= 0 && working.size; i--) {
			const post = entries[i];
			if (post.author && working.has(post.author) && !continues(post, entries[i - 1])) {
				live.add(post.seq);
				working.delete(post.author);
			}
		}
		return live;
	});
</script>

{#snippet jump(ref: TeamReference)}
	{@const target = resolveReference(chat, ref)}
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
		onclick={() => target && revisit(ref, target)}
	>
		<span class="icon-[lucide--file-diff] size-4 shrink-0"></span>
		<span class="truncate">
			{'pull' in ref
				? '#' + ref.pull
				: ref.scope === 'unpushed'
					? 'Unpushed commits'
					: ref.scope === 'uncommitted'
						? 'Uncommitted changes'
						: ref.branch}{ref.path ? ' · ' + ref.path : ''}
		</span>
		{#if target}<span class="icon-[lucide--arrow-right] size-3 shrink-0"></span>{:else}Earlier
			version{/if}
	</button>
{/snippet}
<div role="log" class="@container mx-auto max-w-3xl p-5 md:px-8 md:py-7">
	{#each entries as post, i (post.seq)}
		{@const grouped = continues(post, entries[i - 1])}
		{@const author = post.author ? (member(post.author)?.name ?? 'Former member') : 'You'}
		{@const recipients =
			'mentions' in post ? post.mentions.map((key) => member(key)?.name ?? 'Former member') : []}
		{#snippet avatar()}
			<TeamAvatar name={author} compact working={liveAvatars.has(post.seq)} />
		{/snippet}
		{#snippet attachments(message: Post)}
			<MessageImages images={message.images} />
			{#if message.reference}{@render jump(message.reference)}{/if}
			{#each message.linkedPulls ?? [] as pull (pull)}{@render jump({ pull })}{/each}
		{/snippet}
		{#if handoff(post)}
			{@const sender = post.author}
			<article
				class={['flex items-start gap-2 first:mt-0', handoff(entries[i - 1]) ? 'mt-1' : 'mt-4']}
			>
				<button
					class="-mx-1 grid size-8 shrink-0 place-items-center rounded-control hover:bg-hover"
					title={'Ping ' + author}
					disabled={pending || !member(sender) || member(sender)?.archived}
					onclick={() => ping(sender)}
				>
					{@render avatar()}
				</button>
				<Disclosure
					class="min-w-0 flex-1"
					summaryClass="min-h-8 px-1 py-1 text-xs text-muted hover:bg-hover"
					bind:open={
						() => expanded.has(post.seq),
						(open) => (open ? expanded.add(post.seq) : expanded.delete(post.seq))
					}
				>
					{#snippet heading()}
						<span class="flex min-w-0 flex-1 flex-col gap-x-3 @xl:flex-row @xl:items-center">
							<span class="flex min-w-0 items-center gap-1.5 font-medium text-ink @xl:max-w-1/2">
								<span class="truncate" title={author}>{author}</span>
								<span
									class="icon-[lucide--arrow-right] size-3.5 shrink-0 text-muted"
									aria-hidden="true"
								></span>
								<span class="sr-only">to</span>
								<span class="truncate" title={recipients.join(', ')}>{recipients.join(', ')}</span>
							</span>
							<span class="min-w-0 flex-1 truncate" title={post.summary}>{preview(post)}</span>
						</span>
						<time class="hidden tabular-nums @xl:block" datetime={post.at}>
							{time.format(new Date(post.at))}
						</time>
					{/snippet}
					{#if expanded.has(post.seq)}
						<div class="px-1 pt-1 pb-3">
							<Markdown text={post.text} mentions={recipients} />
							{@render attachments(post)}
						</div>
					{/if}
				</Disclosure>
			</article>
		{:else}
			<article class={['flex gap-3', grouped ? 'mt-1 pl-9' : 'mt-5 first:mt-0']}>
				{#if !grouped}
					{#if post.author}
						{@render avatar()}
					{:else}
						<span
							aria-hidden="true"
							class="grid size-6 shrink-0 place-items-center rounded-control bg-bubble text-muted"
						>
							<span class="icon-[lucide--user-round] size-4"></span>
						</span>
					{/if}
				{/if}
				<div class="min-w-0 flex-1">
					{#snippet header(remaining: string[])}
						{#if !grouped}
							<header class="mb-1 flex flex-wrap items-baseline gap-2 text-sm">
								{#if post.author && !member(post.author)?.archived}
									{@const sender = post.author}
									<button
										class="font-semibold hover:text-accent-ink"
										title={'Ping ' + author}
										disabled={pending}
										onclick={() => ping(sender)}
									>
										{author}
									</button>
								{:else}<strong class="font-semibold">{author}</strong>{/if}
								{#each remaining as name, i (i)}
									<Badge tone="accent">@{name}</Badge>
								{/each}
								{#if 'request' in post}
									{@const session = member(post.author)?.sessions?.find(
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
							open={request.open}
							delivery={request.delivery}
							blocking={request.blocking}
							onreveal={questionTarget?.seq === post.seq ? questionTarget.done : undefined}
							onanswer={(answers) => onanswer(post.workspaceId, request.id, answers)}
						/>
					{:else}
						<Markdown
							text={post.text}
							preserveLineBreaks={!post.author}
							mentions={recipients.length ? recipients : undefined}
							{header}
						/>
						{@render attachments(post)}
					{/if}
				</div>
			</article>
		{/if}
	{:else}<p class="empty">Send a message to {lead.name} to start.</p>
	{/each}
	{#if entries.length && active.length}
		<div role="group" aria-label="Active agents" class="mt-2 flex flex-wrap gap-1 pl-9">
			{#each active as { member, sessions } (member.id)}
				{#if sessions.length === 1}
					{@const session = sessions[0]}
					<a
						class="item"
						href={resolve(`/workspaces/[id]${activityQuery(session)}`, { id: session.worktreeId })}
						onclick={(event) => inspectActive(event, sessions)}
						aria-label={'Open conversation with ' + member.name}
						title={member.name}
					>
						<TeamAvatar name={member.name} compact desk working />
					</a>
				{:else}
					<button
						type="button"
						class="item gap-0"
						aria-haspopup="menu"
						aria-label={member.name + ', ' + sessions.length + ' active worktrees'}
						title={member.name}
						onclick={(event) => inspectActive(event, sessions)}
					>
						<TeamAvatar name={member.name} compact desk working />
						<Badge tone="accent">{sessions.length}</Badge>
					</button>
				{/if}
			{/each}
		</div>
	{/if}
</div>
