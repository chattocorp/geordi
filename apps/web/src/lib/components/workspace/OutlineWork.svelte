<script lang="ts">
	import BranchPicker from './BranchPicker.svelte';
	import OutlineItem from '@geordi/ui/OutlineItem.svelte';
	import OutlineNode from '@geordi/ui/OutlineNode.svelte';
	import RunTools from '@geordi/ui/RunTools.svelte';
	import Loading from '@geordi/ui/Loading.svelte';
	import Ring from '@geordi/ui/Ring.svelte';
	import Button from '@geordi/ui/Button.svelte';
	import { neutralFrame, useOutline } from '@geordi/ui/outline';
	import { openPullStanding } from '@geordi/ui/actions';
	import StandingIcon from '@geordi/ui/StandingIcon.svelte';
	import Notice from '#lib/ui/Notice.svelte';
	import { resolve } from '$app/paths';
	import Markdown from '../Markdown.svelte';
	import OutlineChanges from './OutlineChanges.svelte';
	import OutlineCrew from './OutlineCrew.svelte';
	import OutlineExtra from './OutlineExtra.svelte';
	import OutlineRelease, { releaseOf } from './OutlineRelease.svelte';
	import OutlineSetup, { setupButton, setupWaits } from './OutlineSetup.svelte';
	import PullStatus from './PullStatus.svelte';
	import TaskList from './TaskList.svelte';
	import TeamAvatar from '@geordi/ui/TeamAvatar.svelte';
	import TeamChecks, { checkSections, checksSummary } from './TeamChecks.svelte';
	import {
		extraRow,
		pullSectionKey,
		subtreeKey,
		treeSectionKey,
		type WorkRow
	} from './outline-rows.ts';
	import {
		activityQuery,
		isActive,
		isWorking,
		keyOf,
		pullColor,
		sessionId,
		type Pull,
		type TeamRoster
	} from './team-work.ts';
	import type { OutlineCheckouts, OutlineReview } from './TeamOutline.svelte';

	type Checkout = TeamRoster['checkouts'][number];
	/** A piece of work: a worktree, a pull request, or a pull request with its worktrees. */
	let {
		row,
		base,
		id,
		inspect,
		inspected,
		storageKey,
		runs,
		terminalTabs,
		openShell,
		showTerminal,
		closeTerminal,
		checkoutLabel,
		extraLabel,
		comparisons,
		activePath,
		showDiff,
		ribbonFor,
		repositoryLink
	}: OutlineReview &
		OutlineCheckouts & {
			row: WorkRow;
			/** The pull request it is stacked on. */
			base?: Pull;
			storageKey: string;
		} = $props();
	const outline = useOutline();
	const { isOpen, setOpen } = outline.folds;
	const { pull, checkouts, extras } = $derived(row);
	/** The one it is worked on in. With several, each has a row of its own underneath. */
	const checkout = $derived(checkouts.length === 1 ? checkouts[0] : undefined);
	const open = $derived(isOpen(row.key));
	const branch = $derived(checkout ? checkoutLabel(checkout.tree) : '');
	const title = $derived(pull?.title ?? branch);
	const local = $derived(checkout?.local?.files ? checkout.local : undefined);

	// Only an open row fetches what is not known yet.
	const checksOpen = $derived(
		!!pull &&
			(['checks', 'otherChecks'] as const).some((name) => isOpen(pullSectionKey(pull, name)))
	);
	const details = $derived(pull && comparisons.details(pull, open, checksOpen));
	const checks = $derived(pull ? checkSections(pull, details?.pull) : []);
	const ribbon = $derived(ribbonFor?.({ pull, tree: checkout?.tree }));
	/** Without one worktree to act in, a pull request still says how it stands. */
	const standing = $derived(
		!checkout && pull?.state === 'open' && details?.pull ? openPullStanding(details.pull) : null
	);

	/** Who works or worked there: those still at it first. A teammate nobody has given work yet
	 * has a session too, but no turn. */
	const crewOf = (trees: Checkout[]) =>
		trees
			.flatMap(({ agents }) => agents)
			.filter((s) => isActive(s) || s.lastTurn !== null)
			.toSorted(
				(a, b) =>
					Number(isWorking(b)) - Number(isWorking(a)) || Number(isActive(b)) - Number(isActive(a))
			);
	const crewLabel = (trees: Checkout[]) =>
		crewOf(trees)
			.map((s) => s.name + (isWorking(s) ? ' (working)' : isActive(s) ? ' (needs input)' : ''))
			.join(', ');
	const runsOf = (trees: Checkout[]) => trees.flatMap(({ tree }) => runs[tree] ?? []);
	function setupOf(tree: string) {
		const run = runs[tree];
		return run?.live.current?.available ? run.runner.setupState : undefined;
	}
	/** The worktree whose setup waits for the person. */
	const unprepared = $derived(checkouts.find(({ tree }) => setupWaits(setupOf(tree))));
	/** Where the pull request goes, if that is not where they go as a rule. */
	const target = $derived.by(() => {
		const main = checkouts.map(({ tree }) => runs[tree]?.live.current?.defaultBranch).find(Boolean);
		const known = pull && details?.pull?.base;
		return main && known && known !== main ? known : undefined;
	});
	const differs = $derived.by(() => {
		if (!pull || !local) return;
		if (local.uncommitted) return local.uncommitted + ' uncommitted';
		if (local.unpushed) return local.unpushed + ' unpushed';
	});
</script>

{#snippet crew(trees: Checkout[])}
	<OutlineCrew
		crew={crewOf(trees)}
		runs={runsOf(trees)}
		openShell={() => openShell(trees[0].tree)}
	/>
{/snippet}

{#snippet agentRows({ agents }: Checkout)}
	{#each agents as session (sessionId(session))}
		<OutlineItem
			label={session.name}
			href={resolve(`/workspaces/[id]${activityQuery(session)}`, { id })}
			onclick={(event) => inspect(event, sessionId(session))}
			current={sessionId(session) === inspected}
		>
			{#snippet icon()}<span class="size-4 *:size-full">
					<TeamAvatar name={session.name} compact working={isWorking(session)} />
				</span>{/snippet}
		</OutlineItem>
	{/each}
{/snippet}

{#snippet comparedWith({ tree, local }: Checkout)}
	{@const run = runs[tree]}
	{@const live = run?.live.current}
	{@const compared = live?.available ? live.pullTarget || live.target : undefined}
	<!-- A pull request without a row, such as a dismissed one, still sets it. -->
	{@const byPull = !!(live?.pullTarget || local?.pull)}
	{#if compared && live}
		<OutlineItem label="Compared with">
			{#snippet icon()}<span class="icon-[lucide--git-branch] size-4"></span>{/snippet}
			{#snippet summary()}
				{#if byPull}
					<span
						class="truncate font-mono text-xs"
						title={'Compared with ' + compared + ' · Set by the pull request'}
					>
						{compared}
					</span>
				{/if}
			{/snippet}
			{#snippet actions()}
				{#if !byPull}
					<span class="mr-auto flex min-w-0">
						<BranchPicker
							listBranches={run.listBranches}
							repoId={live.repoId}
							target={compared}
							main={live.base === compared ? undefined : compared}
							without={live.branch ?? undefined}
							label="Compared with"
							icon=""
							title={'Compared with ' + compared}
							bind:value={
								() => (live.base === compared ? live.base : ''),
								(value) => void run.changeBase(value)
							}
						/>
					</span>
				{/if}
			{/snippet}
		</OutlineItem>
	{/if}
{/snippet}

{#snippet localChanges({ tree }: Checkout, item: NonNullable<Checkout['local']>, differs?: string)}
	<OutlineChanges
		rowKey={treeSectionKey(tree, 'changes')}
		{item}
		files={item.files}
		lines={item}
		{differs}
		{comparisons}
		{showDiff}
		href={resolve(`/workspaces/[id]?changes=${encodeURIComponent(tree)}`, { id })}
		activePath={activePath?.key === tree ? activePath.path : undefined}
	/>
{/snippet}

<!-- What a worktree has after its changes. -->
{#snippet workbench({ tree, local }: Checkout)}
	{@const run = runs[tree]}
	{@const live = run?.live.current}
	{@const release = releaseOf(run)}
	{#if release && run}
		{@const item = local ?? pull}
		<!-- A note not pushed yet is only in the worktree's own diff. -->
		<OutlineRelease {tree} {run} {release} onopen={item && ((path) => showDiff(item, path))} />
	{/if}
	{#if live?.available && run}
		{@const { runner } = run}
		{@const terminals = terminalTabs.get(tree) ?? []}
		{@const terminalKey = treeSectionKey(tree, 'terminals')}
		<OutlineNode rowKey={terminalKey} title="Terminals" count={terminals.length}>
			{#snippet actions()}
				<Button
					variant="ghost"
					size="sm"
					label="New terminal"
					icon="icon-[lucide--square-terminal]"
					disabled={!live.terminalsReady || !!run.live.error}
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
		{#if runner.listed}
			<OutlineNode rowKey={treeSectionKey(tree, 'tasks')} title="Tasks" count={runner.tasks.length}>
				{#snippet actions()}
					{#if runner.config?.problem}
						<span class="truncate item-meta text-danger">Invalid configuration</span>
					{:else}
						<div class="tools">
							<RunTools
								tasks={runner.tasks}
								stateOf={runner.jobState}
								runDefault={runner.runDefault}
								stop={runner.stop}
							/>
						</div>
					{/if}
				{/snippet}
				<TaskList foldKey={storageKey + ':tasks:' + tree} {runner} />
			</OutlineNode>
		{/if}
	{:else if !local?.files}
		<p class="px-2 py-1 text-muted">{live ? 'Unavailable' : 'Waiting for checkout'}</p>
	{/if}
{/snippet}

{#snippet setupRow({ tree }: Checkout)}
	{@const setup = setupOf(tree)}
	{@const run = runs[tree]}
	{#if setup && run}<OutlineSetup runner={run.runner} {setup} />{/if}
{/snippet}

<!-- One of several worktrees on the pull request, with only what is its own. -->
{#snippet subtree(each: Checkout)}
	{@const key = subtreeKey(each.tree)}
	{@const name = checkoutLabel(each.tree)}
	{@const setup = setupOf(each.tree)}
	{@const run = runs[each.tree]}
	{@const open = isOpen(key)}
	<div data-checkout={each.tree}>
		<OutlineNode
			rowKey={key}
			title={name}
			count={0}
			hint={[name, crewLabel([each])].filter(Boolean).join(' · ')}
			description={crewLabel([each])}
			class="h-full font-mono text-xs"
		>
			{#snippet actions()}
				{#if !open}
					{@render crew([each])}
					{#if setup && run && setupWaits(setup)}{@render setupButton(run.runner, setup)}{/if}
				{/if}
				{@render ribbonFor?.({ tree: each.tree })?.({ folded: !open })}
			{/snippet}
			{@render setupRow(each)}
			{@render agentRows(each)}
			{#if each.local?.files}{@render localChanges(each, each.local)}{/if}
			{@render workbench(each)}
		</OutlineNode>
	</div>
{/snippet}

{#snippet pullSections(pull: Pull, details: ReturnType<typeof comparisons.details>)}
	<OutlineNode rowKey={pullSectionKey(pull, 'description')} title="Description" count={0}>
		{#snippet actions()}{@render repositoryLink(pull)}{/snippet}
		<div class="px-2 py-2 text-sm wrap-anywhere">
			{#if details.pull?.body?.trim()}
				<Markdown text={details.pull.body} />
			{:else if details.pull && (!pull.reported || details.pull.body !== undefined)}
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
		<OutlineNode
			rowKey={pullSectionKey(pull, list.id)}
			title={list.title}
			count={0}
			class="h-full pr-2"
		>
			{#snippet summary()}
				<span class="ml-1 flex shrink-0">
					<Ring parts={list.results.parts} label={list.results.text} />
				</span>
				{@render checksSummary(list)}
			{/snippet}
			<TeamChecks section={list} {details} />
		</OutlineNode>
	{:else}
		{#if details.loading}
			<Loading label="Loading checks…" />
		{:else if details.problem}
			<p class="px-2 py-1 text-muted">{details.problem}</p>
		{/if}
	{/each}
{/snippet}

<!-- Its tasks and terminals are those of its worktree, for the keyboard shortcuts. -->
<div data-checkout={checkout?.tree ?? ''}>
	<OutlineNode
		color={pull ? pullColor(pull) : neutralFrame}
		rowKey={row.key}
		count={0}
		{title}
		hint={[
			pull && keyOf(pull),
			title,
			base && 'Based on ' + keyOf(base),
			pull && checkouts.map(({ tree }) => checkoutLabel(tree)).join(', '),
			crewLabel(checkouts)
		]
			.filter(Boolean)
			.join(' · ')}
		description={crewLabel(checkouts)}
		class={['h-full', !pull && 'font-mono text-xs text-ink'].filter(Boolean).join(' ')}
	>
		{#snippet beforeTitle()}
			{#if pull}
				<span class="-ml-1">
					<PullStatus item={pull} label={pull.draft ? 'Draft' : pull.state} />
				</span>
				<!-- Short of room, a folded row is for its title. -->
				<span class={['shrink-0 text-muted', !open && '@max-md/outline:sr-only']}>
					{keyOf(pull)}
				</span>
			{/if}
		{/snippet}
		{#snippet summary()}{#if base}<span class="sr-only">Based on {keyOf(base)}</span>{/if}{/snippet}
		{#snippet actions()}
			{@const run = unprepared && runs[unprepared.tree]}
			{@const setup = unprepared && setupOf(unprepared.tree)}
			{#if !open && checkouts.length}{@render crew(checkouts)}{/if}
			{#if !open && unprepared && run && setup}
				<!-- With several worktrees, only the row of each says which one it is for. -->
				{@render setupButton(
					run.runner,
					setup,
					checkout ? undefined : () => void outline.jump([row.key, subtreeKey(unprepared.tree)])
				)}
			{:else if ribbon}
				{@render ribbon({
					folded: !open,
					onopenchecks: pull && (() => void outline.jump([row.key, pullSectionKey(pull, 'checks')]))
				})}
			{:else if standing}
				<StandingIcon {standing} />
			{/if}
		{/snippet}

		{#if checkout}
			{@render setupRow(checkout)}
			{@render agentRows(checkout)}
		{/if}
		<!-- Several worktrees name their own branches: then this is only for where they all go. -->
		{#if pull && (checkout || target)}
			<OutlineItem
				label={checkout ? branch : 'Goes into'}
				title={checkout && branch}
				class={checkout && 'font-mono text-xs'}
			>
				{#snippet icon()}<span class="icon-[lucide--git-branch] size-4"></span>{/snippet}
				{#snippet summary()}
					{#if target}
						{#if checkout}<span class="icon-[lucide--arrow-right] size-3.5 shrink-0"></span>{/if}
						<span class="truncate font-mono text-xs" title="Goes into {target}">{target}</span>
					{/if}
				{/snippet}
			</OutlineItem>
		{/if}
		{#each extras as extra (extraRow(extra).at(-1))}
			<OutlineExtra {extra} label={extraLabel(extra)} within />
		{/each}
		{#each checkout ? [] : checkouts as each (each.tree)}{@render subtree(each)}{/each}
		{#if pull && details}
			{@render pullSections(pull, details)}
		{:else if checkout}
			{@render comparedWith(checkout)}
		{/if}
		{#if checkout && local}
			{@render localChanges(checkout, local, differs)}
		{:else if pull}
			<OutlineChanges
				rowKey={checkout
					? treeSectionKey(checkout.tree, 'changes')
					: pullSectionKey(pull, 'changes')}
				item={pull}
				files={pull.stats?.files ?? 0}
				lines={pull.stats && {
					added: pull.stats.additions ?? 0,
					removed: pull.stats.deletions ?? 0
				}}
				{comparisons}
				{showDiff}
				activePath={activePath?.key === keyOf(pull) ? activePath.path : undefined}
			/>
		{/if}
		{#if checkout}{@render workbench(checkout)}{/if}
	</OutlineNode>
</div>
