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
	import { treeSectionKey } from './outline-rows.ts';
	import OutlineNode from '@geordi/ui/OutlineNode.svelte';
	import TeamReleaseNotes, { releaseSummary } from './TeamReleaseNotes.svelte';

	let {
		tree,
		run,
		release,
		onopen
	}: {
		tree: string;
		run: TeamRun;
		release: TouchedRelease;
		/** Opens a note's file as a diff. */
		onopen?: (path: string) => void;
	} = $props();
</script>

<!-- Its summary counts the notes. They are text, not rows. -->
<OutlineNode
	rowKey={treeSectionKey(tree, 'release')}
	title="Release notes"
	count={0}
	class="h-full pr-2"
>
	{#snippet summary()}{@render releaseSummary(release)}{/snippet}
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
