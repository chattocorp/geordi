<script lang="ts">
	import type { WorkspaceAction, WorkspaceStanding } from './actions.ts';
	import QuestionLink from './QuestionLink.svelte';
	import Button from './Button.svelte';
	import StandingIcon from './StandingIcon.svelte';
	import ButtonGroup from './ButtonGroup.svelte';
	import { cubicOut } from 'svelte/easing';
	import { prefersReducedMotion } from 'svelte/motion';
	import { fly } from 'svelte/transition';

	type Props = {
		/** Where the workspace stands, in a few words. */
		standing: WorkspaceStanding | null;
		/** Its pull request, if it has one, to link to. */
		pull?: { number: string; url: string | null } | null;
		/** What could happen next, the most pressing first. */
		actions: WorkspaceAction[];
		/**
		 * Why the forge could not be asked how the pull request stands, if it could not: what
		 * is shown is then what was last known.
		 */
		unreachable?: string | null;
		/** The displayed actions belong to a branch that is no longer checked out. */
		disabled?: boolean;
		/** The actions already under way: asked of the agent and not done yet. */
		pending?: WorkspaceAction['id'][];
		queued?: WorkspaceAction['id'][];
		/** The workspace with a question waiting for an answer. */
		askingIn?: string;
		/** Small, with only the next step: for showing many at once. */
		compact?: boolean;
		/** Actions beside an outline title. Keep labels where the row has room. */
		inline?: boolean;
		/** Keep the primary action labelled and aligned at the end of the status line. */
		stable?: boolean;
		onopenpull?(): void;
		/** Shows the checks: makes an inline standing that is about them a button. */
		onopenchecks?(): void;
		onaction(action: WorkspaceAction): void;
	};
	let {
		standing,
		pull = null,
		actions,
		unreachable = null,
		disabled = false,
		pending = [],
		queued = [],
		askingIn,
		compact = false,
		inline = false,
		stable = false,
		onopenpull,
		onopenchecks,
		onaction
	}: Props = $props();

	const primary = $derived(actions.find((action) => !action.aside));
	// Compact ribbons show the next step. Full ribbons lead with Sync whenever it is available.
	const ordered = $derived.by(() => {
		if (compact) return primary ? [primary] : [];
		// Keep Continue left of Archive even when local edits make it the primary action.
		if (!stable && actions[0]?.id === 'continue') return actions;
		const sync = actions.find((action) => action.id === 'merge-upstream');
		return [
			...(sync ? [sync] : []),
			...actions.filter((action) => action !== sync && action !== primary),
			...(primary && primary !== sync ? [primary] : [])
		];
	});
	const text = $derived(compact ? 'text-xs' : 'text-sm');
	const icon = $derived(compact ? 'size-3.5' : 'size-4');
	// small, beside a next step or a question, the colour and icon of how it stands say enough
	const worded = $derived(!compact || (ordered.length === 0 && !askingIn));
	// In compact ribbons the question icon fits beside the next step.
	const showQuestionLabel = $derived(!compact || ordered.length === 0);
	const linked = $derived(!compact && !!pull?.url);

	// What changes in the ribbon arrives: it fades in, rising a little. Not on first render.
	const arrive = () => ({
		y: 4,
		duration: prefersReducedMotion.current ? 0 : 320,
		easing: cubicOut
	});

	const quiet = $derived(!standing || standing.tone === 'neutral' || standing.tone === 'accent');
	const quietGroup = $derived(inline && quiet);
	const tones = {
		ok: 'tone-ok',
		danger: 'tone-danger',
		// something to do: quiet, like the rest; it is the next step that is in ink. Not in
		// gold, which is the reply box's (to send, and at work)
		accent: 'bg-sunken text-muted',
		merged: 'tone-merged',
		neutral: 'bg-sunken text-muted'
	};
	const ribbonTone = $derived(
		quietGroup
			? 'bg-sunken text-muted dark:bg-frame dark:text-prose'
			: tones[standing?.tone ?? 'neutral']
	);
	/** On a status line the next step has the colour of how things stand, which says enough,
	 * except of checks at work. */
	const sign = $derived(
		stable && primary && standing?.checks === undefined && !standing?.checksFailed ? null : standing
	);
	/** With no name and no number, a lone action is a circle. */
	const alone = $derived(ordered.length === 1 && ordered[0].incomingCommits === undefined);
	const filled = $derived(standing?.tone === 'ok' || standing?.tone === 'merged');
</script>

{#snippet actionButtons()}
	{#if ordered.length}
		<!-- A ribbon is coloured as a whole. In an outline only the button group is. -->
		<ButtonGroup label="Actions" inset={inline && !filled} class={inline ? ribbonTone : undefined}>
			{#each ordered as action (action.id)}
				{@const next = action === primary}
				{@const waiting = queued.includes(action.id)}
				{@const count = action.incomingCommits}
				{@const label = waiting
					? action.label + ' queued'
					: count === undefined
						? action.label
						: action.label + ' ' + count + ' incoming ' + (count === 1 ? 'commit' : 'commits')}
				<Button
					size={inline ? 'xs' : 'sm'}
					variant={next && filled ? 'primary' : 'soft'}
					tone={standing?.tone === 'merged' ? 'merged' : 'ok'}
					class={[
						inline
							? alone && !stable && !waiting
								? 'px-0 whitespace-nowrap @max-md/outline:w-6 @md/outline:px-2.5'
								: 'px-2 whitespace-nowrap first:pl-2.5 last:pr-2.5'
							: '@max-md/titlebar:size-7 @max-md/titlebar:p-0',
						waiting && 'disabled:opacity-100',
						quiet && 'text-ink',
						quietGroup && 'dark:bg-current/20 dark:hover:bg-current/30'
					]}
					aria-label={inline ? label : undefined}
					title={action.unavailable ??
						(inline
							? label + (next && standing && !sign ? ' · ' + standing.label : '')
							: action.label)}
					icon={waiting ? 'icon-[lucide--clock]' : action.icon}
					disabled={waiting || disabled || !!action.unavailable}
					busy={!waiting && pending.includes(action.id)}
					onclick={() => onaction(action)}
				>
					{#if waiting}
						<span class="@max-md/outline:hidden">{action.label} queued</span>
						<span class="@md/outline:hidden">Queued</span>
					{:else if stable && next}
						{action.label}
					{:else if inline}
						<!-- Only the next step has a name, and only where the title has room to spare. -->
						<span class={['hidden', next ? '@md/outline:inline' : '@2xl/outline:inline']}>
							{action.label}
						</span>
					{:else}
						<span class="@max-md/titlebar:sr-only">
							{action.label}
						</span>
					{/if}
					{#if count !== undefined}
						<span
							class={[
								'font-normal tabular-nums opacity-60',
								!inline && '@max-md/titlebar:sr-only',
								quietGroup && 'dark:opacity-80'
							]}
						>
							{count}
						</span>
						{#if !inline}<span class="sr-only">
								incoming {count === 1 ? 'commit' : 'commits'}
							</span>{/if}
					{/if}
				</Button>
			{/each}
		</ButtonGroup>
	{/if}
{/snippet}

<!--
	Its pull request, as a quiet pill of its own before the rest: the way to it. Then where the workspace stands and what to do about it, as one
	unit: the standing colours the whole thing, and the first action is the next step. A
	question appears at its head while an agent waits for an answer.
-->
<div
	class={[
		'flex max-w-full flex-wrap items-center',
		inline ? 'gap-1' : 'gap-2',
		compact && 'min-w-0 flex-1'
	]}
>
	{#if unreachable && !compact}
		{@const label = `The forge cannot be reached, so this is how things stood when it last could. (${unreachable})`}
		<span
			class="icon-[lucide--cloud-off] size-4 shrink-0 text-muted"
			role="img"
			aria-label={label}
			title={label}
			in:fly={arrive()}
		></span>
	{/if}
	{#if pull && onopenpull}
		<div
			class="inline-flex h-9 shrink-0 items-stretch rounded-full bg-sunken text-muted"
			in:fly={arrive()}
		>
			<button
				type="button"
				class={[
					'inline-flex items-center gap-1.5 rounded-full leading-none font-medium tabular-nums hover:text-ink',
					text,
					compact ? 'pl-2.5' : 'pl-3',
					linked ? 'pr-0.5' : compact ? 'pr-2.5' : 'pr-3'
				]}
				title={`Show pull request #${pull.number} in this workspace`}
				onclick={onopenpull}
			>
				<span class={['icon-[lucide--git-pull-request]', icon]}></span>
				<span class="@max-md/titlebar:sr-only">#{pull.number}</span>
			</button>
			{#if linked && pull.url}
				<a
					href={pull.url}
					target="_blank"
					rel="external noreferrer"
					class={[
						'inline-flex items-center rounded-full pl-1 hover:text-ink',
						compact ? 'pr-2.5' : 'pr-3'
					]}
					aria-label={`Open pull request #${pull.number} in browser`}
					title="Open in browser"
				>
					<span class={['icon-[lucide--external-link]', icon]}></span>
				</a>
			{/if}
		</div>
	{/if}
	{#if inline && (sign || ordered.length)}
		<div role="group" aria-label="Next steps" class="flex items-center gap-1">
			{#if sign}
				{#if sign.hint}
					<Button
						variant="ghost"
						size="sm"
						label={sign.label}
						title={sign.hint.text}
						href={sign.hint.href}
						target="_blank"
						rel="external noreferrer"
						icon={sign.icon}
					/>
				{:else if onopenchecks && (sign.checks !== undefined || sign.checksFailed)}
					<button
						type="button"
						class="rounded-control hover:bg-hover"
						aria-label={sign.label + ' · Show checks'}
						onclick={onopenchecks}
					>
						<StandingIcon standing={sign} />
					</button>
				{:else}
					<StandingIcon standing={sign} />
				{/if}
			{/if}
			{@render actionButtons()}
		</div>
	{:else if standing || ordered.length > 0 || askingIn}
		<!-- a new standing or next step is a new ribbon -->
		{#key `${standing?.label}|${primary?.id}`}
			<div
				in:fly={arrive()}
				role="group"
				aria-label="Next steps"
				class={[
					// as tall when small: the pill frames its buttons (`h-7`) all round
					'inline-flex min-h-9 max-w-full shrink-0 flex-wrap items-center gap-1 rounded-full py-1',
					text,
					standing || askingIn ? (compact ? 'pl-2.5' : 'pl-3') : 'pl-1',
					// buttons reach the end of the pill; text keeps its distance
					ordered.length > 0 ? 'pr-1' : compact ? 'pr-2.5' : 'pr-3',
					ribbonTone
				]}
			>
				{#if askingIn}
					<QuestionLink workspaceHref={askingIn} worded={showQuestionLabel} />
					{#if standing || ordered.length > 0}
						<span class={['w-px shrink-0 bg-current opacity-25', compact ? 'mx-1 h-3' : 'mx-2 h-4']}
						></span>
					{/if}
				{/if}
				{#if standing}
					{#snippet status()}
						<span class={['shrink-0', icon, standing.icon]}></span>
						{#if worded}
							<span class="@max-2xl/titlebar:sr-only">
								{standing.label}
							</span>
						{/if}
					{/snippet}
					{#if standing.hint && !compact}
						<a
							href={standing.hint.href}
							target="_blank"
							rel="external noreferrer"
							title={standing.hint.text}
							class="inline-flex items-center gap-2 pr-1.5 font-medium whitespace-nowrap underline decoration-current/40 decoration-dotted underline-offset-4 hover:text-ink"
						>
							{@render status()}
						</a>
					{:else}
						<span
							class="inline-flex items-center gap-2 pr-1.5 font-medium whitespace-nowrap"
							title={standing.label}
							role={worded ? undefined : 'img'}
							aria-label={worded ? undefined : standing.label}
						>
							{@render status()}
						</span>
					{/if}
				{/if}
				{@render actionButtons()}
			</div>
		{/key}
	{/if}
</div>
