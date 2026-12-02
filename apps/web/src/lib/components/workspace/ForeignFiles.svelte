<script lang="ts">
	import type { Snippet } from 'svelte';
	import { setChangedFiles } from '#lib/changedFiles.ts';
	import { follow } from '#lib/live.svelte.ts';
	import type { Navigation } from '#lib/server/views.ts';
	import { setWorkspaceLinks, workspaceLinks } from '#lib/workspace-links.ts';

	/**
	 * What is shown of another workspace inside a page. What agents wrote there is that
	 * workspace's: the page's changed files are not its (so there are none under here), and
	 * a branch or a `#42` it names is looked for from where it is, in its own repository.
	 */
	let { workspaceId, children }: { workspaceId: string; children: Snippet } = $props();
	setChangedFiles(undefined);

	const nav = follow<Navigation>('navigation');
	const links = $derived(
		workspaceLinks(
			(nav.current?.workspaces ?? []).map(({ id, repoId, branch, pull }) => ({
				id,
				repoId,
				branch,
				pull
			})),
			workspaceId
		)
	);
	setWorkspaceLinks(() => links);
</script>

{@render children()}
