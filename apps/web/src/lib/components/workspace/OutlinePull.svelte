<script lang="ts">
	import type { PullRequest } from '@geordi/protocol';
	import DiffStat from '@geordi/ui/DiffStat.svelte';
	import Loading from '@geordi/ui/Loading.svelte';
	import Ring from '@geordi/ui/Ring.svelte';
	import TeamChecks, { checkSections, checksSummary } from './TeamChecks.svelte';
	import OutlineChanges from './OutlineChanges.svelte';
	import { keyOf, pullColor, type Pull, type TeamRoster } from './team-work.ts';
	import OutlineNode from '@geordi/ui/OutlineNode.svelte';
	import OutlineLink from '@geordi/ui/OutlineLink.svelte';
	import OutlineRelease, { releaseKey, releaseOf } from './OutlineRelease.svelte';
	import type TeamRun from './TeamRun.svelte';
	import PullStatus from './PullStatus.svelte';
	import OutlineDiffButton from './OutlineDiffButton.svelte';
	import { useOutline } from '@geordi/ui/outline';
	import type { OutlineReview } from './TeamOutline.svelte';

	let {
		pull,
		base,
		loaded,
		roster,
		runs,
		checkoutLabel,
		comparisons,
		activePath,
		showDiff,
		ribbonFor
	}: OutlineReview & {
		pull: Pull;
		base?: string;
		/** Its details, if listing it had to fetch them. */
		loaded?: PullRequest;
		roster: TeamRoster;
		runs: Record<string, TeamRun | undefined>;
	} = $props();
	const outline = useOutline();
	const checkouts = $derived(roster.checkoutsFor.get(keyOf(pull)) ?? []);
	const extras = $derived(roster.extrasFor.get(keyOf(pull)) ?? []);
	const releases = $derived(
		checkouts.flatMap(({ tree, local }) => {
			const run = runs[tree];
			const release = releaseOf(run);
			return run && release ? [{ tree, local, run, release }] : [];
		})
	);
	const { isOpen, setOpen } = outline.folds;
	const key = $derived('pull:' + keyOf(pull));
	const keys = $derived({
		checks: 'checks:' + key,
		otherChecks: 'other:' + key,
		changes: 'changes:' + key
	});
	// Only an open row fetches what is not known yet.
	const details = $derived(
		comparisons.details(pull, isOpen(key), isOpen(keys.checks) || isOpen(keys.otherChecks))
	);
	const checks = $derived(checkSections(pull, details.pull ?? loaded));
</script>

<OutlineNode
	color={pullColor(pull)}
	rowKey={key}
	count={checkouts.length + extras.length + checks.length + 1 + releases.length}
	title={pull.title}
	hint={base ? `${pull.title} · Based on ${base}` : pull.title}
	oncollapse={() => {
		for (const section of [...Object.values(keys), ...checkouts.map((c) => releaseKey(c.tree))])
			setOpen(section, false);
	}}
>
	{#snippet beforeTitle()}
		<span class="-ml-1">
			<PullStatus item={pull} label={pull.draft ? 'Draft' : pull.state} />
		</span>
		<span class="shrink-0 text-muted">
			{keyOf(pull)}
		</span>
	{/snippet}
	{#snippet summary()}{#if base}<span class="sr-only">Based on {base}</span>{/if}{/snippet}
	{#snippet actions()}
		{@render ribbonFor?.(keyOf(pull))?.(true, () =>
			outline.jump(keys.checks, ['Pull Requests', key, keys.checks])
		)}
	{/snippet}

	{#each checkouts as { tree } (tree)}
		<OutlineLink
			target={'tree:' + tree}
			reveal={['Worktrees', 'tree:' + tree]}
			label={checkoutLabel(tree)}
			class="font-mono text-xs"
		/>
	{/each}
	{#each extras as extra (extra.path)}
		<OutlineLink
			target={'extra:' + extra.path}
			reveal={['Worktrees']}
			label={extra.branch ?? extra.path}
			class="font-mono text-xs"
		/>
	{/each}
	{#each checks as section (section.id)}
		<!-- Its summary counts the checks. -->
		<OutlineNode rowKey={keys[section.id]} title={section.title} count={0} class="h-full pr-2">
			{#snippet beforeTitle()}
				<span class="mr-1 flex">
					<Ring parts={section.results.parts} label={section.results.text} />
				</span>
			{/snippet}
			{#snippet summary()}{@render checksSummary(section)}{/snippet}
			<TeamChecks {section} {details} />
		</OutlineNode>
	{:else}
		{#if details.loading}
			<Loading label="Loading checks…" />
		{:else}
			<p class="px-2 py-1 text-muted">{details.problem ?? 'No checks reported'}</p>
		{/if}
	{/each}
	<OutlineNode rowKey={keys.changes} title="Changes" count={pull.stats?.files ?? 0}>
		{#snippet summary()}
			{#if pull.stats}
				<span class="ml-auto">
					<DiffStat
						class="font-mono item-meta"
						added={pull.stats.additions ?? 0}
						removed={pull.stats.deletions ?? 0}
					/>
				</span>
			{/if}
		{/snippet}
		{#snippet actions()}
			<OutlineDiffButton open={() => showDiff(pull)} />
		{/snippet}
		<OutlineChanges
			{comparisons}
			item={pull}
			open={(path) => showDiff(pull, path)}
			activePath={activePath?.key === keyOf(pull) ? activePath.path : undefined}
		/>
	</OutlineNode>
	{#each releases as { tree, local, run, release } (tree)}
		<!-- The notes are the checkout's: one not pushed yet is only in its own diff. -->
		<OutlineRelease
			{tree}
			{run}
			{release}
			branch={checkouts.length > 1 ? checkoutLabel(tree) : undefined}
			onopen={(path) => showDiff(local ?? pull, path)}
		/>
	{/each}
</OutlineNode>
