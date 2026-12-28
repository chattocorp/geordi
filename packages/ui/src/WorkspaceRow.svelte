<script lang="ts">
	import type { Snippet } from 'svelte';
	import WorkspaceActivity from './WorkspaceActivity.svelte';
	import type { ActivityId, WorkspaceAction, WorkspaceStanding } from './actions.ts';
	import RowLabel from './RowLabel.svelte';

	import QuestionLink from './QuestionLink.svelte';
	import StandingIcon from './StandingIcon.svelte';
	import StatusIcon from './StatusIcon.svelte';

	let {
		title,
		description,
		href,
		parentTitle,
		parentHref,
		icon,
		beforeTitle,
		beforeStanding,
		attention,
		sidebar = false,
		size = 'base',
		current = false,
		leaving = false,
		highlighted = false,
		unread = false,
		asking = false,
		waiting = false,
		working = false,
		busyOnly = false,
		locked = false,
		snoozed = false,
		progress,
		standing = null,
		actions = [],
		fold,
		onaction,
		wrap = false
	}: {
		title: string;
		description?: string;
		href?: string;
		parentTitle?: string;
		parentHref?: string;
		/** What it is, where it is not a branch: an Iconify class, or a picture (its repository's). */
		icon?: string | Snippet;
		beforeTitle?: Snippet;
		/** What sits at the row's end, before its standing (a pull request's number, in the sidebar). */
		beforeStanding?: Snippet;
		/** A link to work that needs the person, when no direct action is available. */
		attention?: Snippet;
		sidebar?: boolean;
		size?: 'sm' | 'base';
		current?: boolean;
		leaving?: boolean;
		highlighted?: boolean;
		unread?: boolean;
		/** Whether an agent waits for the person's answer; a path where it isn't this row's own (one folded under it). */
		asking?: boolean | string;
		waiting?: boolean;
		working?: boolean;
		/** Limit the trailing indicator to the working spinner. */
		busyOnly?: boolean;
		/** Whether a person locked it against archiving (FDR-015): shown in the status slot while it has no other status. */
		locked?: boolean;
		/** Show the moon status and a quieter title for a snoozed workspace. */
		snoozed?: boolean;
		progress?: ActivityId;
		standing?: WorkspaceStanding | null;
		actions?: WorkspaceAction[];
		fold?: { count: number; folded: boolean; toggle(): void };
		onaction?: (action: WorkspaceAction) => void;
		/** Whether a long title wraps; else it is cut short (the sidebar). */
		wrap?: boolean;
	} = $props();

	// Only promote the main action. Routine publishing stays inside the workspace.
	const pillColors: Partial<Record<WorkspaceAction['id'], string>> = $derived({
		'merge-pull': standing?.tone === 'ok' ? 'tone-ok' : 'bg-sunken text-muted',
		'resolve-conflicts': 'tone-danger',
		'fix-checks': 'tone-danger',
		'address-review': 'tone-danger',
		archive: 'tone-merged'
	});

	const primary = $derived(actions.find((action) => !action.aside));
	// how many of a goal’s pull requests have merged says more than its own action (FDR-024)
	const pillColor = $derived(
		standing && !standing.merged && primary && onaction && pillColors[primary.id]
	);
	const visibleStanding = $derived(standing?.tone === 'accent' ? null : standing);

	let submitting = $state<WorkspaceAction['id']>();
	const activity = $derived(
		working && !waiting ? 'working' : leaving ? 'archive' : (progress ?? submitting)
	);

	const asksByLink = $derived(!busyOnly && (typeof asking === 'string' || (asking && !!href)));

	async function activate(action: WorkspaceAction) {
		submitting = action.id;
		try {
			await onaction?.(action);
		} finally {
			submitting = undefined;
		}
	}
</script>

<!-- the whole row is the item: the link, and what appears beside it on hover. Where a long
     title wraps (`wrap`), what is beside it stays level with its first line -->
<div
	data-outline-row
	class={[
		'group relative item pr-1',
		sidebar && 'group/sidebar-row',
		size === 'sm' ? 'text-xs' : 'text-base',
		// on its way out: it shows, and there is nothing more to do with it
		leaving && 'pointer-events-none',
		current && 'item-active',
		// it came to rest out of sight, and they haven't looked since
		unread && 'font-semibold text-ink',
		highlighted && 'bg-hover text-ink',
		// put aside for later: quieter, until it is looked at
		snoozed && !current && !unread && !highlighted && 'text-faint'
	]}
>
	<!-- one with its own folded under it shows the link as its icon, which turns into the fold on hover -->
	{#if parentHref && !fold}
		{@const label = parentTitle ? `Open parent workspace: ${parentTitle}` : 'Open parent workspace'}
		<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- caller passes a resolved URL -->
		<a
			href={parentHref}
			class={[
				'ml-1.5 grid size-5 shrink-0 place-items-center self-start rounded-control text-faint hover:text-ink focus-visible:text-ink',
				size === 'sm' ? 'mt-1' : 'mt-1.5'
			]}
			aria-label={label}
			title={label}
			draggable="false"
		>
			<span class="icon-[lucide--link] size-4"></span>
		</a>
	{/if}
	<div class="relative flex min-w-0 flex-1">
		<RowLabel
			{title}
			{description}
			{href}
			{current}
			icon={parentHref && !fold && !waiting ? undefined : statusIcon}
			{beforeTitle}
			hint={parentTitle ? `Reports to "${parentTitle}"` : undefined}
			fold={leaving ? undefined : fold}
			{wrap}
			class={`${size === 'sm' ? 'py-0.5' : 'py-1'}${parentHref && !fold && !waiting ? ' pl-0' : ''}`}
		/>
	</div>
	{#if beforeStanding}
		<span
			data-row-extra
			class={[
				'flex h-6 shrink-0 items-center self-start',
				'@max-xs/sidebar:group-has-[.labelled]/sidebar-row:hidden',
				size === 'sm' ? 'mt-0.5' : 'mt-1'
			]}
		>
			{@render beforeStanding()}
		</span>
	{/if}
	<!-- A standing gives way to its action on hover or keyboard focus. -->
	<span
		data-row-actions
		class={[
			'h-6 min-w-6 self-start',
			snoozed || asking ? 'flex shrink-0 items-center gap-1' : 'grid shrink-0 place-items-center',
			size === 'sm' ? 'mt-0.5' : 'mt-1'
		]}
	>
		<!-- others can be at work while one waits for an answer: the question doesn't hide them -->
		{#if (busyOnly || asking) && activity === 'working'}
			<!-- makes room for the title while the question's link is open -->
			<span class={['contents', asksByLink && !sidebar && 'reveal:hidden']}>
				<WorkspaceActivity {activity} />
			</span>
		{/if}
		{#if busyOnly}
			<!-- the spinner above is all it shows -->
		{:else if asksByLink}
			<QuestionLink
				labelled={sidebar}
				workspaceHref={typeof asking === 'string' ? asking : href!}
			/>
		{:else if asking}
			<StatusIcon tone="accent" label="Waiting for your answer">
				<span class="icon-[lucide--message-circle-question] size-4"></span>
			</StatusIcon>
		{:else if activity === 'working' && attention}
			{@render attention()}
		{:else if activity === 'working' && visibleStanding?.tone === 'danger'}
			<StandingIcon standing={visibleStanding} />
		{:else if activity}
			<WorkspaceActivity {activity} />
		{:else if primary && pillColor}
			<button
				type="button"
				class={[
					'indicator-action hover:bg-current/20',
					sidebar && primary.id !== 'archive' && 'labelled',
					pillColor
				]}
				aria-label="{primary.label} — {title}"
				title={visibleStanding?.label ?? primary.label}
				onclick={() => activate(primary)}
			>
				<span class={[primary.icon, 'size-4 shrink-0']}></span>
				{primary.label}
			</button>
		{:else if attention}
			{@render attention()}
		{:else if visibleStanding?.activity}
			<WorkspaceActivity activity={visibleStanding.activity} />
		{:else if visibleStanding}
			<StandingIcon standing={visibleStanding} />
		{:else if locked && !waiting}
			<StatusIcon label="Locked: can't be archived">
				<span class="icon-[heroicons--lock-closed-solid] size-4"></span>
			</StatusIcon>
		{/if}
		<!-- a narrow row has no room for a third sign; its title stays faint -->
		{#if snoozed && !(asking && activity === 'working')}
			<StatusIcon tone="faint" label="Snoozed">
				<span class="icon-[lucide--moon] size-4"></span>
			</StatusIcon>
		{/if}
	</span>
</div>
{#snippet statusIcon()}
	{#if waiting}
		<span class="icon-[lucide--clock] size-4" role="img" aria-label="Waiting for daemon"></span>
	{:else if typeof icon === 'function'}
		{@render icon()}
	{:else if icon}
		<span class={[icon, 'size-4 text-faint']}></span>
	{:else if parentHref && fold}
		<span class="icon-[lucide--link] size-4 text-faint"></span>
	{:else}
		<span class="icon-[lucide--git-branch] size-4 text-faint"></span>
	{/if}
{/snippet}
