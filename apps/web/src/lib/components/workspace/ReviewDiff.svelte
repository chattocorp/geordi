<script lang="ts">
	import type { RepoSection } from '@geordi/protocol';
	import type { PullFile } from '@geordi/upstream';
	import { bySection } from '@geordi/ui/sections';
	import DiffSection from '@geordi/ui/DiffSection.svelte';
	import Loading from '@geordi/ui/Loading.svelte';
	import { isViewed, setViewed } from '#lib/viewed.svelte.ts';
	import { loadingFile, type Comparison } from './comparison.ts';
	import type { OnTools } from './window-tools.svelte.ts';
	import DiffComments, { type CommentDraft } from './DiffComments.svelte';
	import PullDiffFile, { type LoadContext } from './PullDiffFile.svelte';
	import CombinedDiffFile from './CombinedDiffFile.svelte';
	import DiffWindow, { type LoadDiff } from './DiffWindow.svelte';
	import Notice from '#lib/ui/Notice.svelte';

	let {
		comparison,
		sections,
		path,
		scrolls,
		onopen,
		loadDiff,
		loadContext,
		ontools,
		discussion
	}: {
		comparison: Comparison;
		sections?: RepoSection[];
		path?: string;
		scrolls?: Map<string, number>;
		onopen?: (path: string) => void;
		loadDiff: LoadDiff;
		loadContext?: LoadContext;
		ontools?: OnTools;
		discussion?: CommentDraft;
	} = $props();

	const { workspaceId, reviewId, number, files, version } = $derived(comparison);
	const viewKey = $derived(JSON.stringify([reviewId, number, path]));
	const selected = $derived(path && files?.find((file) => file.path === path));
	const groups = $derived(bySection(files ?? [], sections ?? []));
	// Restore a combined diff as its lazy files arrive, until the reader scrolls.
	function remember(node: HTMLElement) {
		const saved = scrolls?.get(viewKey);
		if (!saved) return;
		const resize = new ResizeObserver(() => {
			node.scrollTop = saved;
			if (node.scrollTop >= saved) resize.disconnect();
		});
		resize.observe(node.firstElementChild!);
		const stop = () => resize.disconnect();
		node.addEventListener('wheel', stop);
		node.addEventListener('touchstart', stop);
		node.addEventListener('pointerdown', stop);
		return () => {
			stop();
			node.removeEventListener('wheel', stop);
			node.removeEventListener('touchstart', stop);
			node.removeEventListener('pointerdown', stop);
		};
	}
</script>

{#snippet content(file: PullFile)}
	{#if number}
		<PullDiffFile
			{loadContext}
			{workspaceId}
			pull={number}
			pullBranch={comparison.branch}
			{file}
			focusDraft={!!discussion || !!path}
			{discussion}
			{ontools}
		/>
	{:else}
		<DiffWindow
			{loadDiff}
			{workspaceId}
			path={file.path}
			version={file.version ?? version}
			{ontools}
			{discussion}
		/>
	{/if}
{/snippet}

{#key viewKey}
	{@const key = viewKey}
	<div
		class="scroller min-h-0 flex-1"
		{@attach remember}
		onscroll={(event) => scrolls?.set(key, event.currentTarget.scrollTop)}
	>
		<div class={path ? undefined : 'space-y-2 p-3'}>
			{#if comparison.warning && !path && !discussion}<Notice>{comparison.warning}</Notice>{/if}
			{#if path && number && (comparison.error || (files && !selected))}
				<DiffComments {workspaceId} pull={number} {path} patch={null} draft={discussion}>
					<p class="p-5 text-sm text-muted">
						{comparison.error ?? 'This file is no longer part of the pull request.'}
					</p>
				</DiffComments>
			{:else if comparison.error}
				<Notice>{comparison.error}</Notice>
			{:else if !files}
				<Loading label="Loading the changes…" />
			{:else if selected}
				{@render content(selected)}
			{:else if path}
				<p class="empty">This file is no longer part of the comparison.</p>
			{:else}
				{#each groups as group (group.path)}
					{#if groups.length > 1}
						<h3 class="px-2 py-1 heading">{group.title}</h3>
					{/if}
					{#each group.files as file (file.path)}
						<DiffSection
							{onopen}
							path={file.path}
							added={file.added}
							removed={file.removed}
							viewed={isViewed(reviewId, file, number)}
							onviewed={file.version ? (on) => setViewed(reviewId, file, on, number) : undefined}
							loading={loadingFile(comparison, file.path)}
						>
							<CombinedDiffFile>{@render content(file)}</CombinedDiffFile>
						</DiffSection>
					{/each}
				{:else}
					<p class="empty">No file changes</p>
				{/each}
			{/if}
		</div>
	</div>
{/key}
