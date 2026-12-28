<script lang="ts">
	import { untrack } from 'svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import Changes from '@geordi/ui/Changes.svelte';
	import OutlineNode from '@geordi/ui/OutlineNode.svelte';
	import PictureIcon from '@geordi/ui/PictureIcon.svelte';
	import { useOutline } from '@geordi/ui/outline';
	import { bySection } from '@geordi/ui/sections';
	import { viewedPaths } from '#lib/viewed.svelte.ts';
	import Notice from '#lib/ui/Notice.svelte';
	import { changesProps, sectionPicture } from './comparison.ts';
	import type { Ribbon } from './TeamPullRibbon.svelte';
	import OutlineDiffButton from './OutlineDiffButton.svelte';
	import type { TeamComparisons } from './team-comparisons.svelte.ts';
	import type { TeamItem } from './team-work.ts';

	/** The Changes row of a worktree or pull request, with its files underneath. */
	let {
		rowKey,
		item,
		files,
		headerReview,
		commit,
		differs,
		comparisons,
		showDiff,
		href,
		activePath
	}: {
		rowKey: string;
		item: TeamItem;
		files: number;
		headerReview: boolean;
		commit?: Ribbon;
		/** What is not in the pull request yet. */
		differs?: string;
		comparisons: TeamComparisons;
		showDiff: (item: TeamItem, path?: string) => void;
		/** Where the combined diff has an address. */
		href?: string;
		activePath?: string;
	} = $props();
	const { isOpen } = useOutline().folds;

	// The row is there only while its worktree or pull request is expanded. Folded, it
	// already needs the files: they say which sections to show.
	const review = untrack(() => comparisons.follow(() => item));
	const comparison = $derived(review.comparison);
	const markable = $derived(comparison.files?.filter((file) => file.version) ?? []);
	const viewed = $derived(viewedPaths(comparison.reviewId, markable, comparison.number).size);
	const unavailable = new SvelteSet<string>();
	/** Folded, the row shows which sections changed; expanded, their headings do. While a new
	 * revision loads, the last known ones stay, as the files do. */
	const icons = $derived(
		isOpen(rowKey) || review.comparison.error
			? []
			: bySection(review.comparison.files ?? [], review.groups ?? []).flatMap(
					({ path, title, icon }) => {
						const src = icon && sectionPicture(review.comparison, icon);
						return src && !unavailable.has(src) ? [{ path, title, src }] : [];
					}
				)
	);
	const label = $derived(icons.map(({ title }) => title).join(', '));
</script>

<OutlineNode
	{rowKey}
	title="Changes"
	count={viewed ? 0 : files}
	hint={label || undefined}
	description={label}
>
	{#snippet summary()}
		{#if viewed}
			<span class="ml-1 truncate item-meta text-muted tabular-nums">
				{viewed} of {markable.length} viewed
			</span>
		{/if}
		{#if icons.length}
			<!-- They take the room that is left. Those that don't fit wrap out of sight, whole:
			     the row's tooltip names all of them. The empty first item lets even the first icon
			     wrap. The padding keeps their shadows. -->
			<span
				aria-hidden="true"
				data-section-icons
				class="-my-1 flex h-6 min-w-0 flex-1 flex-wrap gap-x-1 gap-y-2 overflow-hidden py-1 pr-1"
			>
				<span class="h-4"></span>
				{#each icons as { path, src } (path)}
					<PictureIcon
						small
						{src}
						bind:failed={
							() => false,
							(failed) => {
								if (failed) unavailable.add(src);
							}
						}
					/>
				{/each}
			</span>
		{/if}
		<span class="ml-auto flex shrink-0 items-center gap-2 pl-1">
			{#if differs}<span class="item-meta text-muted">{differs}</span>{/if}
		</span>
	{/snippet}
	{#snippet actions()}
		{#if commit}{@render commit.render({
				stable: true
			})}{:else if !headerReview}<OutlineDiffButton {href} open={() => showDiff(item)} />{/if}
	{/snippet}
	{#if review.comparison.warning}<Notice>{review.comparison.warning}</Notice>{/if}
	<Changes
		{...changesProps(comparison)}
		{activePath}
		sections={review.groups}
		onopen={(path) => showDiff(item, path)}
		view={review.view.current}
		bind:folds={review.folds.current}
	/>
</OutlineNode>
