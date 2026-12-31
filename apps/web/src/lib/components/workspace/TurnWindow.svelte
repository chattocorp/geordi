<script lang="ts">
	import Loading from '@geordi/ui/Loading.svelte';
	import LoadFailed from '@geordi/ui/LoadFailed.svelte';
	import type { LoadDetails } from '@geordi/ui/tools';
	import { getDetails } from '../../../routes/workspaces.remote';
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
		loadDetails = getDetails,
		label
	}: {
		turn: TurnChanges & { workspaceId: string };
		wrap: boolean;
		ontools: OnTools;
		getTurnFile?: Navigation['getTurnFile'];
		/** Reads the patches the conversation leaves out. */
		loadDetails?: LoadDetails;
		label?: string;
	} = $props();

	const left = $derived(turn.source && loadDetails(turn.source));
	const diff = $derived(turn.source ? left?.current?.diff : turn.diff);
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
		{#if diff}<PatchView
				{diff}
				collapsible
				{wrap}
				{ontools}
				load={!getTurnFile
					? undefined
					: async (path) => getTurnFile({ workspaceId: turn.workspaceId, turn: turn.number, path })}
			/>{:else if left?.error}<div class="px-2">
				<LoadFailed text="Could not load these changes." query={left} />
			</div>{:else}<Loading />{/if}
	{/key}
</div>
