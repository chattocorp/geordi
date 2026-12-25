<script lang="ts">
	import DiffStat from '@geordi/ui/DiffStat.svelte';
	import TeamChecks from './TeamChecks.svelte';
	import WorkSection from './WorkSection.svelte';
	import OutlineChanges from './OutlineChanges.svelte';
	import { keyOf, pullColor, type Pull, type TeamRoster } from './team-work.ts';
	import OutlineNode from '@geordi/ui/OutlineNode.svelte';
	import OutlineLink from '@geordi/ui/OutlineLink.svelte';
	import PullStatus from './PullStatus.svelte';
	import OutlineDiffButton from './OutlineDiffButton.svelte';
	import { useOutline } from '@geordi/ui/outline';
	import type { OutlineReview } from './TeamOutline.svelte';

	let {
		pull,
		base,
		roster,
		checkoutLabel,
		comparisons,
		activePath,
		showDiff,
		ribbonFor
	}: OutlineReview & {
		pull: Pull;
		base?: string;
		roster: TeamRoster;
	} = $props();
	const outline = useOutline();
	const checkouts = $derived(roster.checkoutsFor.get(keyOf(pull)) ?? []);
	const extras = $derived(roster.extrasFor.get(keyOf(pull)) ?? []);
	const { state } = outline.folds;
	const key = $derived('pull:' + keyOf(pull));
	const checksKey = $derived('checks:' + key);
	const checks = $derived(state(checksKey));
	const otherChecks = $derived(state('other:' + key));
	const changes = $derived(state('changes:' + key));
</script>

<OutlineNode
	color={pullColor(pull)}
	rowKey={key}
	count={checkouts.length + extras.length + 2}
	title={pull.title}
	hint={base ? `${pull.title} · Based on ${base}` : pull.title}
	oncollapse={() => {
		checks.current = false;
		otherChecks.current = false;
		changes.current = false;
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
			outline.jump(checksKey, ['Pull Requests', key, checksKey])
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
	<TeamChecks
		item={pull}
		rowKey={checksKey}
		details={comparisons.details(pull, true, checks.current || otherChecks.current)}
		bind:open={checks.current}
		bind:otherOpen={otherChecks.current}
	/>
	<WorkSection title="Changes" bind:open={changes.current}>
		{#snippet icon()}
			<span class="icon-[lucide--files] size-4"></span>
		{/snippet}
		{#snippet summary()}
			<span class="ml-auto flex items-center gap-2 item-meta">
				{#if pull.stats}
					{pull.stats.files}
					<DiffStat
						class="font-mono"
						added={pull.stats.additions ?? 0}
						removed={pull.stats.deletions ?? 0}
					/>
				{/if}
				<OutlineDiffButton open={() => showDiff(pull)} />
			</span>
		{/snippet}
		<OutlineChanges
			{comparisons}
			item={pull}
			open={(path) => showDiff(pull, path)}
			activePath={activePath?.key === keyOf(pull) ? activePath.path : undefined}
		/>
	</WorkSection>
</OutlineNode>
