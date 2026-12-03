<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import type { ListFilter } from '@geordi/upstream';
	import RepositoryHome from '#lib/components/RepositoryHome.svelte';
	import RepositoryList from '#lib/components/RepositoryList.svelte';
	import { follow } from '#lib/live.svelte.ts';
	import type { RepositoryView } from '#lib/server/views.ts';
	import { repositoryLinks } from '#lib/repository-links.svelte.ts';
	import RepositoryMilestones from '#lib/components/RepositoryMilestones.svelte';
	import Page from '#lib/ui/Page.svelte';
	import { forgeName } from '#lib/forges.ts';
	import {
		getRepositoryList,
		getRepositoryMilestones,
		refreshRepository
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
	const { workspaceOf, hrefOf, startFrom } = links;

	/**
	 * The list's filter, what is typed into its search, and the pages shown so far: each tab
	 * starts on the open ones. Open lists come whole and are searched as they are shown; the
	 * closed ones are searched by the forge, once typing pauses.
	 */
	let filter = $state<ListFilter>('open');
	let query = $state('');
	let search = $state('');
	/**
	 * The pages asked for beyond the first, for one list (`key`): another tab, filter or search
	 * is another list, which starts on its first page. Derived, not reset by an effect: a
	 * query must not be made again while the one before it is still coming.
	 */
	let more = $state<{ key: string; afters: string[] }>({ key: '', afters: [] });
	const key = $derived(JSON.stringify([tab, filter, search]));
	const afters = $derived([undefined, ...(more.key === key ? more.afters : [])]);
	$effect(() => {
		const typed = filter === 'closed' ? query.trim() : '';
		const pause = setTimeout(() => (search = typed), typed ? 300 : 0);
		return () => clearTimeout(pause);
	});
	const lists = $derived(
		tab === 'overview' || tab === 'milestones'
			? []
			: afters.map((after) =>
					getRepositoryList({ id: data.id, kind, filter, after, ...(search && { search }) })
				)
	);
	const pages = $derived(lists.map((list) => list.current));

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
			{workspaceOf}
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
				searching={filter === 'closed' && query.trim() !== search}
				{pages}
				onmore={(after) => (more = { key, afters: [...afters.slice(1), after] as string[] })}
				{workspaceOf}
				{hrefOf}
				{startFrom}
			/>
		{/key}
	{/if}
</Page>
