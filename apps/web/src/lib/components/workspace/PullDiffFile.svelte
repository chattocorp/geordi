<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import type { PullFile } from '@geordi/upstream';
	import DiffView from '@geordi/ui/DiffView.svelte';
	import Loading from '@geordi/ui/Loading.svelte';
	import type { parsePullPatch } from './pull-context.ts';
	import { getWrapLines, type OnTools } from './window-tools.svelte.ts';
	import DiffComments, { type CommentDraft } from './DiffComments.svelte';

	export type LoadContext = (key: string) => {
		current?: string | null;
		error?: { message: string } | null;
	};
	let {
		loadContext,
		workspaceId,
		pull,
		pullBranch,
		file,
		ontools,
		discussion,
		focusDraft = true
	}: {
		loadContext?: LoadContext;
		workspaceId: string;
		pull: string;
		pullBranch?: string;
		file: PullFile;
		ontools?: OnTools;
		discussion?: CommentDraft;
		focusDraft?: boolean;
	} = $props();
	const lines = getWrapLines();
	const contextKey = $derived(file.context);
	// Each key identifies an immutable blob. A refresh of that query must
	// never downgrade a complete diff to a partial patch while it waits.
	const readContext = $derived.by(() => {
		if (!contextKey || !loadContext) return;
		const request = loadContext(contextKey);
		let text: string | undefined;
		return () => (text ??= request.current ?? undefined);
	});
	const source = $derived(readContext?.());
	const patch = $derived(file.patch);
	const path = $derived(file.path);
	let parse = $state.raw<typeof parsePullPatch | null>();
	onMount(() => {
		void import('./pull-context.ts').then(
			(module) => (parse = module.parsePullPatch),
			() => (parse = null)
		);
	});
	// Enrich the visible patch in place so pending comments survive a late blob.
	const parsed = $derived(!patch || parse === null ? null : parse?.(path, patch, source));
	$effect(() => {
		if (parsed && ontools) return untrack(() => ontools({ wrappable: true }));
	});
</script>

{#if parsed === undefined}
	<Loading label="Loading the diff…" />
{:else}
	<DiffComments
		{workspaceId}
		{pull}
		{pullBranch}
		path={file.path}
		patch={parsed}
		draft={discussion}
		version={file.version}
		{focusDraft}
	>
		{#snippet children(comments, visible)}
			{#if visible}
				<DiffView
					path={file.path}
					patch={visible}
					wrap={discussion ? true : lines.current}
					{...comments}
				/>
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
