<script lang="ts">
	import { untrack } from 'svelte';
	import type { PullFile } from '@geordi/upstream';
	import DiffView from '@geordi/ui/DiffView.svelte';
	import Loading from '@geordi/ui/Loading.svelte';
	import type { FileDiffMetadata } from '@pierre/diffs';
	import { getWrapLines, type OnTools } from './window-tools.svelte.ts';
	import DiffComments from './DiffComments.svelte';

	let {
		workspaceId,
		pull,
		pullBranch,
		file,
		ontools,
		lazy = false
	}: {
		workspaceId: string;
		pull: string;
		pullBranch?: string;
		file: PullFile;
		ontools?: OnTools;
		lazy?: boolean;
	} = $props();
	const lines = getWrapLines();
	let reached = $state(false);
	function observe(node: HTMLElement) {
		const observer = new IntersectionObserver(([entry]) => {
			if (entry.isIntersecting) reached = true;
		});
		observer.observe(node);
		return () => observer.disconnect();
	}
	let parsed = $state.raw<FileDiffMetadata | null>();
	$effect(() => {
		if (lazy && !reached) return;
		const { patch, path } = file;
		parsed = patch ? undefined : null;
		if (!patch) return;
		let current = true;
		void import('@pierre/diffs')
			.then(({ parsePatchFiles }) => {
				// GitHub returns just the hunks. Use a fixed header so any filename is safe to parse.
				const unified = patch.startsWith('@@')
					? `diff --git a/file b/file\n--- a/file\n+++ b/file\n${patch}`
					: patch;
				const diff = parsePatchFiles(unified)[0]?.files[0];
				return diff?.hunks.length ? { ...diff, name: path } : null;
			})
			.catch(() => null)
			.then((diff) => {
				if (current) parsed = diff;
			});
		return () => {
			current = false;
		};
	});
	$effect(() => {
		if (parsed && ontools) return untrack(() => ontools({ wrappable: true }));
	});
</script>

{#if lazy && !reached}
	<p class="p-5 text-sm text-muted" {@attach observe}>Loading the diff…</p>
{:else if parsed === undefined}
	<Loading label="Loading the diff…" />
{:else}
	<DiffComments
		{workspaceId}
		{pull}
		{pullBranch}
		path={file.path}
		patch={parsed}
		focusDraft={!lazy}
	>
		{#snippet children(comments)}
			{#if parsed}
				<DiffView path={file.path} patch={parsed} wrap={lines.current} {...comments} />
			{:else}
				<p class="p-5 text-sm text-muted">
					{file.binary
						? 'This file is binary.'
						: file.added === 0 && file.removed === 0
							? 'No text changes.'
							: 'The upstream forge did not provide a text diff for this file.'}
				</p>
			{/if}
		{/snippet}
	</DiffComments>
{/if}
