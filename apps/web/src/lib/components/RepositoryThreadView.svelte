<script lang="ts">
	import Badge from '@geordi/ui/Badge.svelte';
	import Button from '@geordi/ui/Button.svelte';
	import Loading from '@geordi/ui/Loading.svelte';
	import type { RepositoryThread, ThreadEntry } from '@geordi/upstream';
	import { relativeAge } from '#lib/format.ts';
	import { fromForge } from '#lib/forge-markdown.ts';
	import Markdown from './Markdown.svelte';
	import { signOf } from './RepositoryItemRow.svelte';

	/**
	 * An issue or pull request inside Geordi (FDR-013): how it stands, what it says, and its
	 * conversation, read from the forge. What it says comes first and takes the whole width;
	 * what is known about it is one quiet line above, of only what there is. `workspace` is
	 * the workspace whose pull request it is; `start` where to start one on an open issue.
	 * `thread` is `undefined` while it is read.
	 */
	let {
		thread,
		forge,
		workspace,
		start,
		now = Date.now()
	}: {
		thread: RepositoryThread | { problem: string } | undefined;
		/** What the forge is called, for the link to it. */
		forge: string;
		workspace?: string;
		start?: string;
		now?: number;
	} = $props();

	const tones = {
		ok: 'tone-ok',
		danger: 'tone-danger',
		merged: 'tone-merged',
		accent: 'tone-accent',
		neutral: 'bg-sunken text-muted'
	};
	const verdicts = {
		approved: 'approved',
		changes_requested: 'requested changes',
		commented: 'reviewed'
	};
	const verdictOf = (said: ThreadEntry) =>
		said.kind === 'review' && said.state ? verdicts[said.state] : 'commented';

	type Fact = { icon: string; tone: string; label: string };
	const CHECKS: Record<string, Fact> = {
		success: { icon: 'icon-[lucide--circle-check]', tone: 'text-ok', label: 'Checks passing' },
		failure: { icon: 'icon-[lucide--circle-x]', tone: 'text-danger', label: 'Checks failing' },
		pending: { icon: 'icon-[lucide--circle-dashed]', tone: 'text-muted', label: 'Checks running' }
	};
	const REVIEWS: Record<string, Fact> = {
		approved: { icon: 'icon-[lucide--check]', tone: 'text-ok', label: 'Approved' },
		changes_requested: {
			icon: 'icon-[lucide--message-square-warning]',
			tone: 'text-danger',
			label: 'Changes requested'
		},
		pending: { icon: 'icon-[lucide--clock]', tone: 'text-muted', label: 'Waiting for review' }
	};

	/** What is known of how it stands, as far as there is anything to say. */
	function factsOf({ pull }: RepositoryThread): Fact[] {
		if (!pull) return [];
		const { checks, review, conflicts } = pull.summary;
		return [
			checks && CHECKS[checks.state],
			review && REVIEWS[review],
			conflicts && {
				icon: 'icon-[lucide--triangle-alert]',
				tone: 'text-danger',
				label: 'Conflicts with its base'
			}
		].filter((fact): fact is Fact => !!fact);
	}
</script>

{#snippet when(at: string | undefined)}
	{#if at}<time datetime={at} title={new Date(at).toLocaleString()}>
			{relativeAge(at, now)}
		</time>{/if}
{/snippet}

{#if thread === undefined}
	<div class="card"><Loading /></div>
{:else if 'problem' in thread}
	<p class="flex items-center gap-2 text-sm text-muted" role="status">
		<span class="icon-[lucide--cloud-off] size-4 shrink-0"></span>{thread.problem}
	</p>
{:else}
	{@const { item, pull } = thread}
	{@const sign = signOf(item)}
	{@const facts = factsOf(thread)}
	<div class="space-y-8">
		<header class="space-y-3">
			<div class="flex flex-wrap items-center gap-x-3 gap-y-2">
				<span
					class={[
						'inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-sm font-medium',
						tones[sign.tone]
					]}
				>
					<span class={[sign.icon, 'size-4']}></span>{sign.label}
				</span>
				<p class="min-w-0 flex-1 text-sm text-muted">
					<span class="font-medium text-ink">@{item.author ?? 'someone'}</span>
					{#if pull?.head && pull.base}
						{item.state === 'merged' ? 'merged' : 'wants to merge'}
						<span class="code">{pull.head}</span> into <span class="code">{pull.base}</span>
					{:else}
						opened this
					{/if}
					· {@render when(item.createdAt)}
				</p>
				<div class="flex shrink-0 items-center gap-2">
					<!-- eslint-disable svelte/no-navigation-without-resolve -- upstream, or resolved by the caller -->
					{#if item.url}
						<a
							href={item.url}
							target="_blank"
							rel="noreferrer"
							class="quiet-action inline-flex items-center gap-1.5"
						>
							On {forge}<span class="icon-[lucide--external-link] size-4"></span>
						</a>
					{/if}
					{#if workspace}
						<Button href={workspace} variant="soft" icon="icon-[lucide--panels-top-left]">
							Open workspace
						</Button>
					{:else if start}
						<Button href={start} variant="soft" icon="icon-[lucide--plus]">Start workspace</Button>
					{/if}
					<!-- eslint-enable svelte/no-navigation-without-resolve -->
				</div>
			</div>
			{#if facts.length || thread.assignees.length || thread.labels.length}
				<ul class="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-muted">
					{#each facts as fact (fact.label)}
						<li class="inline-flex items-center gap-1.5">
							<span class={[fact.icon, fact.tone, 'size-4']}></span>{fact.label}
						</li>
					{/each}
					{#if thread.assignees.length}
						<li class="inline-flex items-center gap-1.5">
							<span class="icon-[lucide--user-round] size-4"></span>
							{thread.assignees.map((login) => `@${login}`).join(', ')}
						</li>
					{/if}
					{#each thread.labels as label (label)}
						<li><Badge>{label}</Badge></li>
					{/each}
				</ul>
			{/if}
		</header>

		<article class="card px-8 py-6">
			{#if thread.body.trim()}
				<Markdown text={fromForge(thread.body)} />
			{:else}
				<p class="text-sm text-faint">No description.</p>
			{/if}
		</article>

		{#if thread.conversation.length}
			<section class="space-y-3">
				<h2 class="label">
					Conversation <span class="font-normal text-faint">{thread.conversation.length}</span>
				</h2>
				{#each thread.conversation as said, index (index)}
					<article class="space-y-2 card px-6 py-4">
						<p class="text-sm text-muted">
							<span class="font-medium text-ink">@{said.author ?? 'someone'}</span>
							{verdictOf(said)} · {@render when(said.at)}
						</p>
						{#if said.body.trim()}
							<Markdown text={fromForge(said.body)} />
						{/if}
					</article>
				{/each}
				{#if thread.more && item.url}
					<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- upstream -->
					<a href={item.url} target="_blank" rel="noreferrer" class="quiet-action">
						The rest of the conversation is on {forge}
					</a>
				{/if}
			</section>
		{/if}
	</div>
{/if}
