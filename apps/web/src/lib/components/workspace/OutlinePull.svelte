<script lang="ts">
	import DiffStat from '@geordi/ui/DiffStat.svelte';
	import TeamChecks from './TeamChecks.svelte';
	import Button from '@geordi/ui/Button.svelte';
	import WorkSection from './WorkSection.svelte';
	import OutlineChanges from './OutlineChanges.svelte';
	import { keyOf, type Pull, type TeamRoster } from './team-work.ts';
	import OutlineNode from '@geordi/ui/OutlineNode.svelte';
	import OutlineLink from '@geordi/ui/OutlineLink.svelte';
	import PullStatus from './PullStatus.svelte';
	import OutlineDiffButton from './OutlineDiffButton.svelte';
	import { useOutline } from '@geordi/ui/outline';
	import type { OutlineReview } from './TeamOutline.svelte';
	import { resolve } from '$app/paths';

	let {
		pull,
		base,
		roster,
		repoId,
		checkoutLabel,
		comparisons,
		activePath,
		showDiff,
		ribbonFor
	}: OutlineReview & {
		pull: Pull;
		base?: string;
		roster: TeamRoster;
		repoId: string;
	} = $props();
	const { state } = useOutline().folds;
	const key = $derived('pull:' + keyOf(pull));
	const checks = $derived(state('checks:' + key));
	const otherChecks = $derived(state('other:' + key));
	const changes = $derived(state('changes:' + key));
</script>

<OutlineNode
	rowKey={key}
	title={pull.title}
	hint={base ? `${pull.title} · Based on ${base}` : pull.title}
	oncollapse={() => {
		checks.current = false;
		otherChecks.current = false;
		changes.current = false;
	}}
>
	{#snippet beforeTitle()}
		<PullStatus item={pull} label={pull.draft ? 'Draft' : pull.state} /><span
			class="shrink-0 text-muted"
		>
			{keyOf(pull)}
		</span>
	{/snippet}
	{#snippet summary()}{#if base}<span class="sr-only">Based on {base}</span>{/if}{/snippet}
	{#snippet actions()}
		{@render ribbonFor?.(keyOf(pull))?.(true)}
		<Button
			variant="ghost"
			class="ml-1"
			size="sm"
			label={'Open ' + keyOf(pull) + ' in repository'}
			icon="icon-[lucide--external-link]"
			href={resolve('/repos/[id]/[kind=thread]/[number]', {
				id: pull.repoId ?? repoId,
				kind: 'pulls',
				number: pull.number
			})}
		/>
	{/snippet}
	{#each roster.checkoutsFor.get(keyOf(pull)) ?? [] as { tree } (tree)}
		<OutlineLink
			target={'tree:' + tree}
			reveal={['Worktrees', 'tree:' + tree]}
			label={checkoutLabel(tree)}
			class="font-mono text-xs"
		/>
	{/each}
	{#each roster.extrasFor.get(keyOf(pull)) ?? [] as extra (extra.path)}
		<OutlineLink
			target={'extra:' + extra.path}
			reveal={['Worktrees']}
			label={extra.branch ?? extra.path}
			class="font-mono text-xs"
		/>
	{/each}
	<TeamChecks
		item={pull}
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
