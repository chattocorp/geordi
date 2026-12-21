<script lang="ts">
	import DiffStat from '@geordi/ui/DiffStat.svelte';
	import type { TurnChanges } from '#lib/transcript.ts';
	let { turn, onopenturn }: { turn: TurnChanges; onopenturn: (turn: TurnChanges) => void } =
		$props();
</script>

{#if turn.diff.files.length}
	{@const files = turn.diff.files}
	{@const summary = files.length === 1 ? '1 file changed' : `${files.length} files changed`}
	<button
		type="button"
		class="inline-flex max-w-full items-center gap-2 rounded-control bg-hover px-2.5 py-1 text-ink hover:bg-sunken"
		title={`Review turn ${turn.number} · ${summary}`}
		aria-label={`Review turn ${turn.number}, ${files.length === 1 ? files[0].path + ', ' : ''}${summary}, ${turn.diff.added} lines added, ${turn.diff.removed} removed`}
		onclick={() => onopenturn?.(turn)}
	>
		<span class="icon-[lucide--file-diff] size-3.5 shrink-0 text-muted"></span>
		{#if files.length === 1}
			<span class="truncate code-dense" title={files[0].path}>
				{files[0].path.split('/').at(-1)}
			</span>
		{:else}
			<span class="font-medium">{summary}</span>
		{/if}
		<DiffStat added={turn.diff.added} removed={turn.diff.removed} />
	</button>
{/if}
