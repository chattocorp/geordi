<script lang="ts">
	import { tick } from 'svelte';
	import { countChecks } from '@geordi/protocol';
	import Button from '@geordi/ui/Button.svelte';
	import Loading from '@geordi/ui/Loading.svelte';
	import StatusIcon from '@geordi/ui/StatusIcon.svelte';
	import Ring from '@geordi/ui/Ring.svelte';
	import PullChecks from '@geordi/ui/PullChecks.svelte';
	import { describeChecks, describeCounts } from '@geordi/ui/checks';
	import Notice from '#lib/ui/Notice.svelte';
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
	export async function reveal() {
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
	const { pull, problem, loading } = $derived(comparisons.details(item, showDetails, showChecks));
	const commitChecks = $derived(pull?.commitChecks);
	const checks = $derived(
		pull?.checks ?? (item.checks && { state: item.checks, total: null, failed: null, url: null })
	);
	const results = $derived(
		commitChecks?.length
			? describeCounts(countChecks(commitChecks))
			: checks && describeChecks(checks)
	);
	function brief(text: string) {
		// Keep the most urgent results legible in a narrow card.
		return text.split(', ').slice(0, 2).join(' · ');
	}
	const status = $derived.by(() => {
		if (item.state === 'merged') return 'Merged';
		if (item.state === 'closed') return 'Closed';
		if (item.draft) return 'Draft';
		if (item.checking) return 'Checking';
		if (item.state === 'linked') return 'Linked';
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
		<StatusIcon
			label={item.draft ? 'Draft pull request' : 'Pull request'}
			tone={item.state === 'merged'
				? 'merged'
				: item.state === 'closed'
					? 'danger'
					: item.state === 'linked' || item.draft
						? 'neutral'
						: 'ok'}
		>
			<span
				class={[
					'size-4',
					item.state === 'merged'
						? 'icon-[lucide--git-merge]'
						: item.state === 'closed'
							? 'icon-[lucide--git-pull-request-closed]'
							: item.state === 'linked'
								? 'icon-[lucide--link]'
								: item.draft
									? 'icon-[lucide--git-pull-request-draft]'
									: 'icon-[lucide--git-pull-request]'
				]}
			></span>
		</StatusIcon>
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
{#if results}
	<WorkSection
		title={commitChecks?.length ? 'Commit checks' : 'Checks'}
		bind:open={prefs.checks.current}
	>
		{#snippet icon()}
			<Ring parts={results.parts} label={results.text} />
		{/snippet}
		{#snippet summary()}
			<span class="ml-auto truncate" title={results.text}>{brief(results.text)}</span>
		{/snippet}
		{#if commitChecks?.length}
			<PullChecks checks={commitChecks} listOnly />
		{:else if pull?.checks?.items?.length}
			<PullChecks checks={pull.checks} listOnly />
		{:else if loading}
			<Loading label="Loading checks…" />
		{:else}
			<div class="scroller px-3 py-2 text-xs text-muted">
				{#if checks?.url}
					<Button
						variant="ghost"
						size="sm"
						icon="icon-[lucide--external-link]"
						href={checks.url}
						target="_blank"
						rel="noreferrer"
					>
						Open checks on forge
					</Button>
				{:else}{problem ?? 'No individual checks available.'}{/if}
			</div>
		{/if}
	</WorkSection>
{/if}
{#if pull?.otherChecks?.length}
	{@const other = pull.otherChecks}
	{@const results = describeCounts(countChecks(other))}
	<WorkSection title="Other checks" bind:open={prefs.otherChecks.current}>
		{#snippet icon()}
			<Ring parts={results.parts} label={results.text} />
		{/snippet}
		{#snippet summary()}
			<span class="ml-auto truncate" title={results.text}>{brief(results.text)}</span>
		{/snippet}
		<PullChecks checks={other} listOnly />
	</WorkSection>
{/if}
