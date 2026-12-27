<script lang="ts">
	import { untrack } from 'svelte';
	import type { OnTools } from './window-tools.svelte.ts';
	import { hasTeamFiles, teamFiles } from './file-links.svelte.ts';
	import FileView from './FileView.svelte';
	import DiffComments, { type CommentDraft } from './DiffComments.svelte';
	import Loading from '@geordi/ui/Loading.svelte';
	import { diffKey, diffsLoading } from '#lib/viewed.svelte.ts';
	import type { FileVersions } from '@geordi/protocol';
	export type DiffScope = 'uncommitted' | 'unpushed';
	export type LoadDiff = (args: { workspaceId: string; path: string; scope?: DiffScope }) => {
		current?: FileVersions;
		loading: boolean;
		refresh(): void;
		error?: { message: string } | null;
	};

	type Props = {
		loadDiff: LoadDiff;
		discussion?: CommentDraft;
		workspaceId: string;
		path: string;
		/**
		 * Something that is different whenever the file may have changed: the cue to load it
		 * again.
		 */
		version: string | number;
		/** Called while the file is shown, with what can be done with it from the tab bar. */
		ontools?: OnTools;
	};
	let { workspaceId, path: filePath, version, ontools, loadDiff, discussion }: Props = $props();

	const team = hasTeamFiles() ? teamFiles() : undefined;
	const path = $derived(filePath);
	const versions = $derived(loadDiff({ workspaceId, path }));

	// A new query loads by itself: refresh only when the file may have changed since.
	let loaded = untrack(() => version);
	$effect(() => {
		if (version === loaded) return;
		loaded = version;
		untrack(() => versions.refresh());
	});

	// Until the file's latest version shows, it can't be marked as viewed (FDR-023).
	$effect(() => {
		const key = diffKey(workspaceId, path);
		if (versions.loading) diffsLoading.add(key);
		else diffsLoading.delete(key);
		return () => diffsLoading.delete(key);
	});
</script>

{#if versions.error}
	<p class="p-5 text-sm text-muted">{versions.error.message}</p>
{:else if !versions.current}
	<Loading label="Loading the diff…" />
{:else if 'unavailable' in versions.current}
	<p class="p-5 text-sm text-muted">{versions.current.unavailable}</p>
{:else}
	{@const { old, new: next } = versions.current}
	<DiffComments {workspaceId} {path} draft={discussion} {version}>
		{#snippet children(comments)}
			<FileView
				{path}
				{old}
				current={next}
				{ontools}
				wrap={discussion ? true : undefined}
				pictures={`/workspaces/${workspaceId}/picture?file&v=${version}`}
				{comments}
				fileLinks={team?.links(workspaceId)}
			/>
		{/snippet}
	</DiffComments>
{/if}
