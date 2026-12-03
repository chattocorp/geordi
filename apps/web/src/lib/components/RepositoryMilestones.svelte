<script lang="ts">
	import Disclosure from '@geordi/ui/Disclosure.svelte';
	import Loading from '@geordi/ui/Loading.svelte';
	import type { RepositoryMilestone } from '@geordi/upstream';
	import { dueOf } from '#lib/milestones.ts';
	import MilestoneProgress from './MilestoneProgress.svelte';

	/**
	 * A repository's milestones (FDR-013): the open ones, the soonest due first, each with
	 * how far it is; the closed ones folded beneath. Each opens on a page of its own (`hrefOf`).
	 */
	let {
		milestones,
		hrefOf,
		now = Date.now()
	}: {
		milestones: { milestones: RepositoryMilestone[] } | { problem: string } | undefined;
		hrefOf: (milestone: RepositoryMilestone) => string;
		now?: number;
	} = $props();

	const list = $derived(milestones && 'milestones' in milestones ? milestones.milestones : []);
	const open = $derived(list.filter((milestone) => milestone.state === 'open'));
	const closed = $derived(list.filter((milestone) => milestone.state === 'closed'));
	const firstLine = (text: string | undefined) => text?.trim().split('\n')[0];
</script>

{#snippet rows(items: RepositoryMilestone[])}
	<ul class="card-list">
		{#each items as milestone (milestone.id)}
			{@const due = dueOf(milestone, now)}
			<li>
				<!-- eslint-disable svelte/no-navigation-without-resolve -- resolved by the caller -->
				<a
					href={hrefOf(milestone)}
					class="item grid gap-x-6 gap-y-2 px-3 py-3 focus-visible:bg-hover sm:grid-cols-3"
				>
					<span class="min-w-0 space-y-0.5 sm:col-span-2">
						<span class="block truncate font-medium text-ink">{milestone.title}</span>
						<span class="block truncate">
							{#if due}<span class={due.overdue ? 'text-danger' : ''}>{due.text}</span>{/if}
							{#if due && firstLine(milestone.description)}·{/if}
							{firstLine(milestone.description) ?? ''}
						</span>
					</span>
					<span class="min-w-0 self-center"><MilestoneProgress {milestone} /></span>
				</a>
				<!-- eslint-enable svelte/no-navigation-without-resolve -->
			</li>
		{/each}
	</ul>
{/snippet}

{#if milestones === undefined}
	<div class="card"><Loading label="Loading milestones…" /></div>
{:else if 'problem' in milestones}
	<p class="flex items-center gap-2 text-sm text-muted" role="status">
		<span class="icon-[lucide--cloud-off] size-4 shrink-0"></span>{milestones.problem}
	</p>
{:else}
	<div class="space-y-6">
		{#if open.length}
			{@render rows(open)}
		{:else}
			<p class="empty">No open milestones.</p>
		{/if}
		{#if closed.length}
			<Disclosure summaryClass="label cursor-pointer py-1 hover:text-ink">
				{#snippet heading()}Closed <span class="font-normal text-faint">
						{closed.length}
					</span>{/snippet}
				<div class="pt-2">{@render rows(closed)}</div>
			</Disclosure>
		{/if}
	</div>
{/if}
