<script lang="ts">
	import { resolve } from '$app/paths';
	import { untrack, type Snippet } from 'svelte';
	import type { RepoSection } from '@geordi/protocol';
	import { bySection } from '@geordi/ui/sections';
	import PictureIcon from '@geordi/ui/PictureIcon.svelte';
	import { sectionPicture } from './comparison.ts';
	import type { TeamItem } from './team-work.ts';
	import type { TeamComparisons } from './team-comparisons.svelte.ts';
	import TeamChanges from './TeamChanges.svelte';
	import WorkSection from './WorkSection.svelte';

	let {
		item,
		leadId,
		card,
		comparisons,
		sections,
		activePath,
		open,
		children
	}: {
		item: TeamItem;
		leadId: string;
		/** The card's own key: what is unfolded stays so when its checkout gets a pull request. */
		card: string;
		comparisons: TeamComparisons;
		sections?: RepoSection[];
		activePath?: string;
		open: (path?: string) => void;
		children: Snippet;
	} = $props();

	const prefs = untrack(() => comparisons.preferences(() => card));
	// Keep collapsed cards lazy unless the header needs the changed paths.
	const configured = $derived(sections ?? (item.repoId ? undefined : comparisons.sections()));
	const icons = $derived(configured?.some((section) => section.icon));
	const review = untrack(() =>
		comparisons.follow(() => (prefs.changes.current || icons ? item : undefined))
	);
	const groups = $derived(review.groups ?? configured ?? []);
	const affected = $derived(
		groups.some((group) => group.icon)
			? bySection(review.comparison.files ?? [], groups).filter((group) => group.icon)
			: []
	);
</script>

<WorkSection
	title="Changes"
	resizable
	bind:open={prefs.changes.current}
	bind:height={prefs.height.current}
>
	{#snippet icon()}
		<span class="icon-[lucide--files] size-4"></span>
	{/snippet}
	{#snippet summary()}
		{#if affected.length}
			<span class="flex min-w-0 flex-wrap items-center gap-1">
				{#each affected as group (group.path)}
					<span title={group.title} class="shrink-0">
						<PictureIcon small src={sectionPicture(review.comparison, group.icon!)} />
					</span>
				{/each}
			</span>
		{/if}
		{@render children()}
	{/snippet}
	<TeamChanges
		combinedHref={'id' in item
			? resolve(`/workspaces/[id]?changes=${encodeURIComponent(item.id)}`, { id: leadId })
			: undefined}
		{review}
		flush
		{activePath}
		{open}
	/>
</WorkSection>
