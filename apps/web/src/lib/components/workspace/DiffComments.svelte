<script lang="ts">
	import type { ComponentProps, Snippet } from 'svelte';
	import type DiffView from '@geordi/ui/DiffView.svelte';
	import type { DiffAnnotation } from '@geordi/ui/DiffView.svelte';
	import type { FileDiffMetadata } from '@pierre/diffs';
	import ReviewComment from './ReviewComment.svelte';
	import { inOrder, quote, type LineRange } from '#lib/review.ts';
	import {
		addComment,
		commentToShow,
		draftComments,
		dropComments,
		editComment
	} from '#lib/review-draft.svelte.ts';

	type Comments = Pick<
		ComponentProps<typeof DiffView>,
		'annotations' | 'annotation' | 'onselect' | 'selected'
	>;

	let {
		workspaceId,
		path,
		pull,
		pullBranch,
		patch,
		focusDraft = true,
		children
	}: {
		workspaceId: string;
		path: string;
		pull?: string;
		pullBranch?: string;
		/** A PR's patch, or null when its original lines are no longer available. */
		patch?: FileDiffMetadata | null;
		focusDraft?: boolean;
		children: Snippet<[Comments]>;
	} = $props();

	// Comments on its lines (FDR-023): those written and not sent, and the one being written.
	const comments = $derived(
		draftComments(workspaceId).filter((comment) => comment.path === path && comment.pull === pull)
	);
	const unplaced = $derived(
		patch === undefined ? [] : comments.filter((comment) => !patch || !quote(patch, comment.range))
	);
	let writing = $state.raw<{ range: LineRange; quote: string }>();
	let editing = $state<string>();
	const NEW = 'new';
	/** Under the last line of the range. */
	const under = ({ end, endSide, side }: LineRange) => ({
		side: endSide ?? side ?? 'additions',
		line: end
	});
	const annotations: DiffAnnotation[] = $derived([
		...comments
			.filter((comment) => !unplaced.includes(comment))
			.map((comment) => ({ key: comment.id, ...under(comment.range) })),
		...(writing ? [{ key: NEW, ...under(writing.range) }] : [])
	]);
</script>

{#snippet comment(key: string, diff?: FileDiffMetadata)}
	{#if key === NEW && writing}
		{@const { range, quote: lines } = writing}
		<ReviewComment
			editing
			onsave={(body) => {
				addComment(workspaceId, { path, pull, pullBranch, range, quote: lines, body });
				writing = undefined;
			}}
			oncancel={() => (writing = undefined)}
		/>
	{:else}
		{@const shown = comments.find((comment) => comment.id === key)}
		{#if shown}
			<ReviewComment
				body={shown.body}
				editing={editing === key}
				changed={!diff || quote(diff, shown.range) !== shown.quote}
				shown={focusDraft && commentToShow.id === key}
				onshown={() => {
					if (commentToShow.id === key) commentToShow.id = undefined;
				}}
				onsave={(body) => {
					editComment(workspaceId, key, body);
					editing = undefined;
				}}
				oncancel={() => (editing = undefined)}
				onedit={() => (editing = key)}
				onremove={() => dropComments(workspaceId, [key])}
			/>
		{/if}
	{/if}
{/snippet}

{@render children({
	annotations,
	annotation: comment,
	selected: writing?.range ?? null,
	onselect: (picked, diff) => {
		const range = inOrder(diff, picked);
		const lines = range && quote(diff, range);
		if (range && lines) writing = { range, quote: lines };
	}
})}

{#each unplaced as each (each.id)}
	{@render comment(each.id, patch ?? undefined)}
{/each}
