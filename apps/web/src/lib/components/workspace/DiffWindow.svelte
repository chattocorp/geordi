<script lang="ts">
	import type { OnTools } from './window-tools.svelte.ts';
	import FileView from './FileView.svelte';
	import DiffComments from './DiffComments.svelte';
	import Loading from '@geordi/ui/Loading.svelte';
	import { diffKey, diffsLoading } from '#lib/viewed.svelte.ts';
	import { getDiff } from '../../../routes/workspaces.remote';

	type Props = {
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
	let { workspaceId, path, version, ontools }: Props = $props();

	const versions = $derived(getDiff({ workspaceId, path }));

	// Compared as a value: the data it is derived from is new with every update.
	const current = $derived(version);
	$effect(() => {
		void current;
		versions.refresh();
	});

	// Until the file's latest version shows, it can't be marked as viewed (FDR-023).
	$effect(() => {
		const key = diffKey(workspaceId, path);
		if (versions.loading) diffsLoading.add(key);
		else diffsLoading.delete(key);
		return () => diffsLoading.delete(key);
	});
</script>

{#if !versions.current}
	<Loading label="Loading the diff…" />
{:else if 'unavailable' in versions.current}
	<p class="p-5 text-sm text-muted">{versions.current.unavailable}</p>
{:else}
	{@const { old, new: next } = versions.current}
	<DiffComments {workspaceId} {path}>
		{#snippet children(comments)}
			<FileView
				{path}
				{old}
				current={next}
				{ontools}
				pictures={`/workspaces/${workspaceId}/picture?file&v=${version}`}
				{comments}
			/>
		{/snippet}
	</DiffComments>
{/if}
