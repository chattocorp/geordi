<script lang="ts">
	import { untrack } from 'svelte';
	import type { OnTools } from './window-tools.svelte.ts';
	import { hasTeamFiles, teamFiles, type Navigation } from './file-links.svelte.ts';
	import FileView from './FileView.svelte';
	import Loading from '@geordi/ui/Loading.svelte';

	let {
		getSource,
		workspaceId,
		path,
		citation,
		version,
		ontools
	}: {
		getSource: Navigation['getSource'];
		workspaceId: string;
		path: string;
		version: string | number;
		citation?: { line?: number };
		/** Called while the file is shown, with what can be done with it from the tab bar. */
		ontools?: OnTools;
	} = $props();
	const team = hasTeamFiles() ? teamFiles() : undefined;
	const file = $derived(getSource({ workspaceId, path }));
	// The daemon reports when a worktree file may have changed, just as for a diff. A new
	// query loads by itself: refresh only when the file may have changed since.
	let loaded = untrack(() => version);
	$effect(() => {
		if (version === loaded) return;
		loaded = version;
		untrack(() => file.refresh());
	});
</script>

{#if file.current?.content !== undefined}
	{#key citation}
		<FileView
			{path}
			current={file.current.content}
			pictures={`/workspaces/${workspaceId}/picture?file&v=${version}`}
			line={citation?.line}
			fileLinks={team?.links(workspaceId)}
			{ontools}
		/>
	{/key}
{:else}
	{#if file.current?.unavailable}
		<p class="p-5 text-sm text-muted">{file.current.unavailable}</p>
	{:else}
		<Loading label="Loading the file…" />
	{/if}
{/if}
