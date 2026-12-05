<script lang="ts">
	import Button from '@geordi/ui/Button.svelte';
	import { bySection } from '@geordi/ui/sections';
	import { fileTree, treeRows } from '@geordi/ui/tree';
	import type { RepoSection } from '@geordi/protocol';
	import { isViewed, setViewed } from '#lib/viewed.svelte.ts';

	type File = { path: string; version?: string };
	let {
		workspaceId,
		file,
		files = [],
		pull,
		loading,
		sections = [],
		view = 'list',
		onopen
	}: {
		workspaceId: string;
		file: File;
		files?: readonly File[];
		pull?: string;
		loading?: boolean;
		sections?: RepoSection[];
		view?: 'list' | 'tree';
		onopen: (path: string) => void;
	} = $props();

	const viewed = $derived(isViewed(workspaceId, file, pull));

	function toggleViewed() {
		const mark = !viewed;
		setViewed(workspaceId, file, mark, pull);
		if (!mark) return;
		// Follow the Changes pane's order, including files inside folded groups.
		const ordered = bySection(files, sections).flatMap(({ files }) =>
			view === 'list'
				? files
				: treeRows(fileTree(files), new Set<string>()).flatMap((row) =>
						row.kind === 'file' ? [row.file] : []
					)
		);
		const current = ordered.findIndex(({ path }) => path === file.path);
		const remaining = [...ordered.slice(current + 1), ...ordered.slice(0, Math.max(current, 0))];
		const next = remaining.find(
			(candidate) => candidate.version && !isViewed(workspaceId, candidate, pull)
		);
		if (next) onopen(next.path);
	}
</script>

{#if file.version}
	<Button
		variant="ghost"
		size="sm"
		icon={viewed ? 'icon-[lucide--square-check-big]' : 'icon-[lucide--square]'}
		label="Viewed"
		aria-pressed={viewed}
		disabled={loading}
		onclick={toggleViewed}
	/>
{/if}
