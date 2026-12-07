<script lang="ts">
	import type { Snippet } from 'svelte';
	import { resolve } from '$app/paths';
	import { cubicOut } from 'svelte/easing';
	import { prefersReducedMotion } from 'svelte/motion';
	import { slide } from 'svelte/transition';
	import { watchScrollEdges } from '#lib/ui/scroll-edges.ts';
	import type { WorkspaceStanding } from '@geordi/ui/actions';
	import Dialog from '#lib/ui/Dialog.svelte';
	import RepoPicker from '#lib/components/workspace/RepoPicker.svelte';
	import Badge from '@geordi/ui/Badge.svelte';
	import Button from '@geordi/ui/Button.svelte';
	import ConnectionIndicator from './ConnectionIndicator.svelte';
	import RepoIcon from '#lib/components/RepoIcon.svelte';
	import { settingsPath } from '#lib/components/settings.svelte.ts';
	import WorkspaceRow from '@geordi/ui/WorkspaceRow.svelte';
	import {
		actFromAfar,
		archiveAndNavigate,
		continueFromAfar,
		snoozeAndNavigate
	} from '#lib/components/workspace/afar.svelte.ts';
	import { beingArchived } from '#lib/components/workspace/archive.svelte.ts';
	import { pendingPullAction, pullActionPending } from '#lib/components/workspace/review.svelte.ts';
	import RowLabel from '@geordi/ui/RowLabel.svelte';
	import {
		goalsOf,
		groupKey,
		moveSidebarWorkspace,
		sidebarRows,
		type WorkRow
	} from '#lib/family.ts';
	import { hint } from '@geordi/ui/keys';
	import { unread } from '#lib/notifications.svelte.ts';
	import { snoozeDeadline, snoozeLabel, snoozeOptions } from '#lib/snooze.ts';
	import type { Navigation } from '#lib/server/views.ts';
	import { contextMenu, type MenuItem, type MenuTone } from '#lib/ui/menu.svelte.ts';
	import { foreground } from '#lib/foreground.svelte.ts';
	import { lockWorkspace, renameWorkspace, stopAgent } from '../../routes/workspaces.remote';

	let {
		nav,
		path,
		folded,
		order = $bindable(),
		focus,
		showSnoozed = $bindable(false),
		repositoryPickerOpen = $bindable(false),
		lost = false
	}: {
		nav: Navigation | undefined;
		path: string;
		folded: { current: string[] };
		order: string[];
		focus: { current: string | null };
		showSnoozed?: boolean;
		repositoryPickerOpen?: boolean;
		lost?: boolean;
	} = $props();

	type Item = Navigation['workspaces'][number];

	const withWorkspaces = $derived(nav?.repos.filter((repo) => repo.workspaceCount > 0) ?? []);
	const repoNames = $derived(new Map(nav?.repos.map((repo) => [repo.id, repo.name])));
	const viewed = $derived(path.match(/^\/workspaces\/([^/]+)$/)?.[1] ?? null);
	// each repository's goals, with the work under each (FDR-024)
	const groups = $derived(
		nav
			? sidebarRows(nav.workspaces, nav.repos, {
					showSnoozed,
					focus: focus.current,
					order,
					viewed
				}).map(({ repoId, rows }) => ({ repoId, goals: goalsOf(rows) }))
			: []
	);
	const motion = () => ({ duration: prefersReducedMotion.current ? 0 : 200, easing: cubicOut });
	const toggleFolded = (key: string) =>
		(folded.current = folded.current.includes(key)
			? folded.current.filter((other) => other !== key)
			: [...folded.current, key]);

	let dragging = $state<string>();
	let dropTarget = $state<{ id: string; after: boolean }>();

	function moveWorkspace(from: string, to: string, after: boolean) {
		const next = moveSidebarWorkspace(nav?.workspaces ?? [], order, from, to, after);
		if (next !== order) order = next;
	}

	function startDrag(event: DragEvent & { currentTarget: HTMLLIElement }, workspace: Item) {
		if (
			event.target !== event.currentTarget ||
			!event.currentTarget.draggable ||
			!event.dataTransfer
		)
			return;
		dragging = workspace.id;
		event.dataTransfer.effectAllowed = 'move';
		event.dataTransfer.setData('application/x-geordi-workspace', workspace.id);
	}

	function endDrag() {
		dragging = undefined;
		dropTarget = undefined;
	}

	/** Where a goal dragged over another of its repository's would go: before it, or after. */
	function dragPosition(
		event: DragEvent & { currentTarget: HTMLLIElement },
		goals: Item[],
		target: Item
	) {
		if (!dragging || dragging === target.id || beingArchived.has(target.id)) return;
		if (!goals.some(({ id }) => id === dragging) || beingArchived.has(dragging)) return;
		event.preventDefault();
		const { top, height } = event.currentTarget.getBoundingClientRect();
		return { id: target.id, after: event.clientY > top + height / 2 };
	}

	/** A workspace counts as working, for archiving, while anything its agent started is. */
	const working = (workspace: Item): boolean =>
		workspace.working ||
		(nav?.workspaces ?? []).some((other) => other.parentId === workspace.id && working(other));
	/**
	 * The workspace, of this one and what its agents started, whose agent waits for the
	 * person's answer: a folded row stands for all of them, and must not hide a question.
	 */
	const asker = (workspace: Item): Item | undefined =>
		workspace.outcome === 'asking'
			? workspace
			: (nav?.workspaces ?? [])
					.filter((other) => other.parentId === workspace.id)
					.map(asker)
					.find((found) => found);

	/**
	 * How a goal stands, by the work under it (FDR-024): what goes wrong or is to be done in
	 * its own workspace first, else how many of its pull requests have merged.
	 */
	function goalStanding(goal: Item, work: WorkRow<Item>[]): WorkspaceStanding | null {
		const own = goal.standing;
		if (own && (own.tone === 'danger' || own.tone === 'accent') && !own.merged) return own;
		const kept = work.flatMap(({ pull }) => (pull && pull.state !== 'closed' ? [pull] : []));
		if (!kept.length) return own;
		const done = kept.filter((pull) => pull.state === 'merged').length;
		if (done === kept.length)
			return { label: 'Merged', tone: 'merged', icon: 'icon-[lucide--git-merge]' };
		return {
			label: `${done} of ${kept.length} merged`,
			tone: 'neutral',
			icon: 'icon-[lucide--git-merge]',
			merged: { done, of: kept.length }
		};
	}

	/** Where a stack's lane is across a row's 24px sign: side by side, centred, 8px apart at most. */
	function laneX(lane: number, lanes: number) {
		const step = lanes > 1 ? Math.min(8, 18 / (lanes - 1)) : 0;
		return 12 - (step * (lanes - 1)) / 2 + step * lane;
	}

	/** The rows under a goal that show: none while it is folded. */
	const shownWork = (goal: Item, work: WorkRow<Item>[]) =>
		folded.current.includes(goal.id) ? [] : work;

	/** The colour of what to do next, from how the workspace stands: as in its ribbon. */
	const actionTone = (standing: WorkspaceStanding | null): MenuTone =>
		standing?.tone === 'ok' || standing?.tone === 'merged' ? standing.tone : 'accent';

	let nameInput = $state<HTMLInputElement>();
	let renaming = $state<{ id: string; title: string; problem: string; saving: boolean } | null>(
		null
	);

	async function saveName(event: SubmitEvent) {
		event.preventDefault();
		const draft = renaming;
		if (!draft || draft.saving || !draft.title.trim()) return;
		draft.saving = true;
		try {
			await renameWorkspace({ workspaceId: draft.id, title: draft.title });
			if (renaming === draft) renaming = null;
		} catch (cause) {
			draft.problem = cause instanceof Error ? cause.message : 'Could not rename this workspace.';
		} finally {
			draft.saving = false;
		}
	}

	/** What can be done with a workspace from the sidebar, without opening it. */
	function workspaceMenu(workspace: Item, siblings: Item[]): MenuItem[] {
		const href = resolve('/workspaces/[id]', { id: workspace.id });
		const running = workspace.status === 'running';
		// archiving takes the workspaces its agent started along: none of them may be working
		const busy = working(workspace);
		// the menu has these already, below
		const next = workspace.actions.filter(({ id }) => id !== 'continue' && id !== 'archive');
		const index = siblings.findIndex(({ id }) => id === workspace.id);
		const previous = siblings[index - 1];
		const following = siblings[index + 1];
		return [
			...(workspace.snoozedUntil == null
				? []
				: [{ note: snoozeLabel(workspace.snoozedUntil) }, 'separator' as const]),
			...next.map((action) => ({
				label: action.label,
				icon: action.icon,
				tone: actionTone(workspace.standing),
				disabled: pullActionPending(workspace.id, action),
				onselect: () => actFromAfar(workspace, action)
			})),
			...(next.length > 0 ? ['separator' as const] : []),
			{
				label: 'Open in new tab',
				icon: 'icon-[lucide--external-link]',
				onselect: () => window.open(href, '_blank', 'noopener')
			},
			{
				label: 'Rename workspace',
				icon: 'icon-[lucide--pencil]',
				onselect: () => {
					renaming = { id: workspace.id, title: workspace.title, problem: '', saving: false };
				}
			},
			{
				label: 'Copy ID',
				icon: 'icon-[lucide--hash]',
				onselect: () => navigator.clipboard.writeText(workspace.id)
			},
			{
				label: 'Copy branch name',
				icon: 'icon-[lucide--git-branch]',
				disabled: !workspace.branch,
				onselect: () => navigator.clipboard.writeText(workspace.branch ?? '')
			},
			...(siblings.length < 2
				? []
				: [
						{
							label: 'Move workspace',
							icon: 'icon-[lucide--arrow-up-down]',
							children: [
								{
									label: 'Move up',
									disabled: !previous,
									onselect: () => previous && moveWorkspace(workspace.id, previous.id, false)
								},
								{
									label: 'Move down',
									disabled: !following,
									onselect: () => following && moveWorkspace(workspace.id, following.id, true)
								}
							]
						}
					]),
			'separator',
			{
				label: 'Continue on a new branch',
				icon: 'icon-[lucide--git-branch-plus]',
				disabled: busy,
				onselect: () => continueFromAfar(workspace)
			},
			{
				label: 'Stop agent',
				icon: 'icon-[lucide--square]',
				disabled: !running,
				onselect: () => stopAgent(workspace.id)
			},
			{
				label: 'Snooze',
				icon: 'icon-[lucide--moon]',
				children: snoozeOptions.map(({ id, label }) => ({
					label,
					onselect: () => snoozeAndNavigate(workspace, snoozeDeadline(id), !showSnoozed)
				}))
			},
			...(workspace.snoozedUntil == null
				? []
				: [
						{
							label: 'Unsnooze',
							icon: 'icon-[lucide--sun]',
							onselect: () => snoozeAndNavigate(workspace, null, !showSnoozed)
						}
					]),
			{
				label: workspace.locked ? 'Unlock' : 'Lock',
				icon: workspace.locked ? 'icon-[lucide--lock-open]' : 'icon-[lucide--lock]',
				onselect: () => lockWorkspace({ workspaceId: workspace.id, locked: !workspace.locked })
			},
			// a locked workspace can't be archived (FDR-015)
			...(workspace.locked
				? []
				: [
						{
							label: 'Archive',
							icon: 'icon-[lucide--archive]',
							tone: 'merged' as const,
							disabled: beingArchived.has(workspace.id),
							onselect: () => archiveAndNavigate(workspace)
						}
					])
		];
	}

	function rowKeys(event: KeyboardEvent & { currentTarget: HTMLLIElement }) {
		if (event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return;
		const sibling =
			event.key === 'ArrowUp'
				? event.currentTarget.previousElementSibling
				: event.key === 'ArrowDown'
					? event.currentTarget.nextElementSibling
					: null;
		const link = sibling?.querySelector<HTMLAnchorElement>('a[href]');
		if (!link) return;
		event.preventDefault();
		link.focus();
	}

	const settingsHint = hint('settings');
	const inSettings = $derived(path.startsWith('/settings'));
</script>

<Dialog
	label="Rename workspace"
	onopen={() => {
		nameInput?.focus();
		nameInput?.select();
	}}
	class="max-w-md"
	bind:open={
		() => !!renaming,
		(open) => {
			if (!open) renaming = null;
		}
	}
>
	{#if renaming}
		<form onsubmit={saveName} class="space-y-4 p-6">
			<h2 class="heading">Rename workspace</h2>
			<label class="block">
				<span class="label">Workspace name</span>
				<input
					class="mt-1 w-full input"
					maxlength="80"
					required
					value={renaming.title}
					oninput={(event) => {
						if (renaming) renaming.title = event.currentTarget.value;
					}}
					bind:this={nameInput}
				/>
			</label>
			{#if renaming.problem}<p role="alert" class="text-sm text-danger">{renaming.problem}</p>{/if}
			<div class="flex justify-end gap-2">
				<Button variant="soft" onclick={() => (renaming = null)}>Cancel</Button>
				<Button
					type="submit"
					variant="primary"
					busy={renaming.saving}
					disabled={!renaming.title.trim()}
				>
					Rename
				</Button>
			</div>
		</form>
	{/if}
</Dialog>

<div class="flex min-h-0 min-w-0 flex-1 flex-col sheet-quiet select-none">
	<nav class="flex min-h-0 flex-1 flex-col p-2" aria-label="Main">
		<div
			role="group"
			aria-label="Workspace filters"
			class="mb-2 flex shrink-0 items-center justify-between gap-1"
		>
			<RepoPicker
				all="All repositories"
				buttonIcon={false}
				title={`Search repositories (${hint('repositoryFilter')})`}
				bind:open={repositoryPickerOpen}
				repos={withWorkspaces}
				bind:value={() => focus.current ?? '', (value) => (focus.current = value || null)}
			/>
			<div class="tools">
				<Button
					variant="ghost"
					icon="icon-[lucide--moon]"
					label="Show snoozed workspaces"
					title={`Show snoozed workspaces (${hint('showSnoozed')})`}
					aria-pressed={showSnoozed}
					onclick={() => (showSnoozed = !showSnoozed)}
				/>
			</div>
		</div>

		<div class="scroller -mx-2 scroll-fade px-2" {@attach watchScrollEdges}>
			<div aria-hidden="true"></div>
			{#if nav}
				{#each groups as { repoId, goals } (repoId)}
					{@const key = groupKey(repoId)}
					{@const isFolded = folded.current.includes(key)}
					{@const name = repoNames.get(repoId) ?? repoId}
					{@const home = resolve('/repos/[id]', { id: repoId })}
					<div role="group" aria-label={name} class="relative pb-row-group">
						<div class="group relative flex h-7 items-center pr-1.5">
							<RowLabel
								title={name}
								href={repoNames.has(repoId) ? home : undefined}
								current={path === home}
								fold={{
									folded: isFolded,
									count: goals.length,
									unread:
										isFolded &&
										goals.some(
											({ goal, work }) =>
												unread.has(goal.id) ||
												work.some(({ workspace }) => !!workspace && unread.has(workspace.id))
										),
									toggle: () => toggleFolded(key)
								}}
								class="h-6 rounded-control text-sm font-semibold text-muted hover:text-ink aria-[current=page]:text-ink"
							>
								{#snippet icon()}
									<RepoIcon id={repoId} {name} />
								{/snippet}
							</RowLabel>
							{#if repoNames.has(repoId)}
								<Button
									variant="ghost"
									size="sm"
									href={`${resolve('/')}?repo=${repoId}`}
									icon="icon-[lucide--plus]"
									class="invisible reveal:visible"
									label={`New workspace in ${name}`}
								/>
							{/if}
						</div>
						{#if !isFolded}
							{@const siblings = goals
								.map(({ goal }) => goal)
								.filter((goal) => !beingArchived.has(goal.id))}
							<ul class="space-y-px">
								{#each goals as { goal, work } (goal.id)}
									<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
									<li
										class={['relative', dragging === goal.id && 'opacity-60']}
										style:margin-inline-start="calc(var(--spacing) * 4)"
										transition:slide={motion()}
										onkeydown={rowKeys}
										draggable={siblings.length > 1 && !beingArchived.has(goal.id)}
										ondragstart={(event) => startDrag(event, goal)}
										ondragend={endDrag}
										ondragover={(event) => {
											dropTarget = dragPosition(event, siblings, goal);
											if (dropTarget && event.dataTransfer) event.dataTransfer.dropEffect = 'move';
										}}
										ondragleave={({ currentTarget, relatedTarget }) => {
											if (
												dropTarget &&
												!(relatedTarget instanceof Node && currentTarget.contains(relatedTarget))
											)
												dropTarget = undefined;
										}}
										ondrop={(event) => {
											const target = dragPosition(event, siblings, goal);
											if (target && dragging) moveWorkspace(dragging, target.id, target.after);
											endDrag();
										}}
										{@attach contextMenu(() =>
											beingArchived.has(goal.id) ? [] : workspaceMenu(goal, siblings)
										)}
									>
										{@render goalRow(goal, work)}
										{#if dropTarget?.id === goal.id && !(dropTarget.after && shownWork(goal, work).length)}
											<span
												aria-hidden="true"
												class={[
													'pointer-events-none absolute start-0 end-0 z-10 h-0.5 rounded-full bg-accent',
													dropTarget?.after ? '-bottom-px' : '-top-px'
												]}
											></span>
										{/if}
									</li>
									{#each shownWork(goal, work) as row, index (row.key)}
										{@const last = index === work.length - 1}
										<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
										<li
											class="relative"
											style:margin-inline-start="calc(var(--spacing) * 8)"
											transition:slide={motion()}
											onkeydown={rowKeys}
											ondragover={(event) => {
												// a drop on a goal's work lands after the goal, and all of it
												const target = dragPosition(event, siblings, goal);
												dropTarget = target && { ...target, after: true };
												if (dropTarget && event.dataTransfer)
													event.dataTransfer.dropEffect = 'move';
											}}
											ondrop={(event) => {
												const target = dragPosition(event, siblings, goal);
												if (target && dragging) moveWorkspace(dragging, goal.id, true);
												endDrag();
											}}
											{@attach contextMenu(() =>
												!row.workspace || beingArchived.has(row.workspace.id)
													? []
													: workspaceMenu(row.workspace, [])
											)}
										>
											{@render workRow(row)}
											{#if last && dropTarget?.id === goal.id && dropTarget.after}
												<span
													aria-hidden="true"
													class="pointer-events-none absolute start-0 end-0 -bottom-px z-10 h-0.5 rounded-full bg-accent"
												></span>
											{/if}
										</li>
									{/each}
								{/each}
							</ul>
						{/if}
						<span aria-hidden="true" class="group-separator bottom-2"></span>
					</div>
				{/each}
				{#if groups.length === 0 && nav.workspaces.length > 0}
					<p class="px-2 py-1 text-sm text-muted">No workspaces match these filters.</p>
				{/if}
			{/if}
			<div aria-hidden="true"></div>
		</div>
	</nav>

	<nav class="p-2" aria-label="Workspace navigation">
		<ConnectionIndicator {lost} class="px-2.5 py-1" />
		{@render link(resolve('/'), 'icon-[lucide--plus]', 'New workspace', path === '/')}
		{@render link(resolve('/archive'), 'icon-[lucide--archive]', 'Archive', path === '/archive')}
		<a
			href={settingsPath()}
			class={['item gap-2.5 px-2.5 py-1.5 text-base', inSettings && 'item-active font-medium']}
			aria-current={inSettings ? 'page' : undefined}
		>
			<span class="icon-[lucide--settings] size-4 shrink-0"></span>
			Settings
			<kbd class="ml-auto font-sans text-xs text-muted">{settingsHint}</kbd>
		</a>
	</nav>
</div>

{#snippet goalRow(goal: Item, work: WorkRow<Item>[])}
	{@const isFolded = work.length > 0 && folded.current.includes(goal.id)}
	{@const busy = working(goal)}
	{@const asking = isFolded ? asker(goal) : goal.outcome === 'asking' && goal}
	{#snippet icon()}
		<RepoIcon id={goal.repoId!} name={repoNames.get(goal.repoId!) ?? ''} small />
	{/snippet}
	{@render row(goal, {
		title: goal.title,
		icon,
		fold: work.length
			? { count: work.length, folded: isFolded, toggle: () => toggleFolded(goal.id) }
			: undefined,
		asking: asking ? resolve('/workspaces/[id]', { id: asking.id }) : false,
		working: goal.working || (isFolded && busy),
		standing: work.length ? goalStanding(goal, work) : goal.standing,
		// what is to be done with its own pull request is offered on that one's row, if it has one
		actions: work.some((row) => row.workspace === goal && row.pull) ? [] : goal.actions,
		busy
	})}
{/snippet}

{#snippet workRow({ workspace, pull, repoId, rail }: WorkRow<Item>)}
	<!-- what the row is: a pull request or a draft; how it stands is said at its end -->
	{#snippet railIcon()}
		<!-- a stack's rail, drawn like a Git graph: a dot for each pull request (filled once it
		     has merged, faint if it was closed), a line to the one it builds on, and lanes side by
		     side where a stack forks (FDR-024). The rows' signs are 24px boxes about 5px down
		     rows 34.6px apart: the lines reach past the row's edges, so that they meet. -->
		{@const x = (lane: number) => laneX(lane, rail!.lanes)}
		<svg aria-hidden="true" class="size-6 overflow-visible text-muted">
			<g stroke="currentColor" fill="none">
				{#each rail!.through as lane (lane)}
					<line x1={x(lane)} x2={x(lane)} y1="-6" y2="31" />
				{/each}
				{#if rail!.up}<line x1={x(rail!.lane)} x2={x(rail!.lane)} y1="-6" y2="8.5" />{/if}
				{#if rail!.down}<line x1={x(rail!.lane)} x2={x(rail!.lane)} y1="15.5" y2="31" />{/if}
				{#each rail!.branches as lane (lane)}
					<path d="M {x(rail!.lane)} 15.5 C {x(rail!.lane)} 24, {x(lane)} 20, {x(lane)} 31" />
				{/each}
			</g>
			<circle
				cx={x(rail!.lane)}
				cy="12"
				r="3.5"
				stroke-width="1.5"
				stroke="currentColor"
				fill={pull?.state === 'merged' ? 'currentColor' : 'none'}
				class={pull?.state === 'closed' ? 'text-faint' : undefined}
			/>
		</svg>
	{/snippet}
	{@const icon = pull
		? rail
			? railIcon
			: 'icon-[lucide--git-pull-request]'
		: 'icon-[lucide--git-branch]'}
	{#snippet number()}
		<Badge>#{pull?.number}</Badge>
	{/snippet}
	{#if workspace}
		<!-- worked on: the pull request of the branch a workspace is on, or its draft -->
		{@render row(workspace, {
			title: pull?.title ?? workspace.title,
			icon,
			beforeTitle: pull ? number : undefined,
			asking: workspace.outcome === 'asking',
			working: workspace.working,
			standing: pull ? pull.standing : workspace.standing,
			actions: workspace.actions,
			busy: working(workspace)
		})}
	{:else if pull}
		<!-- no workspace works on it now: its page in the repository -->
		<WorkspaceRow
			title={pull.title}
			href={resolve('/repos/[id]/[kind=thread]/[number]', {
				id: repoId,
				kind: 'pulls',
				number: pull.number
			})}
			{icon}
			beforeTitle={number}
			current={path === `/repos/${repoId}/pulls/${pull.number}`}
			standing={pull.standing}
		/>
	{/if}
{/snippet}

{#snippet row(
	workspace: Item,
	shown: {
		title: string;
		icon: string | Snippet;
		beforeTitle?: Snippet;
		fold?: { count: number; folded: boolean; toggle(): void };
		asking: boolean | string;
		working: boolean;
		standing: WorkspaceStanding | null;
		actions: Item['actions'];
		busy: boolean;
	}
)}
	{@const current = path === `/workspaces/${workspace.id}`}
	{@const leaving = beingArchived.has(workspace.id)}
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div
		class="contents"
		onclickcapture={(event) => {
			// Shift-click snoozes the workspace. Its other controls keep their normal action.
			if (!event.shiftKey || leaving) return;
			if (event.target instanceof Element && event.target.closest('button, [data-row-actions] a'))
				return;
			event.preventDefault();
			event.stopPropagation();
			void snoozeAndNavigate(workspace, 'indefinitely', !showSnoozed);
		}}
		ondblclick={(event) => {
			// not on what the row has to click besides its link
			if (event.target instanceof Element && event.target.closest('button, [data-row-actions] a'))
				return;
			foreground.ask(workspace.id);
		}}
	>
		<WorkspaceRow
			title={shown.title}
			href={resolve('/workspaces/[id]', { id: workspace.id })}
			icon={shown.icon}
			beforeTitle={shown.beforeTitle}
			{current}
			{leaving}
			unread={unread.has(workspace.id)}
			asking={shown.asking}
			waiting={workspace.waiting}
			working={shown.working}
			locked={workspace.locked}
			snoozed={workspace.snoozedUntil != null}
			progress={pendingPullAction.get(workspace.id) ??
				(workspace.actions.some((action) => pullActionPending(workspace.id, action))
					? 'merge-pull'
					: workspace.activeAction)}
			standing={shown.standing}
			actions={shown.actions}
			fold={shown.fold}
			onaction={shown.busy || leaving ? undefined : (action) => actFromAfar(workspace, action)}
		/>
	</div>
{/snippet}

{#snippet link(href: string, icon: string, label: string, current: boolean)}
	<!-- eslint-disable svelte/no-navigation-without-resolve -- callers pass resolve()d hrefs -->
	<a
		{href}
		class={['item gap-2.5 px-2.5 py-1.5 text-base', current && 'item-active font-medium']}
		aria-current={current ? 'page' : undefined}
	>
		<span class={['size-4 shrink-0', icon]}></span>
		<span class="truncate">{label}</span>
	</a>
	<!-- eslint-enable svelte/no-navigation-without-resolve -->
{/snippet}
