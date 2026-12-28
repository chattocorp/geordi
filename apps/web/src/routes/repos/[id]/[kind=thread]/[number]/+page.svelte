<script lang="ts">
	import { resolve } from '$app/paths';
	import RepositoryThreadView from '#lib/components/RepositoryThreadView.svelte';
	import { follow } from '#lib/live.svelte.ts';
	import { repositoryLinks } from '#lib/repository-links.svelte.ts';
	import type { RepositoryView } from '#lib/server/views.ts';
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
	const links = repositoryLinks(() => data.id);
</script>

<Page title={item?.title ?? `#${data.number}`} width="wider" contentTitle>
	{#snippet description()}
		<a href={resolve('/repos/[id]', { id: data.id })} class="hover:text-ink">{data.name}</a>
		· {data.kind === 'pull' ? 'Pull request' : 'Issue'} #{data.number}
	{/snippet}
	<RepositoryThreadView
		thread={read}
		forge={forgeName(home.current?.overview?.forge)}
		workspaces={links.workspacesOf({ kind: data.kind, number: data.number })}
		start={item?.kind === 'issue' && item.state === 'open' ? links.startFrom(item) : undefined}
		hrefOf={links.hrefOf}
		milestoneHref={links.milestoneHref}
	/>
</Page>
