<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import type { ListFilter } from '@geordi/upstream';
	import RepositoryHome from '#lib/components/RepositoryHome.svelte';
	import RepositoryList from '#lib/components/RepositoryList.svelte';
	import { follow } from '#lib/live.svelte.ts';
	import type { RepositoryListView, RepositoryView } from '#lib/server/views.ts';
	import { repositoryLinks } from '#lib/repository-links.svelte.ts';
	import RepositoryMilestones from '#lib/components/RepositoryMilestones.svelte';
	import Page from '#lib/ui/Page.svelte';
	import { forgeName } from '#lib/forges.ts';
	import { problemOf } from '#lib/problem.ts';
	import {
		getRepositoryMilestones,
		refreshRepository,
		refreshRepositoryList
	} from '../../repos.remote';

	let { data } = $props();

	const home = follow<RepositoryView>('repository', () => data.id);

	const base = $derived(resolve('/repos/[id]', { id: data.id }));
	const TABS = [
		{ id: 'overview', label: 'Overview' },
		{ id: 'pulls', label: 'Pull requests' },
		{ id: 'issues', label: 'Issues' },
		{ id: 'milestones', label: 'Milestones' }
	] as const;
	const tab = $derived(
		TABS.find((t) => t.id === page.url.searchParams.get('tab'))?.id ?? 'overview'
	);
	/** Milestones only where the repository has some (or someone was sent there). */
	const tabs = $derived(
		TABS.filter(
			(t) => t.id !== 'milestones' || tab === 'milestones' || !!home.current?.overview?.milestones
		)
	);
	const kind = $derived(tab === 'issues' ? 'issue' : 'pull');

	const links = repositoryLinks(() => data.id);
	const { workspacesOf, hrefOf, startFrom } = links;

	/**
	 * The list's filter, what is typed into its search, and the pages shown so far: each tab
	 * starts on the open ones. Open lists come whole and are searched as they are shown; the
	 * closed ones are searched by the forge, once typing pauses.
	 */
	let filter = $state<ListFilter>('open');
	let query = $state('');
	let search = $state('');
	$effect(() => {
		const typed = filter === 'closed' ? query.trim() : '';
		const pause = setTimeout(() => (search = typed), typed ? 300 : 0);
		return () => clearTimeout(pause);
	});
	const list = $derived([data.id, kind, filter, filter === 'closed' ? search : ''] as const);
	const listKey = $derived(JSON.stringify(list));
	let more = $state.raw<{ key: string; snapshot: RepositoryListView }>();
	const count = $derived(more?.key === listKey ? more.snapshot.pages.length + 1 : 1);
	const listRequest = $derived([...list, count] as const);
	const key = $derived(JSON.stringify(listRequest));
	const live = follow<RepositoryListView>('repoList', () =>
		tab === 'issues' || tab === 'pulls' ? key : undefined
	);
	const current = $derived(live.current?.key === key ? live.current : undefined);
	let lastLoaded = $state.raw<RepositoryListView>();
	$effect(() => {
		if (current?.pages.length) lastLoaded = current;
	});
	const snapshot = $derived(
		current?.pages.length
			? current
			: lastLoaded?.key === key
				? lastLoaded
				: more?.key === listKey
					? more.snapshot
					: undefined
	);
	const searching = $derived(filter === 'closed' && query.trim() !== search);
	const pages = $derived(snapshot?.pages.length ? snapshot.pages : [undefined]);
	let manual = $state.raw<{
		key: string;
		pending?: boolean;
		problem?: string;
		at?: RepositoryListView;
	}>();
	const problem = $derived(
		(manual?.key === key && manual.at === current ? manual.problem : undefined) ??
			live.error?.message ??
			current?.problem
	);
	const looking = $derived(!current || current.looking || (manual?.key === key && manual.pending));

	async function refreshList() {
		const request = { key, pending: true };
		manual = request;
		try {
			await refreshRepositoryList([...listRequest]);
			if (manual === request) manual = undefined;
		} catch (error) {
			if (manual === request)
				manual = {
					key: request.key,
					at: current,
					problem: problemOf(error, 'Could not refresh this list.')
				};
		}
	}

	function showMore() {
		if (!current) return;
		if (current.pages.length < count) void refreshList();
		else more = { key: listKey, snapshot: current };
	}

	const upstream = $derived(home.current?.overview);
	const milestonesQuery = $derived(tab === 'milestones' ? getRepositoryMilestones(data.id) : null);
	const milestones = $derived(milestonesQuery?.current);
</script>

<Page title={home.current?.name ?? data.name} width="wide" contentTitle>
	<!-- eslint-disable svelte/no-navigation-without-resolve -- the resolved page with its tab, and the repository upstream -->
	<div class="flex items-center gap-1">
		<nav aria-label="Repository" class="flex items-center gap-1">
			{#each tabs as { id, label } (id)}
				<a
					href={id === 'overview' ? base : `${base}?tab=${id}`}
					aria-current={tab === id ? 'page' : undefined}
					class={['item h-8 px-3', tab === id ? 'tab-active font-medium' : 'tab-inactive']}
				>
					{label}
				</a>
			{/each}
		</nav>
		{#if upstream?.webUrl}
			<a
				href={upstream.webUrl}
				target="_blank"
				rel="noreferrer"
				class="ml-auto quiet-action inline-flex items-center gap-1.5"
			>
				On {forgeName(upstream.forge)}
				<span class="icon-[lucide--external-link] size-4"></span>
			</a>
		{/if}
	</div>

	<!-- eslint-enable svelte/no-navigation-without-resolve -->

	{#if tab === 'overview'}
		<RepositoryHome
			home={home.current}
			workspaces={links.workspaces}
			{workspacesOf}
			{hrefOf}
			newWorkspace={`${resolve('/')}?repo=${data.id}`}
			{startFrom}
			onretry={() => refreshRepository(data.id)}
		/>
	{:else if tab === 'milestones'}
		<RepositoryMilestones {milestones} hrefOf={links.milestoneHref} />
	{:else}
		{#key tab}
			<RepositoryList
				{kind}
				bind:filter
				bind:query
				{searching}
				{problem}
				{pages}
				{looking}
				canRefresh={live.connected && !searching}
				onrefresh={refreshList}
				onmore={showMore}
				{workspacesOf}
				{hrefOf}
				{startFrom}
			/>
		{/key}
	{/if}
</Page>
