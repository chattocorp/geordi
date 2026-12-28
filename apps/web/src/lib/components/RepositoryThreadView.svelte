<script lang="ts">
	import type { Snippet } from 'svelte';
	import Badge from '@geordi/ui/Badge.svelte';
	import Button from '@geordi/ui/Button.svelte';
	import Loading from '@geordi/ui/Loading.svelte';
	import type {
		RepositoryItem,
		RepositoryThread,
		ThreadCheck,
		ThreadEntry,
		ThreadReviewer
	} from '@geordi/upstream';
	import { relativeAge } from '#lib/format.ts';
	import { fromForge } from '#lib/forge-markdown.ts';
	import Markdown from './Markdown.svelte';
	import { goto } from '$app/navigation';
	import { openMenu } from '#lib/ui/menu.svelte.ts';
	import { signOf, type WorkspaceLink } from './RepositoryItemRow.svelte';

	/**
	 * An issue or pull request inside Geordi (FDR-013). What it says comes first: its
	 * description, then its conversation, as wide as a page of text. Beside them (below them
	 * on a narrow screen) are boxes of what the forge knows about it, each only where there is
	 * something to say: whether it can be merged, its checks, reviewers and changes, what it
	 * is linked to, who it is assigned to, its labels, milestone and participants.
	 * `workspaces` are those that work on it; `start` where to start one on an
	 * open issue; `hrefOf` where a linked issue or pull request opens. `thread` is
	 * `undefined` while it is read.
	 */
	let {
		thread,
		forge,
		workspaces = [],
		start,
		hrefOf,
		milestoneHref,
		now = Date.now()
	}: {
		thread: RepositoryThread | { problem: string } | undefined;
		/** What the forge is called, for the link to it. */
		forge: string;
		workspaces?: WorkspaceLink[];
		start?: string;
		hrefOf: (item: Pick<RepositoryItem, 'kind' | 'number'>) => string;
		/** Where a milestone opens. */
		milestoneHref: (milestone: { id: string }) => string;
		now?: number;
	} = $props();

	type Fact = { icon: string; tone: string; label: string };

	const tones = {
		ok: 'tone-ok',
		danger: 'tone-danger',
		merged: 'tone-merged',
		accent: 'tone-accent',
		neutral: 'bg-sunken text-muted'
	};
	/** A sign's colour, as the colour of an icon on its own. */
	const inks = {
		ok: 'text-ok',
		danger: 'text-danger',
		merged: 'text-merged',
		accent: 'text-accent-ink',
		neutral: 'text-muted'
	};
	const verdicts = {
		approved: 'approved',
		changes_requested: 'requested changes',
		commented: 'reviewed'
	};
	const verdictOf = (said: ThreadEntry) =>
		said.kind === 'review' && said.state ? verdicts[said.state] : 'commented';

	const CHECK: Record<ThreadCheck['state'], Fact> = {
		success: { icon: 'icon-[lucide--circle-check]', tone: 'text-ok', label: 'Passed' },
		failure: { icon: 'icon-[lucide--circle-x]', tone: 'text-danger', label: 'Failed' },
		pending: { icon: 'icon-[lucide--circle-dashed]', tone: 'text-muted', label: 'Running' },
		neutral: { icon: 'icon-[lucide--circle-minus]', tone: 'text-faint', label: 'Skipped' },
		unknown: { icon: 'icon-[lucide--circle-help]', tone: 'text-faint', label: 'Unknown' }
	};
	const REVIEWER: Record<ThreadReviewer['state'], Fact> = {
		approved: { icon: 'icon-[lucide--check]', tone: 'text-ok', label: 'Approved' },
		changes_requested: {
			icon: 'icon-[lucide--message-square-warning]',
			tone: 'text-danger',
			label: 'Changes requested'
		},
		commented: { icon: 'icon-[lucide--message-square]', tone: 'text-muted', label: 'Commented' },
		pending: { icon: 'icon-[lucide--clock]', tone: 'text-muted', label: 'Asked to review' },
		dismissed: { icon: 'icon-[lucide--circle-slash]', tone: 'text-faint', label: 'Dismissed' },
		unknown: { icon: 'icon-[lucide--circle-help]', tone: 'text-faint', label: 'Reviewer' }
	};
	/** Failures first: they are what someone looks for. */
	const ORDER: ThreadCheck['state'][] = ['failure', 'pending', 'unknown', 'success', 'neutral'];
	const CHECKS_SHOWN = 8;

	/** Whether a pull request can be merged, and what keeps it from it, in one line. */
	function mergeOf({ item, pull }: RepositoryThread): (Fact & { at?: string }) | undefined {
		if (!pull) return;
		if (pull.merged)
			return {
				icon: 'icon-[lucide--git-merge]',
				tone: 'text-merged',
				label: pull.merged.by ? `Merged by @${pull.merged.by}` : 'Merged',
				at: pull.merged.at
			};
		if (item.state === 'closed')
			return {
				icon: 'icon-[lucide--git-pull-request-closed]',
				tone: 'text-danger',
				label: 'Closed without merging'
			};
		const { summary } = pull;
		const base = pull.base ? ` ${pull.base}` : ' its base';
		const say = (icon: string, tone: string, label: string) => ({ icon, tone, label });
		if (item.draft)
			return say(
				'icon-[lucide--git-pull-request-draft]',
				'text-muted',
				'Draft, not ready for review'
			);
		if (summary.conflicts)
			return say('icon-[lucide--triangle-alert]', 'text-danger', `Conflicts with${base}`);
		if (summary.blocked === 'rules')
			return say('icon-[lucide--shield-alert]', 'text-danger', 'Blocked by branch rules');
		if (summary.review === 'changes_requested')
			return say('icon-[lucide--message-square-warning]', 'text-danger', 'Changes requested');
		if (summary.checks?.state === 'failure')
			return say('icon-[lucide--circle-x]', 'text-danger', 'Checks failing');
		if (summary.blocked === 'behind')
			return say('icon-[lucide--arrow-down]', 'text-muted', `Behind${base}`);
		if (summary.checks?.state === 'pending')
			return say('icon-[lucide--circle-dashed]', 'text-muted', 'Checks running');
		if (summary.review === 'pending')
			return say('icon-[lucide--clock]', 'text-muted', 'Waiting for review');
		return say('icon-[lucide--git-merge]', 'text-ok', 'Ready to merge');
	}

	const plural = (count: number, one: string) => `${count} ${one}${count === 1 ? '' : 's'}`;
	const reasons: Record<string, string> = {
		completed: 'as completed',
		not_planned: 'as not planned',
		duplicate: 'as a duplicate'
	};
</script>

{#snippet when(at: string | undefined)}
	{#if at}<time datetime={at} title={new Date(at).toLocaleString()}>
			{relativeAge(at, now)}
		</time>{/if}
{/snippet}

{#snippet box(heading: string, count: string | undefined, content: Snippet)}
	<section class="space-y-1.5 card px-5 py-4 text-sm">
		<h2 class="label">
			{heading}{#if count}&nbsp;<span class="font-normal text-faint">{count}</span>{/if}
		</h2>
		{@render content()}
	</section>
{/snippet}

{#snippet fact(fact: Fact)}
	<span class="inline-flex min-w-0 items-center gap-1.5">
		<span class={[fact.icon, fact.tone, 'size-4 shrink-0']}></span>
		<span class="truncate">{fact.label}</span>
	</span>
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
	{@const merge = mergeOf(thread)}
	<div class="space-y-8">
		<header class="flex flex-wrap items-center gap-x-3 gap-y-2">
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
				{#if item.kind === 'issue' && thread.closed}
					· closed {reasons[thread.closed.reason ?? ''] ?? ''}
					{@render when(thread.closed.at)}
				{/if}
			</p>
			<div class="flex flex-wrap items-center gap-x-3 gap-y-2">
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
				{#if workspaces.length}
					{#if start}
						<a href={start} class="quiet-action">Start another workspace</a>
					{/if}
					{#if workspaces.length === 1}
						<Button href={workspaces[0].href} variant="soft" icon="icon-[lucide--panels-top-left]">
							Open workspace
						</Button>
					{:else}
						<Button
							variant="soft"
							icon="icon-[lucide--panels-top-left]"
							aria-haspopup="menu"
							onclick={(event) =>
								openMenu(
									event.currentTarget,
									workspaces.map(({ title, href }) => ({
										label: title,
										icon: 'icon-[lucide--panels-top-left]',
										onselect: () => void goto(href)
									}))
								)}
						>
							Open workspace…
						</Button>
					{/if}
				{:else if start}
					<Button href={start} variant="soft" icon="icon-[lucide--plus]">Start workspace</Button>
				{/if}
				<!-- eslint-enable svelte/no-navigation-without-resolve -->
			</div>
		</header>

		<div class="flex flex-col gap-8 xl:flex-row xl:items-start">
			<div class="min-w-0 flex-1 space-y-8">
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

			<aside class="grid gap-4 sm:grid-cols-2 xl:w-72 xl:shrink-0 xl:grid-cols-1">
				{#if merge}
					{#snippet mergeBox()}
						<p class="flex flex-wrap items-center gap-x-2">
							{@render fact(merge)}
							{#if merge.at}<span class="text-muted">{@render when(merge.at)}</span>{/if}
						</p>
						{#if pull?.summary.autoMerge?.enabled}
							<p class="text-muted">Auto-merge is on</p>
						{/if}
					{/snippet}
					{@render box('Merge', undefined, mergeBox)}
				{/if}

				{#snippet checkGroup(title: string, items: ThreadCheck[])}
					{@const checks = items.toSorted(
						(a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state)
					)}
					{@const passing = items.filter((check) => check.state === 'success').length}
					{#snippet checksBox()}
						<ul class="space-y-1">
							{#each checks.slice(0, CHECKS_SHOWN) as check, index (index)}
								<li class="flex min-w-0 items-center gap-1.5" title={CHECK[check.state].label}>
									<span
										class={[CHECK[check.state].icon, CHECK[check.state].tone, 'size-4 shrink-0']}
									></span>
									<!-- eslint-disable svelte/no-navigation-without-resolve -- upstream -->
									{#if check.url}
										<a
											href={check.url}
											target="_blank"
											rel="noreferrer"
											class="truncate hover:text-ink"
										>
											{check.name}
										</a>
									{:else}<span class="truncate">{check.name}</span>{/if}
									<!-- eslint-enable svelte/no-navigation-without-resolve -->
								</li>
							{/each}
						</ul>
						{#if checks.length > CHECKS_SHOWN}
							<p class="text-muted">and {checks.length - CHECKS_SHOWN} more</p>
						{/if}
					{/snippet}
					{@render box(title, `${passing}/${checks.length}`, checksBox)}
				{/snippet}
				{#if pull?.checks.length}{@render checkGroup('Checks', pull.checks)}{/if}
				{#if pull?.summary.commitChecks?.length}
					{@render checkGroup('Commit checks', pull.summary.commitChecks)}
				{/if}
				{#if pull?.summary.otherChecks?.length}
					{@render checkGroup('Other checks', pull.summary.otherChecks)}
				{/if}

				{#if pull?.reviewers.length}
					{#snippet reviewersBox()}
						<ul class="space-y-1">
							{#each pull.reviewers as reviewer (reviewer.login)}
								<li class="flex min-w-0 items-center justify-between gap-2">
									<span class="truncate">@{reviewer.login}</span>
									<span
										class={[
											REVIEWER[reviewer.state].icon,
											REVIEWER[reviewer.state].tone,
											'size-4 shrink-0'
										]}
										title={REVIEWER[reviewer.state].label}
										role="img"
										aria-label={REVIEWER[reviewer.state].label}
									></span>
								</li>
							{/each}
						</ul>
					{/snippet}
					{@render box('Reviewers', undefined, reviewersBox)}
				{/if}

				{#if pull?.summary.stats && (pull.summary.stats.additions !== undefined || pull.summary.stats.files !== undefined)}
					{@const stats = pull.summary.stats}
					{#snippet changesBox()}
						{#if stats.additions !== undefined && stats.deletions !== undefined}
							<p class="font-medium tabular-nums">
								<span class="text-ok">+{stats.additions}</span>
								<span class="text-danger">−{stats.deletions}</span>
							</p>
						{/if}
						<p class="text-muted">
							{[
								stats.files !== undefined && plural(stats.files, 'file'),
								stats.commits !== undefined && plural(stats.commits, 'commit')
							]
								.filter(Boolean)
								.join(' · ')}
						</p>
					{/snippet}
					{@render box('Changes', undefined, changesBox)}
				{/if}

				{#if thread.linked.length}
					{#snippet linkedBox()}
						<ul class="space-y-1">
							{#each thread.linked as other (other.kind + other.number)}
								{@const otherSign = signOf({ ...other, draft: false, url: '' })}
								<li>
									<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved by the caller -->
									<a href={hrefOf(other)} class="flex min-w-0 items-center gap-1.5 hover:text-ink">
										<span class={[otherSign.icon, inks[otherSign.tone], 'size-4 shrink-0']}></span>
										<span class="truncate">{other.title}</span>
										<span class="shrink-0 text-faint tabular-nums">#{other.number}</span>
									</a>
								</li>
							{/each}
						</ul>
					{/snippet}
					{@render box(item.kind === 'pull' ? 'Closes' : 'Pull requests', undefined, linkedBox)}
				{/if}

				{#if thread.assignees.length}
					{#snippet assigneesBox()}
						<p>{thread.assignees.map((login) => `@${login}`).join(', ')}</p>
					{/snippet}
					{@render box('Assignees', undefined, assigneesBox)}
				{/if}

				{#if thread.labels.length || thread.type}
					{#snippet labelsBox()}
						<div class="flex flex-wrap gap-1.5">
							{#if thread.type}<Badge tone="accent">{thread.type}</Badge>{/if}
							{#each thread.labels as label (label)}<Badge>{label}</Badge>{/each}
						</div>
					{/snippet}
					{@render box('Labels', undefined, labelsBox)}
				{/if}

				{#if thread.milestone}
					{@const milestone = thread.milestone}
					{#snippet milestoneBox()}
						<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved by the caller -->
						<a href={milestoneHref(milestone)} class="hover:text-ink">{milestone.title}</a>
					{/snippet}
					{@render box('Milestone', undefined, milestoneBox)}
				{/if}

				{#if thread.participants.length}
					{#snippet participantsBox()}
						<p class="text-muted">
							{thread.participants.map((login) => `@${login}`).join(', ')}
						</p>
					{/snippet}
					{@render box('Participants', String(thread.participants.length), participantsBox)}
				{/if}
			</aside>
		</div>
	</div>
{/if}
