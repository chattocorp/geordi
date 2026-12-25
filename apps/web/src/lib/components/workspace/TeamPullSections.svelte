<script lang="ts">
	import { tick } from 'svelte';
	import Loading from '@geordi/ui/Loading.svelte';
	import PullStatus from './PullStatus.svelte';
	import Notice from '#lib/ui/Notice.svelte';
	import Ring from '@geordi/ui/Ring.svelte';
	import TeamChecks, { checkSections, checksSummary } from './TeamChecks.svelte';
	import Markdown from '../Markdown.svelte';
	import WorkSection from './WorkSection.svelte';
	import { keyOf, type Pull } from './team-work.ts';
	import type { TeamComparisons } from './team-comparisons.svelte.ts';

	let { item, comparisons, ribbon }: { item: Pull; comparisons: TeamComparisons; ribbon: boolean } =
		$props();
	const prefs = $derived(comparisons.preferences(() => keyOf(item)));
	let body: HTMLDivElement;
	let revealAfterOpen = false;
	function scrollToDescription() {
		body?.closest('details')?.scrollIntoView({ block: 'nearest' });
	}
	export async function reveal(checks = false) {
		if (checks) prefs.checks.current = true;
		// A link may bring only the header into view while the body is expanding.
		revealAfterOpen = !prefs.description.current;
		prefs.description.current = true;
		await tick();
		scrollToDescription();
	}
	function expanded() {
		if (revealAfterOpen) scrollToDescription();
		revealAfterOpen = false;
	}
	const showChecks = $derived(prefs.checks.current || prefs.otherChecks.current);
	const showDetails = $derived(prefs.description.current || showChecks);
	const details = $derived(comparisons.details(item, showDetails, showChecks));
	const { pull, problem } = $derived(details);
	const status = $derived.by(() => {
		if (item.state === 'merged') return 'Merged';
		if (item.state === 'closed') return 'Closed';
		if (item.draft) return 'Draft';
		if (!ribbon && item.conflicts) return 'Merge conflicts';
		if (!ribbon && item.review === 'changes_requested') return 'Changes requested';
		if (!ribbon && item.review === 'approved') return 'Approved';
		return 'Open';
	});
</script>

<WorkSection
	title={`Pull request #${item.number}`}
	bind:open={prefs.description.current}
	onexpanded={expanded}
>
	{#snippet icon()}
		<PullStatus {item} label={item.draft ? 'Draft pull request' : 'Pull request'} />
	{/snippet}
	{#snippet summary()}
		<span
			class="ml-auto truncate"
			class:text-danger={status === 'Merge conflicts' || status === 'Changes requested'}
		>
			{status}
		</span>
	{/snippet}
	<div bind:this={body} class="scroller px-3 py-2 wrap-anywhere">
		{#if pull}
			{#if pull.body?.trim()}
				<Markdown text={pull.body} />
			{:else}
				<p class="text-xs text-muted">No description</p>
			{/if}
		{:else if problem}
			<Notice>{problem}</Notice>
		{:else}
			<Loading label="Loading the pull request…" />
		{/if}
	</div>
</WorkSection>
{#each checkSections(item, pull) as section (section.id)}
	<WorkSection title={section.title} bind:open={prefs[section.id].current}>
		{#snippet icon()}
			<Ring parts={section.results.parts} label={section.results.text} />
		{/snippet}
		{#snippet summary()}{@render checksSummary(section)}{/snippet}
		<TeamChecks {section} {details} />
	</WorkSection>
{/each}
