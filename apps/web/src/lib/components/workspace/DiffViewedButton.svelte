<script lang="ts">
	import Button from '@geordi/ui/Button.svelte';
	import { bySection } from '@geordi/ui/sections';
	import { fileTree, treeRows } from '@geordi/ui/tree';
	import type { RepoSection } from '@geordi/protocol';
	import { isViewed, setViewed } from '#lib/viewed.svelte.ts';
	import { loadingFile, type Comparison } from './comparison.ts';
	let {
		comparison,
		path,
		sections = [],
		view = 'list',
		onopen
	}: {
		comparison: Comparison;
		path: string;
		sections?: RepoSection[];
		view?: 'list' | 'tree';
		onopen: (path: string) => void;
	} = $props();

	const { reviewId, number: pull, files = [] } = $derived(comparison);
	const file = $derived(files.find((f) => f.path === path));
	const viewed = $derived(file && isViewed(reviewId, file, pull));

	function toggleViewed() {
		if (!file) return;
		const mark = !viewed;
		setViewed(reviewId, file, mark, pull);
		if (!mark) return;
		// Follow the Changes pane's order, including files inside folded groups.
		const ordered = bySection(files, sections).flatMap(({ files }) =>
			view === 'list'
				? files
				: treeRows(fileTree(files), new Set<string>()).flatMap((row) =>
						row.kind === 'file' ? [row.file] : []
					)
		);
		const current = ordered.findIndex((f) => f.path === path);
		const remaining = [...ordered.slice(current + 1), ...ordered.slice(0, Math.max(current, 0))];
		const next = remaining.find(
			(candidate) => candidate.version && !isViewed(reviewId, candidate, pull)
		);
		if (next) onopen(next.path);
	}
</script>

{#if file?.version}
	<Button
		variant="ghost"
		size="sm"
		icon={viewed ? 'icon-[lucide--square-check-big]' : 'icon-[lucide--square]'}
		label="Viewed"
		aria-pressed={viewed}
		disabled={loadingFile(comparison, path)}
		onclick={toggleViewed}
	/>
{/if}
