<script lang="ts">
	import type { DiffAnnotation } from '@geordi/ui/DiffView.svelte';
	import type { OnTools } from './window-tools.svelte.ts';
	import FileView from './FileView.svelte';
	import ReviewComment from './ReviewComment.svelte';
	import Loading from '@geordi/ui/Loading.svelte';
	import { inOrder, quote, type LineRange } from '#lib/review.ts';
	import {
		addComment,
		commentToShow,
		draftComments,
		dropComments,
		editComment
	} from '#lib/review-draft.svelte.ts';
	import { diffKey, diffsLoading } from '#lib/viewed.svelte.ts';
	import { getDiff } from '../../../routes/workspaces.remote';

	type Props = {
		workspaceId: string;
		path: string;
		/**
		 * Something that is different whenever the file may have changed: the cue to load it
		 * again.
		 */
		version: string | number;
		/** Called while the file is shown, with what can be done with it from the tab bar. */
		ontools?: OnTools;
	};
	let { workspaceId, path, version, ontools }: Props = $props();

	const versions = $derived(getDiff({ workspaceId, path }));

	// Compared as a value: the data it is derived from is new with every update.
	const current = $derived(version);
	$effect(() => {
		void current;
		versions.refresh();
	});

	// Until the file's latest version shows, it can't be marked as viewed (FDR-023).
	$effect(() => {
		const key = diffKey(workspaceId, path);
		if (versions.loading) diffsLoading.add(key);
		else diffsLoading.delete(key);
		return () => diffsLoading.delete(key);
	});

	// Comments on its lines (FDR-023): those written and not sent, and the one being written.
	const comments = $derived(draftComments(workspaceId).filter((comment) => comment.path === path));
	let writing = $state.raw<{ range: LineRange; quote: string }>();
	let editing = $state<string>();
	const NEW = 'new';
	/** Under the last line of the range. */
	const under = ({ end, endSide, side }: LineRange) => ({
		side: endSide ?? side ?? 'additions',
		line: end
	});
	const annotations: DiffAnnotation[] = $derived([
		...comments.map((comment) => ({ key: comment.id, ...under(comment.range) })),
		...(writing ? [{ key: NEW, ...under(writing.range) }] : [])
	]);
</script>

{#snippet loading()}
	<Loading label="Loading the diff…" />
{/snippet}

{#snippet comment(key: string, diff: Parameters<typeof quote>[0])}
	{#if key === NEW && writing}
		{@const { range, quote: lines } = writing}
		<ReviewComment
			editing
			onsave={(body) => {
				addComment(workspaceId, { path, range, quote: lines, body });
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
				changed={quote(diff, shown.range) !== shown.quote}
				shown={commentToShow.id === key}
				onshown={() => (commentToShow.id = undefined)}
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

{#if !versions.current}
	{@render loading()}
{:else if 'unavailable' in versions.current}
	<p class="p-5 text-sm text-muted">{versions.current.unavailable}</p>
{:else}
	<FileView
		{path}
		old={versions.current.old}
		current={versions.current.new}
		{ontools}
		pictures={`/workspaces/${workspaceId}/picture?file&v=${version}`}
		comments={{
			annotations,
			annotation: comment,
			selected: writing?.range ?? null,
			onselect: (picked, diff) => {
				const range = inOrder(diff, picked);
				const lines = range && quote(diff, range);
				if (range && lines) writing = { range, quote: lines };
			}
		}}
	/>
{/if}
