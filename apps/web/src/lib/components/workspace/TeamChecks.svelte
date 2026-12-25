<script module lang="ts">
	import { countChecks, type PullRequest } from '@geordi/protocol';
	import { describeChecks, describeCounts } from '@geordi/ui/checks';
	import type { Pull } from './team-work.ts';

	/** The lists of checks a pull request has, as far as is known: each a section of its own. */
	export function checkSections(item: Pull, pull?: PullRequest) {
		const { commitChecks, otherChecks } = pull ?? {};
		const checks =
			pull?.checks ?? (item.checks && { state: item.checks, total: null, failed: null, url: null });
		return [
			commitChecks?.length
				? {
						id: 'checks' as const,
						title: 'Commit checks',
						items: commitChecks,
						results: describeCounts(countChecks(commitChecks))
					}
				: checks && {
						id: 'checks' as const,
						title: 'Checks',
						items: checks.items,
						url: checks.url,
						results: describeChecks(checks)
					},
			otherChecks?.length && {
				id: 'otherChecks' as const,
				title: 'Other checks',
				items: otherChecks,
				results: describeCounts(countChecks(otherChecks))
			}
		].filter((section) => !!section);
	}
	type Section = ReturnType<typeof checkSections>[number];

	export { checksSummary };
</script>

<script lang="ts">
	import Button from '@geordi/ui/Button.svelte';
	import Loading from '@geordi/ui/Loading.svelte';
	import PullChecks from '@geordi/ui/PullChecks.svelte';
	import type { TeamComparisons } from './team-comparisons.svelte.ts';

	/** What a section of checks folds out. */
	let {
		section,
		details
	}: { section: Pick<Section, 'items' | 'url'>; details: ReturnType<TeamComparisons['details']> } =
		$props();
</script>

{#snippet checksSummary({ results: { text } }: Section)}
	<!-- Keep the most urgent results legible in a narrow card. -->
	<span class="ml-auto truncate item-meta" title={text}>
		{text.split(', ').slice(0, 2).join(' · ')}
	</span>
{/snippet}

{#if section.items?.length}
	<PullChecks checks={section.items} listOnly />
{:else if details.loading}
	<Loading label="Loading checks…" />
{:else}
	<div class="scroller px-3 py-2 text-muted">
		{#if section.url}
			<Button
				variant="ghost"
				size="sm"
				icon="icon-[lucide--external-link]"
				href={section.url}
				target="_blank"
				rel="noreferrer"
			>
				Open checks on forge
			</Button>
		{:else}{details.problem ?? 'No individual checks available.'}{/if}
	</div>
{/if}
