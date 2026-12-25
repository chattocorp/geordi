<script lang="ts">
	import OutlineItem from '@geordi/ui/OutlineItem.svelte';
	import { touchedRelease } from '#lib/release-notes.ts';
	import RunTools from '@geordi/ui/RunTools.svelte';
	import DiffStat from '@geordi/ui/DiffStat.svelte';
	import TeamReleaseNotes, { releaseSummary } from './TeamReleaseNotes.svelte';
	import Button from '@geordi/ui/Button.svelte';
	import OutlineChanges from './OutlineChanges.svelte';
	import TaskList from './TaskList.svelte';
	import TeamAvatar from './TeamAvatar.svelte';
	import type TeamRun from './TeamRun.svelte';
	import { activityQuery, isBusy, isWorking, sessionId, type TeamRoster } from './team-work.ts';
	import OutlineNode from '@geordi/ui/OutlineNode.svelte';
	import { resolve } from '$app/paths';
	import OutlinePullLink from './OutlinePullLink.svelte';
	import OutlineDiffButton from './OutlineDiffButton.svelte';
	import { neutralFrame, useOutline } from '@geordi/ui/outline';
	import type { OutlineReview } from './TeamOutline.svelte';

	let {
		id,
		inspect,
		checkout,
		storageKey,
		checkoutLabel,
		runs,
		terminalTabs,
		openShell,
		showTerminal,
		closeTerminal,
		comparisons,
		activePath,
		showDiff,
		ribbonFor
	}: OutlineReview & {
		id: string;
		inspect: (event: MouseEvent, key: string) => void;
		checkout: TeamRoster['checkouts'][number];
		storageKey: string;
		runs: Record<string, TeamRun | undefined>;
		terminalTabs: ReadonlyMap<string, { name: string; label: string; active: boolean }[]>;
		openShell: (tree: string, initialCommand?: string, fresh?: boolean) => void;
		showTerminal: (tree: string, name: string) => void;
		closeTerminal: (tree: string, name: string) => void;
	} = $props();
	const { isOpen, setOpen } = useOutline().folds;
	const { tree, local, linked, agents } = $derived(checkout);
	const key = $derived('tree:' + tree);
	const branch = $derived(checkoutLabel(tree));
	// Folded, the row shows who worked here: those still at it first. A teammate nobody
	// has given work yet has a session too, but no turn.
	const crew = $derived(
		isOpen(key)
			? []
			: agents
					.filter((s) => isBusy(s) || s.lastTurn !== null)
					.toSorted(
						(a, b) =>
							Number(isWorking(b)) - Number(isWorking(a)) || Number(isBusy(b)) - Number(isBusy(a))
					)
	);
	const crewLabel = $derived(
		crew
			.map((s) => s.name + (isWorking(s) ? ' (working)' : isBusy(s) ? ' (needs input)' : ''))
			.join(', ')
	);
	const run = $derived(runs[tree]);
	const live = $derived(run?.live.current);
	const terminals = $derived(terminalTabs.get(tree) ?? []);
	const tasks = $derived(run?.runner.tasks ?? []);
	const release = $derived(
		live?.available ? touchedRelease(live.release, run?.releaseEditor) : undefined
	);
	const showTasks = $derived(!!live?.available && !!(tasks.length || run?.runner.config?.problem));
	const sections = $derived([linked, local?.files, live?.available, showTasks, release]);
</script>

{#snippet runTools({ runner }: TeamRun)}
	<RunTools
		tasks={runner.tasks}
		stateOf={runner.jobState}
		runDefault={runner.runDefault}
		stop={runner.stop}
	/>
{/snippet}

<OutlineNode
	color={neutralFrame}
	rowKey={key}
	count={agents.length + sections.filter(Boolean).length}
	title={branch}
	hint={branch}
	description={crewLabel}
	class="h-full font-mono text-xs text-ink"
>
	{#snippet summary()}
		{#if crew.length}
			<!-- A narrow pane keeps the branch readable: only the first agent shows there, unless it has finished. -->
			<span
				aria-hidden="true"
				title={crewLabel}
				data-crew
				class={[
					'mr-2 ml-auto flex shrink-0 items-center gap-1 pl-1',
					!isBusy(crew[0]) && '@max-sm/outline:hidden'
				]}
			>
				{#each crew.slice(0, 3) as session, i (sessionId(session))}
					<span
						class={[
							'size-4 *:size-full',
							!isBusy(session) && 'opacity-60',
							i > 0 && '@max-sm/outline:hidden'
						]}
					>
						<TeamAvatar name={session.name} compact working={isWorking(session)} />
					</span>
				{/each}
				{#if crew.length > 3}
					<span class="item-meta text-muted @max-sm/outline:hidden">+{crew.length - 3}</span>
				{/if}
			</span>
		{/if}
	{/snippet}
	{#snippet actions()}
		{#if local?.files}
			<!-- Beside next steps in a narrow pane, the branch needs the room. Changes has the totals too. -->
			<DiffStat
				class={['mr-2 font-mono item-meta', ribbonFor?.(tree) && '@max-sm/outline:hidden']}
				added={local.added}
				removed={local.removed}
			/>
		{/if}
		{#if run && live?.available}
			<div class="tools not-last:mr-1">
				{@render runTools(run)}
				<Button
					variant="ghost"
					size="sm"
					label="Open terminal"
					icon="icon-[lucide--square-terminal]"
					disabled={!live.terminalsReady || !!run.live.error}
					onclick={() => openShell(tree)}
				/>
			</div>
		{/if}
		{@render ribbonFor?.(tree)?.(true)}
	{/snippet}
	{#each agents as session (sessionId(session))}
		<OutlineItem
			label={session.name}
			href={resolve(`/workspaces/[id]${activityQuery(session)}`, { id })}
			onclick={(event) => inspect(event, sessionId(session))}
		>
			{#snippet icon()}<span class="size-4 *:size-full">
					<TeamAvatar name={session.name} compact working={isWorking(session)} />
				</span>{/snippet}
		</OutlineItem>
	{/each}
	{#if linked}<OutlinePullLink pull={linked} />{/if}
	{#if local?.files}
		<OutlineNode rowKey={'changes:' + tree} title="Changes" count={local.files}>
			{#snippet summary()}
				<span aria-hidden="true" class="ml-auto">
					<DiffStat class="font-mono item-meta" added={local.added} removed={local.removed} />
				</span>
			{/snippet}
			{#snippet actions()}
				<OutlineDiffButton open={() => showDiff(local)} />
			{/snippet}
			<OutlineChanges
				{comparisons}
				item={local}
				open={(path) => showDiff(local, path)}
				activePath={activePath?.key === tree ? activePath.path : undefined}
			/>
		</OutlineNode>
	{/if}
	{#if live?.available}
		{@const terminalKey = 'terminals:' + tree}
		<OutlineNode rowKey={terminalKey} title="Terminals" count={terminals.length}>
			{#snippet actions()}
				<Button
					variant="ghost"
					size="sm"
					label="New terminal"
					icon="icon-[lucide--square-terminal]"
					disabled={!live.terminalsReady || !!run?.live.error}
					onclick={() => {
						setOpen(terminalKey, true);
						openShell(tree, undefined, true);
					}}
				/>
			{/snippet}
			{#each terminals as terminal (terminal.name)}
				<OutlineItem
					label={terminal.label}
					current={terminal.active}
					onclick={() => showTerminal(tree, terminal.name)}
				>
					{#snippet icon()}<span class="icon-[lucide--square-terminal] size-4"></span>{/snippet}
					{#snippet actions()}<Button
							variant="ghost"
							size="sm"
							label={'Close ' + terminal.label}
							icon="icon-[lucide--x]"
							class="opacity-0 group-hover/leaf:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100"
							onclick={() => closeTerminal(tree, terminal.name)}
						/>
					{/snippet}
				</OutlineItem>
			{:else}
				<p class="px-2 py-1 text-muted">
					{live.terminalsReady ? 'No open terminals' : 'Waiting for terminals'}
				</p>
			{/each}
		</OutlineNode>
		{#if showTasks && run}
			<OutlineNode rowKey={'tasks:' + tree} title="Tasks" count={tasks.length}>
				{#snippet actions()}
					{#if run.runner.config?.problem}
						<span class="truncate item-meta text-danger">Invalid configuration</span>
					{:else}
						<div class="tools">
							{@render runTools(run)}
						</div>
					{/if}
				{/snippet}
				<TaskList foldKey={storageKey + ':tasks:' + tree} runner={run.runner} />
			</OutlineNode>
		{/if}
		{#if release && run}
			{@const target = local ?? linked}
			<!-- Its summary counts the notes. They are text, not rows. -->
			<OutlineNode rowKey={'release:' + tree} title="Release notes" count={0} class="h-full pr-2">
				{#snippet summary()}{@render releaseSummary(release)}{/snippet}
				<div class="px-2 py-2">
					<TeamReleaseNotes
						{release}
						editor={run.releaseEditor}
						onsave={run.saveNote}
						onallow={run.allowRelease}
						onopen={target ? (path) => showDiff(target, path) : undefined}
					/>
				</div>
			</OutlineNode>
		{/if}
	{:else if !local?.files}
		<p class="px-2 py-1 text-muted">
			{live ? 'Unavailable' : 'Waiting for checkout'}
		</p>
	{/if}
</OutlineNode>
