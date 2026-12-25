<script lang="ts">
	import type { PullRequest } from '@geordi/protocol';
	import DiffStat from '@geordi/ui/DiffStat.svelte';
	import Loading from '@geordi/ui/Loading.svelte';
	import Ring from '@geordi/ui/Ring.svelte';
	import TeamChecks, { checkSections, checksSummary } from './TeamChecks.svelte';
	import Notice from '#lib/ui/Notice.svelte';
	import Markdown from '../Markdown.svelte';
	import OutlineChanges from './OutlineChanges.svelte';
	import {
		extraRow,
		pullRow,
		pullSection,
		pullSectionKeys,
		releaseRow,
		treeRow
	} from './outline-rows.ts';
	import { keyOf, pullColor, type Pull, type TeamRoster } from './team-work.ts';
	import OutlineNode from '@geordi/ui/OutlineNode.svelte';
	import OutlineLink from '@geordi/ui/OutlineLink.svelte';
	import OutlineRelease, { releaseOf } from './OutlineRelease.svelte';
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
		extraLabel,
		comparisons,
		activePath,
		showDiff,
		ribbonFor,
		repositoryLink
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
	const key = $derived(keyOf(pull));
	const row = $derived(pullRow(pull).at(-1)!);
	type Section = Parameters<typeof pullSection>[1];
	const section = (name: Section) => pullSection(pull, name).at(-1)!;
	const shown = (name: Section) => isOpen(section(name));
	// Only an open row fetches what is not known yet.
	const details = $derived(
		comparisons.details(pull, isOpen(row), shown('checks') || shown('otherChecks'))
	);
	const checks = $derived(checkSections(pull, details.pull ?? loaded));
</script>

<!-- Its tasks and terminals are those of its checkout, for the keyboard shortcuts. -->
<div data-checkout={checkouts.length === 1 ? checkouts[0].tree : ''}>
	<OutlineNode
		color={pullColor(pull)}
		rowKey={row}
		count={checkouts.length + extras.length + checks.length + 2 + releases.length}
		title={pull.title}
		hint={base ? `${pull.title} · Based on ${base}` : pull.title}
		oncollapse={() => {
			const releaseRows = checkouts.map(({ tree }) => releaseRow(tree, pull).at(-1)!);
			for (const other of [...pullSectionKeys(pull), ...releaseRows]) setOpen(other, false);
		}}
	>
		{#snippet beforeTitle()}
			<span class="-ml-1">
				<PullStatus item={pull} label={pull.draft ? 'Draft' : pull.state} />
			</span>
			<span class="shrink-0 text-muted">
				{key}
			</span>
		{/snippet}
		{#snippet summary()}{#if base}<span class="sr-only">Based on {base}</span>{/if}{/snippet}
		{#snippet actions()}
			{@render ribbonFor?.(key)?.(() => outline.jump(pullSection(pull, 'checks')))}
		{/snippet}

		{#each checkouts as { tree } (tree)}
			<OutlineLink path={treeRow(tree)} label={checkoutLabel(tree)} class="font-mono text-xs" />
		{/each}
		{#each extras as extra (extraRow(extra).at(-1))}
			<OutlineLink path={extraRow(extra)} label={extraLabel(extra)} class="font-mono text-xs" />
		{/each}
		<OutlineNode rowKey={section('description')} title="Description" count={0}>
			{#snippet actions()}{@render repositoryLink(pull)}{/snippet}
			<div class="px-2 py-2 text-sm wrap-anywhere">
				{#if details.pull?.body?.trim()}
					<Markdown text={details.pull.body} />
				{:else if details.pull}
					<p class="text-muted">No description</p>
				{:else if details.problem}
					<Notice>{details.problem}</Notice>
				{:else}
					<Loading label="Loading the pull request…" />
				{/if}
			</div>
		</OutlineNode>
		{#each checks as list (list.id)}
			<!-- Its summary counts the checks. -->
			<OutlineNode rowKey={section(list.id)} title={list.title} count={0} class="h-full pr-2">
				{#snippet beforeTitle()}
					<span class="mr-1 flex">
						<Ring parts={list.results.parts} label={list.results.text} />
					</span>
				{/snippet}
				{#snippet summary()}{@render checksSummary(list)}{/snippet}
				<TeamChecks section={list} {details} />
			</OutlineNode>
		{:else}
			{#if details.loading}
				<Loading label="Loading checks…" />
			{:else if details.problem}
				<p class="px-2 py-1 text-muted">{details.problem}</p>
			{/if}
		{/each}
		<OutlineNode rowKey={section('changes')} title="Changes" count={pull.stats?.files ?? 0}>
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
				activePath={activePath?.key === key ? activePath.path : undefined}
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
</div>
