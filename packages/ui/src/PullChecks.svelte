<script lang="ts">
	import type { PullCheck, PullRequest } from '@geordi/protocol';
	import Button from './Button.svelte';
	import { persisted } from './persisted.svelte.ts';
	import { duration } from './duration.ts';
	import { describeChecks } from './checks.ts';

	let {
		checks,
		overview = false
	}: { overview?: boolean; checks: NonNullable<PullRequest['checks']> } = $props();
	const summary = $derived(describeChecks(checks));
	const bar = {
		danger: 'bg-danger',
		ok: 'bg-ok',
		neutral: 'bg-line',
		running: 'bg-running text-running bar-running'
	};
	const states = {
		failure: { label: 'Failed', icon: 'icon-[lucide--circle-x] text-danger', order: 0 },
		pending: {
			label: 'Running',
			icon: 'icon-[lucide--circle-dot] text-running-ink motion-safe:animate-pulse',
			order: 1
		},
		success: { label: 'Passed', icon: 'icon-[lucide--circle-check] text-ok', order: 2 },
		neutral: { label: 'Neutral', icon: 'icon-[lucide--circle-minus] text-muted', order: 3 },
		unknown: { label: 'Unknown', icon: 'icon-[lucide--circle-help] text-muted', order: 4 }
	};
	const labels: Record<string, string> = {
		queued: 'Queued',
		waiting: 'Waiting',
		pending: 'Pending',
		requested: 'Requested',
		skipped: 'Skipped',
		cancelled: 'Cancelled',
		canceled: 'Cancelled',
		timed_out: 'Timed out',
		action_required: 'Action required'
	};
	const sorted = $derived(
		checks.items?.toSorted(
			(a, b) => states[a.state].order - states[b.state].order || a.name.localeCompare(b.name)
		) ?? []
	);
	function label(check: PullCheck) {
		return Object.hasOwn(labels, check.status) ? labels[check.status] : states[check.state].label;
	}
	function runningWithStart(check: PullCheck): check is PullCheck & { startedAt: number } {
		return (
			check.state === 'pending' && label(check) === 'Running' && Number.isFinite(check.startedAt)
		);
	}
	let now = $state(Date.now());
	function tick() {
		now = Date.now();
		const timer = setInterval(() => (now = Date.now()), 1000);
		return () => clearInterval(timer);
	}
	const ticking = $derived(sorted.some(runningWithStart));
	const statuses = $derived.by(() => {
		if (!sorted.length) return [{ text: summary.text, state: checks.state }];
		const groups = Object.groupBy(sorted, (check) => label(check).toLowerCase());
		return Object.entries(groups).map(([status, checks]) => ({
			text: checks!.length + ' ' + status,
			state: checks![0].state
		}));
	});
	const statusText = $derived(statuses.map((s) => s.text).join(', '));
	const preference = persisted('geordi:checks-expanded', false);
	// A busy PR opens on the checks that need attention. Leave the regular
	// workspace's disclosure preference alone.
	const attention = $derived(sorted.filter((c) => c.state === 'failure' || c.state === 'pending'));
	let open = $state<boolean>();
	let all = $state(false);
	const expanded = $derived(overview ? (open ?? attention.length > 0) : preference.current);
	const shown = $derived(overview && !all && attention.length ? attention : sorted);
	function toggle() {
		if (overview) open = !expanded;
		else preference.current = !expanded;
	}
</script>

{#snippet checksSummary()}
	<span class={['flex flex-wrap items-center gap-2 px-2 py-1', checks.url && 'mr-8']}>
		{#if sorted.length}
			<span
				aria-hidden="true"
				class={['icon-[lucide--chevron-right] size-4 shrink-0 text-muted', expanded && 'rotate-90']}
			></span>
		{/if}
		<span class="text-sm font-medium">Checks</span>
		{#if sorted.length}<span class="text-xs text-muted">{sorted.length}</span>{/if}
		{#if overview}
			<span aria-hidden="true" class="ml-auto flex flex-wrap gap-x-3 text-xs text-muted">
				{#each statuses as group (group.text)}
					<span
						class:text-danger={group.state === 'failure'}
						class:text-running-ink={group.state === 'pending'}
					>
						{group.text}
					</span>
				{/each}
			</span>
		{/if}
	</span>
	<span class="block px-2 pb-1" title={statusText}>
		<span
			role="img"
			aria-label={statusText || 'No checks'}
			class="flex h-2 gap-0.5 overflow-hidden rounded-full"
		>
			{#each summary.parts as part (part.tone)}<span
					class={[
						'transition-[flex-grow] duration-500 ease-out motion-reduce:transition-none',
						bar[part.tone]
					]}
					style:flex-grow={part.size}
				></span>{/each}
		</span>
	</span>
{/snippet}

<section aria-label="Checks" class="rounded-card bg-surface">
	<div class="relative">
		{#if sorted.length}
			<button
				type="button"
				aria-expanded={expanded}
				onclick={toggle}
				class="block w-full space-y-1 rounded-card p-2 text-left hover:bg-hover"
			>
				{@render checksSummary()}
			</button>
		{:else}
			<div class="space-y-1 p-2">{@render checksSummary()}</div>
		{/if}
		{#if checks.url}
			<Button
				variant="ghost"
				href={checks.url}
				target="_blank"
				rel="noreferrer"
				icon="icon-[lucide--external-link]"
				label="Open checks on forge"
				class="absolute top-1.5 right-1.5"
			/>
		{/if}
	</div>
	{#if expanded && sorted.length}
		<ul
			class={['px-2 pb-2', !overview && 'max-h-80 overflow-y-auto']}
			{@attach ticking ? tick : undefined}
		>
			{#each shown as check (check.id)}
				<li>
					<svelte:element
						this={check.url ? 'a' : 'div'}
						href={check.url}
						target={check.url ? '_blank' : undefined}
						rel={check.url ? 'noreferrer' : undefined}
						class={[
							'group/row flex items-center gap-2 rounded-control px-2 py-1.5',
							check.url && 'hover:bg-hover'
						]}
					>
						<span aria-hidden="true" class={['size-4 shrink-0', states[check.state].icon]}></span>
						<span
							class={[
								'min-w-0 flex-1 text-sm wrap-anywhere',
								check.url && 'group-hover/row:underline'
							]}
						>
							{check.name}
						</span>
						<span class="shrink-0 text-xs whitespace-nowrap text-muted tabular-nums">
							<span
								class:sr-only={!overview}
								class:mr-2={overview}
								class:text-danger={overview && check.state === 'failure'}
								class:text-running-ink={overview && check.state === 'pending'}
							>
								{label(check)}
							</span>
							{#if runningWithStart(check)}
								{duration(now - check.startedAt)}
							{:else if check.startedAt != null && check.completedAt != null && Number.isFinite(check.completedAt - check.startedAt)}
								{duration(check.completedAt - check.startedAt)}
							{/if}
						</span>
					</svelte:element>
				</li>
			{/each}
			{#if shown.length < sorted.length}
				<li>
					<Button variant="ghost" size="sm" onclick={() => (all = true)}>
						Show all {sorted.length} checks
					</Button>
				</li>
			{/if}
		</ul>
	{/if}
</section>
