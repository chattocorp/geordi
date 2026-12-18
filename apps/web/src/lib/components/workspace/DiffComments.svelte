<script module lang="ts">
	import type { ReviewComment as Comment } from '#lib/review.ts';

	/** Team chat keeps its own draft, separate from the conversation in this checkout. */
	export type CommentDraft = {
		comments: Comment[];
		add: (comment: Omit<Comment, 'id'>, version?: string | number) => void;
		edit: (id: string, body: string) => void;
		remove: (id: string) => void;
	};
</script>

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
		draft,
		version,
		focusDraft = true,
		children
	}: {
		workspaceId: string;
		path: string;
		pull?: string;
		pullBranch?: string;
		/** A PR's patch, or null when its original lines are no longer available. */
		patch?: FileDiffMetadata | null;
		draft?: CommentDraft;
		version?: string | number;
		focusDraft?: boolean;
		// Keep the viewer on the patch where the comment began. Replacing it
		// mid-edit (for example when more context arrives) removes the editor.
		children: Snippet<[Comments, FileDiffMetadata | null | undefined]>;
	} = $props();

	// Comments on its lines (FDR-023): those written and not sent, and the one being written.
	const comments = $derived(
		(draft?.comments ?? draftComments(workspaceId)).filter(
			(comment) => comment.path === path && comment.pull === pull
		)
	);
	const unplaced = $derived(
		patch === undefined ? [] : comments.filter((comment) => !patch || !quote(patch, comment.range))
	);
	let writing = $state.raw<{
		diff: FileDiffMetadata;
		range: LineRange;
		quote: string;
		version?: string | number;
	}>();
	let editing = $state.raw<{ id: string; diff?: FileDiffMetadata }>();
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
		{@const { range, quote: lines, version: original } = writing}
		<ReviewComment
			editing
			onsave={(body) => {
				const entry = { path, pull, pullBranch, range, quote: lines, body };
				if (draft) draft.add(entry, original);
				else addComment(workspaceId, entry);
				writing = undefined;
			}}
			oncancel={() => (writing = undefined)}
		/>
	{:else}
		{@const shown = comments.find((comment) => comment.id === key)}
		{#if shown}
			<ReviewComment
				body={shown.body}
				editing={editing?.id === key}
				changed={!diff || quote(diff, shown.range) !== shown.quote}
				shown={focusDraft && commentToShow.id === key}
				onshown={() => {
					if (commentToShow.id === key) commentToShow.id = undefined;
				}}
				onsave={(body) => {
					if (draft) draft.edit(key, body);
					else editComment(workspaceId, key, body);
					editing = undefined;
				}}
				oncancel={() => (editing = undefined)}
				onedit={() => (editing = { id: key, diff })}
				onremove={() => (draft ? draft.remove(key) : dropComments(workspaceId, [key]))}
			/>
		{/if}
	{/if}
{/snippet}

{@render children(
	{
		annotations,
		annotation: comment,
		selected: writing?.range ?? null,
		onselect: (picked, diff) => {
			const range = inOrder(diff, picked);
			const lines = range && quote(diff, range);
			if (range && lines) writing = { diff, range, quote: lines, version };
		}
	},
	writing?.diff ?? editing?.diff ?? patch
)}

{#each unplaced as each (each.id)}
	{@render comment(each.id, patch ?? undefined)}
{/each}
