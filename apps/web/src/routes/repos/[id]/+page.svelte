<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import type { ListFilter, RepositoryItem } from '@geordi/upstream';
	import RepositoryHome from '#lib/components/RepositoryHome.svelte';
	import RepositoryList from '#lib/components/RepositoryList.svelte';
	import { follow } from '#lib/live.svelte.ts';
	import type { Navigation, RepositoryView } from '#lib/server/views.ts';
	import Page from '#lib/ui/Page.svelte';
	import { forgeName } from '#lib/forges.ts';
	import { getRepositoryList, refreshRepository } from '../../repos.remote';

	let { data } = $props();

	const home = follow<RepositoryView>('repository', () => data.id);
	const nav = follow<Navigation>('navigation');

	const base = $derived(resolve('/repos/[id]', { id: data.id }));
	const tabs = [
		{ id: 'overview', label: 'Overview' },
		{ id: 'pulls', label: 'Pull requests' },
		{ id: 'issues', label: 'Issues' }
	] as const;
	const tab = $derived(
		tabs.find((t) => t.id === page.url.searchParams.get('tab'))?.id ?? 'overview'
	);
	const kind = $derived(tab === 'issues' ? 'issue' : 'pull');

	const workspaces = $derived(
		(nav.current?.workspaces ?? [])
			.filter((workspace) => workspace.repoId === data.id)
			.map((workspace) => ({
				id: workspace.id,
				title: workspace.title,
				href: resolve('/workspaces/[id]', { id: workspace.id }),
				working: workspace.working,
				standing: workspace.standing,
				inactive: workspace.inactive,
				pull: workspace.pull?.number
			}))
	);
	const workspaceOf = (item: RepositoryItem) =>
		item.kind === 'pull'
			? workspaces.find((workspace) => workspace.pull === item.number)?.href
			: undefined;
	/** Each item opens on a page of its own here, not on the forge. */
	const hrefOf = (item: RepositoryItem) =>
		resolve('/repos/[id]/[kind=thread]/[number]', {
			id: data.id,
			kind: item.kind === 'pull' ? 'pulls' : 'issues',
			number: item.number
		});
	const startFrom = (issue: RepositoryItem) =>
		`${resolve('/')}?${new URLSearchParams({ repo: data.id, issue: issue.url, title: issue.title })}`;

	/** The list's filter and the pages shown so far: each tab starts on the open ones, one page. */
	let filter = $state<ListFilter>('open');
	let afters = $state<(string | undefined)[]>([undefined]);
	$effect.pre(() => {
		void tab;
		filter = 'open';
	});
	$effect.pre(() => {
		void [tab, filter];
		afters = [undefined];
	});
	const pages = $derived(
		tab === 'overview'
			? []
			: afters.map((after) => getRepositoryList({ id: data.id, kind, filter, after }).current)
	);

	const upstream = $derived(home.current?.overview);
</script>

<Page title={home.current?.name ?? data.name} wide>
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
			{workspaces}
			{workspaceOf}
			{hrefOf}
			newWorkspace={`${resolve('/')}?repo=${data.id}`}
			{startFrom}
			onretry={() => refreshRepository(data.id)}
		/>
	{:else}
		{#key tab}
			<RepositoryList
				{kind}
				bind:filter
				{pages}
				onmore={(after) => (afters = [...afters, after])}
				{workspaceOf}
				{hrefOf}
				{startFrom}
			/>
		{/key}
	{/if}
</Page>
