<script lang="ts">
	import PatchView from '../PatchView.svelte';
	import DiffStat from '@geordi/ui/DiffStat.svelte';
	import type { TurnChanges } from '#lib/transcript.ts';
	import type { Navigation } from './file-links.svelte.ts';
	import type { OnTools } from './window-tools.svelte.ts';
	let {
		turn,
		wrap,
		ontools,
		getTurnFile,
		label
	}: {
		turn: TurnChanges & { workspaceId: string };
		wrap: boolean;
		ontools: OnTools;
		getTurnFile?: Navigation['getTurnFile'];
		label?: string;
	} = $props();
</script>

<div class="scroller px-3 pb-4">
	{#key turn}
		<header
			class="flex items-center gap-3 px-2 py-3"
			title="Worktree changes during this turn, including concurrent edits"
		>
			<h2 class="text-base heading">
				{label ? label + ' · ' : ''}{turn.diff.files.length}
				{turn.diff.files.length === 1 ? 'file' : 'files'} changed
			</h2>
			<DiffStat added={turn.diff.added} removed={turn.diff.removed} />
		</header>
		<PatchView
			diff={turn.diff}
			collapsible
			{wrap}
			{ontools}
			load={!getTurnFile
				? undefined
				: async (path) => getTurnFile({ workspaceId: turn.workspaceId, turn: turn.number, path })}
		/>
	{/key}
</div>
