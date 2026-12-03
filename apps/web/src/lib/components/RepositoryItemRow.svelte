<script lang="ts" module>
	import type { RepositoryItem, Why } from '@geordi/upstream';
	import type { WorkspaceStanding } from '@geordi/ui/actions';

	type Sign = { label: string; icon: string; tone: WorkspaceStanding['tone'] };

	/** Why an item is there, as its sign says it. */
	export const WHY: Record<Why, Sign> = {
		'review-requested': { label: 'Review requested', icon: 'icon-[lucide--eye]', tone: 'accent' },
		'changes-requested': {
			label: 'Changes requested',
			icon: 'icon-[lucide--message-square-warning]',
			tone: 'danger'
		},
		'checks-failing': { label: 'Checks failing', icon: 'icon-[lucide--circle-x]', tone: 'danger' },
		conflicts: {
			label: 'Conflicts with its base',
			icon: 'icon-[lucide--triangle-alert]',
			tone: 'danger'
		},
		assigned: { label: 'Assigned to you', icon: 'icon-[lucide--user-round]', tone: 'accent' },
		ready: { label: 'Ready to merge', icon: 'icon-[lucide--git-merge]', tone: 'ok' },
		'checks-running': {
			label: 'Checks running',
			icon: 'icon-[lucide--circle-dashed]',
			tone: 'neutral'
		},
		'awaiting-review': {
			label: 'Waiting for review',
			icon: 'icon-[lucide--clock]',
			tone: 'neutral'
		}
	};

	/** What an item is, where nothing more is said about it. */
	export function signOf(item: RepositoryItem): Sign {
		if (item.why) return WHY[item.why];
		if (item.kind === 'issue')
			return item.state === 'open'
				? { label: 'Open issue', icon: 'icon-[lucide--circle-dot]', tone: 'ok' }
				: { label: 'Closed issue', icon: 'icon-[lucide--circle-check-big]', tone: 'merged' };
		if (item.state === 'merged')
			return { label: 'Merged', icon: 'icon-[lucide--git-merge]', tone: 'merged' };
		if (item.state === 'closed')
			return { label: 'Closed', icon: 'icon-[lucide--git-pull-request-closed]', tone: 'danger' };
		return item.draft
			? { label: 'Draft', icon: 'icon-[lucide--git-pull-request-draft]', tone: 'neutral' }
			: { label: 'Open', icon: 'icon-[lucide--git-pull-request]', tone: 'ok' };
	}
</script>

<script lang="ts">
	import StatusIcon from '@geordi/ui/StatusIcon.svelte';
	import { relativeAge } from '#lib/format.ts';
	import { fuzzySegments } from '#lib/fuzzy.ts';

	/**
	 * An issue or pull request in a repository's lists: what it is (or why it is there), its
	 * title, and who opened it when. It opens at `href`: its page here. `workspace` is the workspace whose
	 * pull request it is, `start` where to start one on an issue: each an action beside it.
	 */
	let {
		item,
		href,
		highlight = [],
		workspace,
		start,
		now = Date.now()
	}: {
		item: RepositoryItem;
		href: string;
		/** Where in its title a search found what was typed. */
		highlight?: number[];
		workspace?: string;
		start?: string;
		now?: number;
	} = $props();

	const sign = $derived(signOf(item));
	const when = $derived(item.state === 'open' ? item.createdAt : item.updatedAt);
</script>

<li class="flex items-center gap-1">
	<!-- eslint-disable svelte/no-navigation-without-resolve -- resolved by the caller -->
	<a {href} class="item min-w-0 flex-1 items-start gap-2 px-2 py-2 focus-visible:bg-hover">
		<StatusIcon tone={sign.tone} label={sign.label}>
			<span class={[sign.icon, 'size-4']}></span>
		</StatusIcon>
		<span class="min-w-0 flex-1 py-0.5">
			<span class="block truncate font-medium text-ink">
				{#each fuzzySegments(item.title, highlight) as segment, at (at)}
					{#if segment.hit}<mark class="bg-transparent font-semibold text-accent-ink">
							{segment.text}
						</mark>{:else}{segment.text}{/if}
				{/each}
			</span>
			<span class="block truncate">
				{#if item.why}{sign.label} ·{/if}
				<span class="tabular-nums">#{item.number}</span>
				{#if item.author}by @{item.author}{/if}
				{#if when}·
					<time datetime={when} title={new Date(when).toLocaleString()}>
						{relativeAge(when, now)}
					</time>{/if}
			</span>
		</span>
	</a>
	{#if workspace}
		<a href={workspace} class="mr-2 indicator-action tone-accent hover:bg-current/20">
			<span class="icon-[lucide--panels-top-left] size-4 shrink-0"></span>Open workspace
		</a>
	{:else if start}
		<a href={start} class="mr-2 indicator-action bg-sunken text-ink hover:bg-hover">
			<span class="icon-[lucide--plus] size-4 shrink-0"></span>Start workspace
		</a>
	{/if}
	<!-- eslint-enable svelte/no-navigation-without-resolve -->
</li>
