<script lang="ts">
	import BranchPicker from './BranchPicker.svelte';
	import OutlineItem from '@geordi/ui/OutlineItem.svelte';
	import OutlineNode from '@geordi/ui/OutlineNode.svelte';
	import DiffStat from '@geordi/ui/DiffStat.svelte';
	import RunTools, { runningTasks } from '@geordi/ui/RunTools.svelte';
	import Loading from '@geordi/ui/Loading.svelte';
	import Ring from '@geordi/ui/Ring.svelte';
	import Button from '@geordi/ui/Button.svelte';
	import { neutralFrame, useOutline } from '@geordi/ui/outline';
	import { openPullStanding } from '@geordi/ui/actions';
	import StandingIcon from '@geordi/ui/StandingIcon.svelte';
	import Notice from '#lib/ui/Notice.svelte';
	import { resolve } from '$app/paths';
	import Markdown from '../Markdown.svelte';
	import OutlineAgents from './OutlineAgents.svelte';
	import OutlineDiffButton from './OutlineDiffButton.svelte';
	import OutlineChanges from './OutlineChanges.svelte';
	import OutlineCrew from './OutlineCrew.svelte';
	import OutlineExtra from './OutlineExtra.svelte';
	import OutlineRelease, { releaseOf } from './OutlineRelease.svelte';
	import OutlineSetup, { setupButton, setupWaits } from './OutlineSetup.svelte';
	import PullStatus from './PullStatus.svelte';
	import TaskList from './TaskList.svelte';
	import TeamChecks, { checkSections, checksSummary } from './TeamChecks.svelte';
	import {
		extraRow,
		pullSectionKey,
		subtreeKey,
		treeSectionKey,
		type WorkRow
	} from './outline-rows.ts';
	import {
		crewOf,
		sessionId,
		isActive,
		isWorking,
		keyOf,
		pullColor,
		type Pull,
		type TeamItem,
		type Member,
		type TeamRoster
	} from './team-work.ts';
	import type { Ribbon } from './TeamPullRibbon.svelte';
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
		answer,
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
	/** Lines changed: in its one worktree if known, else in the pull request. */
	const lines = $derived(
		local ??
			(pull?.stats && { added: pull.stats.additions ?? 0, removed: pull.stats.deletions ?? 0 })
	);

	// Only an open row fetches what is not known yet.
	const checksOpen = $derived(
		!!pull &&
			(['checks', 'otherChecks'] as const).some((name) => isOpen(pullSectionKey(pull, name)))
	);
	const details = $derived(pull && comparisons.details(pull, open, checksOpen));
	const checks = $derived(pull ? checkSections(pull, details?.pull) : []);
	/** Without one worktree to act in, a pull request still says how it stands. */
	const standing = $derived(
		!checkout && pull?.state === 'open' && details?.pull ? openPullStanding(details.pull) : null
	);

	const crewLabel = (trees: Checkout[]) =>
		crewOf(trees.flatMap(({ agents }) => agents))
			.map((s) => s.name + (isWorking(s) ? ' (working)' : isActive(s) ? ' (needs input)' : ''))
			.join(', ');
	const runsOf = (trees: Checkout[]) => trees.flatMap(({ tree }) => runs[tree] ?? []);
	function setupOf(tree: string) {
		const run = runs[tree];
		return run?.live.current?.available ? run.runner.setupState : undefined;
	}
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
	// Pick the message and action together so a busy sibling cannot mask a question.
	function workDetail(
		trees: Checkout[],
		crew: Member[],
		setup: ReturnType<typeof setupOf>,
		ribbon: Ribbon | undefined,
		item?: TeamItem,
		pr?: Pull
	) {
		const question = crew.find((m) => m.asking);
		if (question)
			return {
				kind: 'question',
				session: sessionId(question),
				text: question.name + ' has a question',
				tone: 'text-accent-ink'
			} as const;
		if (setup === 'failed')
			return { kind: 'setup', text: 'Setup failed', tone: 'text-danger' } as const;
		if (setup === 'review')
			return { kind: 'setup', text: 'Setup needs approval', tone: 'text-accent-ink' } as const;
		const failed = crew.find((m) => m.status === 'idle' && m.lastTurn === 'failed');
		if (failed)
			return {
				kind: 'failed',
				session: sessionId(failed),
				text: failed.name + ' stopped',
				tone: 'text-danger'
			} as const;
		const state = ribbon?.standing ?? (pr && standing);
		if (pr?.state === 'open' && pr.checks === 'failure' && !ribbon)
			return { kind: 'checks', text: 'Checks failing', tone: 'text-danger' } as const;
		if (state?.tone === 'danger' || (pr?.state === 'open' && pr.checks === 'failure'))
			return {
				kind: 'ribbon',
				text: state?.tone === 'danger' ? state.label : 'Checks failing',
				tone: 'text-danger'
			} as const;
		if (ribbon && (ribbon.keepVisible || state?.tone === 'ok' || (pr && pr.state !== 'open')))
			return { kind: 'ribbon', text: state?.label ?? 'Branch status', tone: 'text-muted' } as const;
		const worker = crew.find(isWorking);
		if (worker)
			return {
				kind: ribbon?.primary === 'create-pull' ? 'ribbon' : 'activity',
				text: worker.name + ' is working',
				tone: 'text-muted'
			} as const;
		if (pr?.state === 'open' && pr.checks === 'pending' && !state)
			return { kind: 'checks', text: 'Checks running', tone: 'text-muted' } as const;
		const files = item && ('number' in item ? item.stats?.files : item.files);
		if (files && (!ribbon || ribbon.primary === 'commit'))
			return {
				kind: 'review',
				text: files + (files === 1 ? ' file changed' : ' files changed'),
				tone: 'text-muted'
			} as const;

		if (state) return { kind: 'ribbon', text: state.label, tone: 'text-muted' } as const;
		const tasks = runsOf(trees).flatMap(({ runner }) =>
			runningTasks(runner.tasks, runner.jobState)
		);
		if (tasks.length)
			return {
				kind: 'activity',
				text:
					tasks.length === 1
						? (tasks[0].label ?? tasks[0].name) + ' running'
						: tasks.length + ' tasks running',
				tone: 'text-muted'
			} as const;
	}

	function headerFor(trees: Checkout[], pr?: Pull) {
		const only = trees.length === 1 ? trees[0].tree : undefined;
		const waiting = trees.find(({ tree }) => setupWaits(setupOf(tree)))?.tree;
		const setup = waiting ? setupOf(waiting) : undefined;
		const ribbon = ribbonFor?.({ pull: pr, tree: only });
		const crew = crewOf(trees.flatMap(({ agents }) => agents));
		const item = trees.length === 1 && trees[0].local?.files ? trees[0].local : pr;
		const detail = workDetail(trees, crew, setup, ribbon, item, pr);
		return { trees, only, waiting, setup, ribbon, crew, item, detail, pr } as const;
	}
	const linesChanged = ({ added, removed }: { added: number; removed: number }) =>
		`${added} added, ${removed} removed`;
	type Header = ReturnType<typeof headerFor>;
	const header = $derived(headerFor(checkouts, pull));
</script>

<!-- The lines changed, which lead to the files they are in. -->
{#snippet lineCounts(
	{ only, pr }: Header,
	{ added, removed }: { added: number; removed: number },
	extra?: string
)}
	{#if added || removed}
		<button
			type="button"
			title="Show changes"
			aria-label={`Show changes: ${linesChanged({ added, removed })}`}
			class={['h-6 shrink-0 rounded-control px-1 hover:bg-hover', extra]}
			onclick={() =>
				void outline.jump([
					row.key,
					...(only && checkouts.length > 1 ? [subtreeKey(only)] : []),
					...(only ? [treeSectionKey(only, 'changes')] : pr ? [pullSectionKey(pr, 'changes')] : [])
				])}
		>
			<DiffStat class="font-mono item-meta" {added} {removed} />
		</button>
	{/if}
{/snippet}

<!-- Only the children depend on the fold state. -->
{#snippet headerActions(header: Header, lines?: { added: number; removed: number })}
	{@const { trees, only, waiting, setup, ribbon, crew, item, detail, pr } = header}
	{@const run = waiting && runs[waiting]}
	{@const statsBelow = detail?.kind === 'activity' || detail?.kind === 'review'}
	{#if detail && !statsBelow && lines}
		{@render lineCounts(header, lines, '@max-2xs/outline:hidden')}
		<!-- Without room for them, they are only read out. -->
		{#if lines.added || lines.removed}
			<span class="sr-only hidden @max-2xs/outline:block">{linesChanged(lines)}</span>
		{/if}
	{/if}
	{#if trees.length}
		<OutlineCrew
			{crew}
			runs={runsOf(trees)}
			terminal={only ? () => openShell(only) : undefined}
			reveal={only
				? () =>
						void outline.jump([
							row.key,
							...(checkouts.length > 1 ? [subtreeKey(only)] : []),
							treeSectionKey(only, 'tasks')
						])
				: undefined}
		/>
	{/if}
	<div
		data-outline-detail={detail ? '' : undefined}
		class={detail
			? 'flex min-h-7 w-full min-w-0 flex-wrap items-center gap-x-1 pb-1 pl-8 text-xs'
			: 'contents'}
	>
		{#if detail}
			<span title={detail.text} class={['min-w-0 flex-1 truncate', detail.tone]}>
				{detail.text}
			</span>
		{/if}
		{#if lines && statsBelow}
			{@render lineCounts(header, lines)}
		{/if}
		{#if ribbon && detail?.kind !== 'review'}
			{@render ribbon.render({
				stable: detail?.kind === 'ribbon',
				onopenchecks: pr && (() => void outline.jump([row.key, pullSectionKey(pr, 'checks')]))
			})}
		{/if}
		{#if detail?.kind === 'question'}
			<Button size="xs" variant="primary" onclick={() => answer(detail.session)}>Answer</Button>
		{:else if waiting && run && (setup === 'review' || setup === 'failed')}
			{@render setupButton(
				run.runner,
				setup,
				only ? undefined : () => void outline.jump([row.key, subtreeKey(waiting)])
			)}
		{:else if detail?.kind === 'checks' && pr}
			<Button size="xs" onclick={() => void outline.jump([row.key, pullSectionKey(pr, 'checks')])}>
				Inspect
			</Button>
		{:else if detail?.kind === 'failed'}
			<Button size="xs" onclick={(event) => inspect(event, detail.session)}>Inspect</Button>
		{:else if detail?.kind === 'review' && item}
			<OutlineDiffButton
				follow={() => comparisons.follow(() => (comparisons.started(item) ? item : undefined))}
				open={(path) => showDiff(item, path)}
				href={'number' in item
					? undefined
					: resolve(`/workspaces/[id]?changes=${encodeURIComponent(item.id)}`, { id })}
			/>
		{:else if !ribbon && pr && standing && !statsBelow}
			<StandingIcon {standing} />
		{/if}
	</div>
{/snippet}

{#snippet agentRows({ tree, agents }: Checkout)}
	<OutlineAgents rowKey={treeSectionKey(tree, 'agents')} {agents} {id} {inspect} {inspected} />
{/snippet}

{#snippet comparedWith({ tree, local }: Checkout)}
	{@const run = runs[tree]}
	{@const live = run?.live.current}
	{@const compared = live?.available ? live.pullTarget || live.target : undefined}
	<!-- A pull request without a row, such as a dismissed one, still sets it. -->
	{@const byPull = !!(live?.pullTarget || local?.pull)}
	{#if compared && live}
		<OutlineItem label="Base branch">
			{#snippet icon()}<span class="icon-[lucide--git-branch] size-4"></span>{/snippet}
			{#snippet summary()}
				{#if byPull}
					<span
						class="truncate font-mono text-xs"
						title={'Base branch: ' + compared + ' · Set by the pull request'}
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
							label="Base branch"
							icon=""
							title={'Base branch: ' + compared}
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

{#snippet localChanges(
	header: Header,
	{ tree }: Checkout,
	item: NonNullable<Checkout['local']>,
	differs?: string
)}
	<OutlineChanges
		rowKey={treeSectionKey(tree, 'changes')}
		{item}
		files={item.files}
		headerReview={header.detail?.kind === 'review'}
		commit={header.detail?.kind === 'review' ? header.ribbon : undefined}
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
	{#if live?.available && run}
		{@const { runner } = run}
		{@const terminals = terminalTabs.get(tree) ?? []}
		{@const terminalKey = treeSectionKey(tree, 'terminals')}
		{#if runner.listed}
			<OutlineNode rowKey={treeSectionKey(tree, 'tasks')} title="Tasks" count={runner.tasks.length}>
				{#snippet actions()}
					{#if runner.config?.problem}
						<span class="truncate item-meta text-danger">Invalid configuration</span>
					{:else}
						<div class="tools">
							<RunTools
								labelled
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
		<OutlineNode rowKey={terminalKey} title="Terminals" count={terminals.length}>
			{#snippet actions()}
				<Button
					variant="ghost"
					size="sm"
					label="New terminal"
					icon="icon-[lucide--plus]"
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
	{:else if !local?.files}
		<p class="px-2 py-1 text-muted">{live ? 'Unavailable' : 'Waiting for checkout'}</p>
	{/if}
	{#if release && run}
		{@const item = local ?? pull}
		<!-- A note not pushed yet is only in the worktree's own diff. -->
		<OutlineRelease {tree} {run} {release} onopen={item && ((path) => showDiff(item, path))} />
	{/if}
{/snippet}

{#snippet setupRow({ tree }: Checkout, header: Header)}
	{@const setup = setupOf(tree)}
	{@const run = runs[tree]}
	{#if setup && run}
		{#if header.detail?.kind === 'setup'}
			{#if setup === 'failed'}<OutlineItem
					label="Setup output"
					onclick={() => run.runner.show('setup')}
				/>{/if}
		{:else}<OutlineSetup runner={run.runner} {setup} />{/if}
	{/if}
{/snippet}

<!-- One of several worktrees on the pull request, with only what is its own. -->
{#snippet subtree(each: Checkout)}
	{@const key = subtreeKey(each.tree)}
	{@const name = checkoutLabel(each.tree)}
	{@const nested = headerFor([each])}
	<div data-checkout={each.tree}>
		<OutlineNode
			rowKey={key}
			title={name}
			count={0}
			hint={[name, crewLabel([each])].filter(Boolean).join(' · ')}
			description={crewLabel([each])}
			class="h-8 font-mono text-xs"
		>
			{#snippet actions()}
				{@render headerActions(nested, each.local?.files ? each.local : undefined)}
			{/snippet}
			{@render setupRow(each, nested)}
			{#if each.local?.files}{@render localChanges(nested, each, each.local)}{/if}
			{@render workbench(each)}
			{@render agentRows(each)}
		</OutlineNode>
	</div>
{/snippet}

{#snippet description(pull: Pull, details: ReturnType<typeof comparisons.details>)}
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
{/snippet}

{#snippet checkRows(pull: Pull, details: ReturnType<typeof comparisons.details>)}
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
		class={['h-8', !pull && 'font-mono text-xs text-ink'].filter(Boolean).join(' ')}
	>
		{#snippet beforeTitle()}
			{#if pull}
				<span class="-ml-1">
					<PullStatus item={pull} label={pull.draft ? 'Draft' : pull.state} />
				</span>
				<!-- Reserve the same space for the title in both states. -->
				<span class="shrink-0 text-muted @max-md/outline:sr-only">
					{keyOf(pull)}
				</span>
			{/if}
		{/snippet}
		{#snippet summary()}{#if base}<span class="sr-only">Based on {keyOf(base)}</span>{/if}{/snippet}
		{#snippet actions()}
			{@render headerActions(header, lines)}
		{/snippet}

		{#if checkout}
			{@render setupRow(checkout, header)}
		{/if}
		{#if checkout && local}
			{@render localChanges(header, checkout, local, differs)}
		{:else if pull}
			<OutlineChanges
				rowKey={checkout
					? treeSectionKey(checkout.tree, 'changes')
					: pullSectionKey(pull, 'changes')}
				item={pull}
				files={pull.stats?.files ?? 0}
				headerReview={header.detail?.kind === 'review'}
				commit={header.detail?.kind === 'review' ? header.ribbon : undefined}
				{comparisons}
				{showDiff}
				activePath={activePath?.key === keyOf(pull) ? activePath.path : undefined}
			/>
		{/if}
		{#if pull && details}
			{@render checkRows(pull, details)}
		{/if}
		{#if checkout}{@render workbench(checkout)}{/if}
		{#each extras as extra (extraRow(extra).at(-1))}
			<OutlineExtra {extra} label={extraLabel(extra)} within />
		{/each}
		{#each checkout ? [] : checkouts as each (each.tree)}{@render subtree(each)}{/each}
		{#if pull && details}
			{@render description(pull, details)}
		{/if}
		{#if checkout}{@render agentRows(checkout)}{/if}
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
		{:else if checkout}
			{@render comparedWith(checkout)}
		{/if}
	</OutlineNode>
</div>
