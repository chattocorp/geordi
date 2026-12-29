<script lang="ts" module>
	import type { RepositoryItem, Why } from '@geordi/upstream';
	import type { WorkspaceStanding } from '@geordi/ui/actions';
	import { goto } from '$app/navigation';
	import { contextMenu, openMenu, type MenuItem } from '#lib/ui/menu.svelte.ts';

	export type WorkspaceLink = { id: string; title: string; href: string };

	/** The workspaces that work on an item, as a menu to open one from. */
	export const workspaceMenu = (workspaces: WorkspaceLink[]): MenuItem[] =>
		workspaces.map(({ title, href }) => ({
			label: title,
			icon: 'icon-[lucide--panels-top-left]',
			// eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved by the caller
			onselect: () => void goto(href)
		}));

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
		'checks-unknown': {
			label: 'Checks unknown',
			icon: 'icon-[lucide--circle-help]',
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
	 * title, and who opened it when. It opens at `href`: its page here. `workspaces` are
	 * those that work on it, `start` is where to start one on an issue: one action beside it,
	 * and what else there is in its context menu.
	 */
	let {
		item,
		href,
		highlight = [],
		workspaces = [],
		start,
		now = Date.now()
	}: {
		item: RepositoryItem;
		href: string;
		/** Where in its title a search found what was typed. */
		highlight?: number[];
		workspaces?: WorkspaceLink[];
		start?: string;
		now?: number;
	} = $props();

	const sign = $derived(signOf(item));
	/* eslint-disable svelte/no-navigation-without-resolve -- resolved by the caller */
	const choices = (): MenuItem[] => [
		...workspaceMenu(workspaces),
		...(start
			? [
					'separator' as const,
					{
						label: 'Start another workspace',
						icon: 'icon-[lucide--plus]',
						onselect: () => void goto(start)
					}
				]
			: [])
	];
	/* eslint-enable svelte/no-navigation-without-resolve */
	const when = $derived(item.state === 'open' ? item.createdAt : item.updatedAt);
</script>

<li
	class="flex items-center gap-1"
	{@attach contextMenu(() => (workspaces.length && start ? choices() : []))}
>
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
	{#if workspaces.length > 1}
		<button
			type="button"
			aria-haspopup="menu"
			class="mr-2 indicator-action tone-accent hover:bg-current/20"
			onclick={(event) => openMenu(event.currentTarget, choices())}
		>
			<span class="icon-[lucide--panels-top-left] size-4 shrink-0"></span>Open workspace…
		</button>
	{:else if workspaces.length}
		<a href={workspaces[0].href} class="mr-2 indicator-action tone-accent hover:bg-current/20">
			<span class="icon-[lucide--panels-top-left] size-4 shrink-0"></span>Open workspace
		</a>
	{:else if start}
		<a href={start} class="mr-2 indicator-action bg-sunken text-ink hover:bg-hover">
			<span class="icon-[lucide--plus] size-4 shrink-0"></span>Start workspace
		</a>
	{/if}
	<!-- eslint-enable svelte/no-navigation-without-resolve -->
</li>
