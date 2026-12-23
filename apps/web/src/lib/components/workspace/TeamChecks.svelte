<script lang="ts">
	import { countChecks } from '@geordi/protocol';
	import Button from '@geordi/ui/Button.svelte';
	import Loading from '@geordi/ui/Loading.svelte';
	import Ring from '@geordi/ui/Ring.svelte';
	import PullChecks from '@geordi/ui/PullChecks.svelte';
	import { describeChecks, describeCounts } from '@geordi/ui/checks';
	import WorkSection from './WorkSection.svelte';
	import type { TeamComparisons } from './team-comparisons.svelte.ts';
	import type { Pull } from './team-work.ts';
	let {
		item,
		details,
		open = $bindable(true),
		otherOpen = $bindable(false),
		outline = false
	}: {
		item: Pull;
		details: ReturnType<TeamComparisons['details']>;
		open?: boolean;
		otherOpen?: boolean;
		outline?: boolean;
	} = $props();
	const { pull, problem, loading } = $derived(details);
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
</script>

{#if results}
	<WorkSection {outline} title={commitChecks?.length ? 'Commit checks' : 'Checks'} bind:open>
		{#snippet icon()}
			<Ring parts={results.parts} label={results.text} />
		{/snippet}
		{#snippet summary()}
			<span class="ml-auto truncate" title={results.text}>{brief(results.text)}</span>
		{/snippet}
		{#if commitChecks?.length}
			<PullChecks checks={commitChecks} listOnly {outline} />
		{:else if pull?.checks?.items?.length}
			<PullChecks checks={pull.checks} listOnly {outline} />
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
{:else if outline && !pull?.otherChecks?.length}
	{#if loading}<Loading label="Loading checks…" />{:else}<p class="px-2 py-1 text-muted">
			{problem ?? 'No checks reported'}
		</p>{/if}
{/if}
{#if pull?.otherChecks?.length}
	{@const other = pull.otherChecks}
	{@const results = describeCounts(countChecks(other))}
	<WorkSection {outline} title="Other checks" bind:open={otherOpen}>
		{#snippet icon()}
			<Ring parts={results.parts} label={results.text} />
		{/snippet}
		{#snippet summary()}
			<span class="ml-auto truncate" title={results.text}>{brief(results.text)}</span>
		{/snippet}
		<PullChecks checks={other} listOnly {outline} />
	</WorkSection>
{/if}
