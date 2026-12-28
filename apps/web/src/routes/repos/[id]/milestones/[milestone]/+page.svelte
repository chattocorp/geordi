<script lang="ts">
	import { resolve } from '$app/paths';
	import Loading from '@geordi/ui/Loading.svelte';
	import type { ListFilter } from '@geordi/upstream';
	import Markdown from '#lib/components/Markdown.svelte';
	import MilestoneProgress from '#lib/components/MilestoneProgress.svelte';
	import RepositoryList from '#lib/components/RepositoryList.svelte';
	import { forgeName } from '#lib/forges.ts';
	import { fromForge } from '#lib/forge-markdown.ts';
	import { follow } from '#lib/live.svelte.ts';
	import { dueOf } from '#lib/milestones.ts';
	import { repositoryLinks } from '#lib/repository-links.svelte.ts';
	import type { RepositoryView } from '#lib/server/views.ts';
	import Page from '#lib/ui/Page.svelte';
	import { getMilestone } from '../../../../repos.remote';

	let { data } = $props();

	const links = repositoryLinks(() => data.id);
	const home = follow<RepositoryView>('repository', () => data.id);
	const asked = $derived(getMilestone({ id: data.id, milestone: data.milestone }));
	const read = $derived(asked.current);
	const milestone = $derived(read && 'milestone' in read ? read.milestone : undefined);
	const due = $derived(milestone && dueOf(milestone));

	/** What is shown: its open issues and pull requests, or those that are done. */
	let filter = $state<ListFilter>('open');
	let query = $state('');
	const pages = $derived(
		read === undefined
			? [undefined]
			: 'problem' in read
				? [read]
				: [
						{
							items: read.items.filter((item) =>
								filter === 'closed' ? item.state !== 'open' : item.state === 'open'
							),
							truncated: read.truncated
						}
					]
	);
</script>

<Page title={milestone?.title ?? 'Milestone'} width="wide" contentTitle>
	{#snippet description()}
		<a href={resolve('/repos/[id]', { id: data.id })} class="hover:text-ink">{data.name}</a>
		· Milestone
	{/snippet}

	{#if read === undefined}
		<div class="card"><Loading /></div>
	{:else if 'problem' in read}
		<p class="flex items-center gap-2 text-sm text-muted" role="status">
			<span class="icon-[lucide--cloud-off] size-4 shrink-0"></span>{read.problem}
		</p>
	{:else if milestone}
		<header class="grid gap-x-8 gap-y-4 sm:grid-cols-3">
			<div class="min-w-0 space-y-2 sm:col-span-2">
				<p class="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
					{#if due}<span class={due.overdue ? 'text-danger' : ''}>{due.text}</span>{/if}
					<!-- eslint-disable svelte/no-navigation-without-resolve -- upstream -->
					{#if milestone.url}
						<a
							href={milestone.url}
							target="_blank"
							rel="noreferrer"
							class="quiet-action inline-flex items-center gap-1.5"
						>
							On {forgeName(home.current?.overview?.forge)}
							<span class="icon-[lucide--external-link] size-4"></span>
						</a>
					{/if}
					<!-- eslint-enable svelte/no-navigation-without-resolve -->
				</p>
				{#if milestone.description}
					<Markdown text={fromForge(milestone.description)} />
				{/if}
			</div>
			<div class="self-start"><MilestoneProgress {milestone} /></div>
		</header>

		<RepositoryList
			kind="all"
			bind:filter
			bind:query
			{pages}
			onmore={() => {}}
			workspacesOf={links.workspacesOf}
			hrefOf={links.hrefOf}
			startFrom={links.startFrom}
		/>
	{/if}
</Page>
