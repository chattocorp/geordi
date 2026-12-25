<script module lang="ts">
	import { touchedRelease, type TouchedRelease } from '#lib/release-notes.ts';
	import type TeamRun from './TeamRun.svelte';

	/** What a checkout does to the release notes, if Outline has anything to show for it. */
	export function releaseOf(run?: TeamRun) {
		const live = run?.live.current;
		return live?.available ? touchedRelease(live.release, run?.releaseEditor) : undefined;
	}
</script>

<script lang="ts">
	import { releaseRow } from './outline-rows.ts';
	import OutlineNode from '@geordi/ui/OutlineNode.svelte';
	import TeamReleaseNotes, { releaseSummary } from './TeamReleaseNotes.svelte';

	let {
		tree,
		run,
		release,
		branch,
		onopen
	}: {
		tree: string;
		run: TeamRun;
		release: TouchedRelease;
		/** Which checkout it is about, where there are several. */
		branch?: string;
		/** Opens a note's file as a diff. */
		onopen?: (path: string) => void;
	} = $props();
</script>

<!-- Under a pull request with several checkouts, the shortcuts still use this one. -->
<div data-checkout={tree}>
	<!-- Its summary counts the notes. They are text, not rows. -->
	<OutlineNode
		rowKey={releaseRow(tree).at(-1)!}
		title="Release notes"
		hint={branch}
		count={0}
		class="h-full pr-2"
	>
		{#snippet summary()}
			<!-- Only the branch gives way in a narrow pane. -->
			{#if branch}<span class="min-w-0 flex-1 basis-0 truncate code-dense text-muted">
					{branch}
				</span>{/if}
			{@render releaseSummary(release)}
		{/snippet}
		<div class="px-2 py-2">
			<TeamReleaseNotes
				{release}
				editor={run.releaseEditor}
				onsave={run.saveNote}
				onallow={run.allowRelease}
				{onopen}
			/>
		</div>
	</OutlineNode>
</div>
