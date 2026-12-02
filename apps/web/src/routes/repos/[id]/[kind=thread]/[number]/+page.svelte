<script lang="ts">
	import { resolve } from '$app/paths';
	import RepositoryThreadView from '#lib/components/RepositoryThreadView.svelte';
	import { follow } from '#lib/live.svelte.ts';
	import type { Navigation, RepositoryView } from '#lib/server/views.ts';
	import Page from '#lib/ui/Page.svelte';
	import { forgeName } from '#lib/forges.ts';
	import { getRepositoryThread } from '../../../../repos.remote';

	let { data } = $props();

	const thread = $derived(
		getRepositoryThread({ id: data.id, kind: data.kind, number: data.number })
	);
	const read = $derived(thread.current);
	const item = $derived(read && 'item' in read ? read.item : undefined);
	const home = follow<RepositoryView>('repository', () => data.id);
	const nav = follow<Navigation>('navigation');

	const workspace = $derived.by(() => {
		if (data.kind !== 'pull') return undefined;
		const found = nav.current?.workspaces.find(
			(workspace) => workspace.repoId === data.id && workspace.pull?.number === data.number
		);
		return found && resolve('/workspaces/[id]', { id: found.id });
	});
	const start = $derived(
		item?.kind === 'issue' && item.state === 'open'
			? `${resolve('/')}?${new URLSearchParams({ repo: data.id, issue: item.url, title: item.title })}`
			: undefined
	);
</script>

<Page title={item?.title ?? `#${data.number}`} wide>
	{#snippet description()}
		<a href={resolve('/repos/[id]', { id: data.id })} class="hover:text-ink">{data.name}</a>
		· {data.kind === 'pull' ? 'Pull request' : 'Issue'} #{data.number}
	{/snippet}
	<RepositoryThreadView
		thread={read}
		forge={forgeName(home.current?.overview?.forge)}
		{workspace}
		{start}
	/>
</Page>
