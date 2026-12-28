<script lang="ts">
	import type { Snippet } from 'svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import type { Attachment } from 'svelte/attachments';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { cubicOut } from 'svelte/easing';
	import { prefersReducedMotion } from 'svelte/motion';
	import { slide } from 'svelte/transition';
	import { watchScrollEdges } from '#lib/ui/scroll-edges.ts';
	import { MERGED, type WorkspaceStanding } from '@geordi/ui/actions';
	import Dialog from '#lib/ui/Dialog.svelte';
	import RepoPicker from '#lib/components/workspace/RepoPicker.svelte';
	import StatusIcon from '@geordi/ui/StatusIcon.svelte';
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
	import { rowFolds } from '@geordi/ui/persisted';
	import Outline from '@geordi/ui/Outline.svelte';
	import OutlineNode from '@geordi/ui/OutlineNode.svelte';
	import {
		goalsOf,
		lineOf,
		groupKey,
		moveSidebarRepo,
		moveSidebarWorkspace,
		sidebarRows,
		stackRails,
		type Listed,
		type RailSegment,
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
		repoOrder = $bindable(),
		order = $bindable(),
		focus,
		showSnoozed = $bindable(false),
		repositoryPickerOpen = $bindable(false),
		lost = false
	}: {
		nav: Navigation | undefined;
		path: string;
		folded: { current: string[] };
		repoOrder: string[];
		order: string[];
		focus: { current: string | null };
		showSnoozed?: boolean;
		repositoryPickerOpen?: boolean;
		lost?: boolean;
	} = $props();

	type Item = Navigation['workspaces'][number];

	const repoNames = $derived(new Map(nav?.repos.map((repo) => [repo.id, repo.name])));
	const viewed = $derived(path.match(/^\/workspaces\/([^/]+)$/)?.[1] ?? null);
	// The temporary list starts unfolded. Its folds never change the normal sidebar.
	let attentionFolds = $state<{ current: string[] }>();
	const folds = $derived(rowFolds(attentionFolds ?? folded));
	const motion = () => ({ duration: prefersReducedMotion.current ? 0 : 200, easing: cubicOut });

	export function toggleSnoozed() {
		showSnoozed = attentionFolds ? true : !showSnoozed;
		attentionFolds = undefined;
	}

	// Keep previous/next workspace in the same list the person can see.
	export function attentionOrder() {
		if (!attentionFolds) return;
		return groups.flatMap(({ repoId, goals }) =>
			folds.isOpen(groupKey(repoId)) ? goals.map(({ goal }) => goal) : []
		);
	}

	let hovered = $state<string>();
	let focused = $state<string>();
	let dragging = $state<string>();
	let dropTarget = $state<{ id: string; after: boolean }>();

	let draggingRepo = $state<string>();
	let repoTarget = $state<{ id: string; after: boolean }>();

	function moveRepo(from: string, to: string, after: boolean) {
		if (nav) repoOrder = moveSidebarRepo(nav.repos, repoOrder, from, to, after);
	}

	function endRepoDrag() {
		draggingRepo = undefined;
		repoTarget = undefined;
	}

	/** Dropping on any workspace places the repository below the whole group. */
	function repoPosition(event: DragEvent, header: Element, id: string) {
		if (!draggingRepo || draggingRepo === id) return;
		event.preventDefault();
		const { top, height } = header.getBoundingClientRect();
		return { id, after: event.clientY > top + height / 2 };
	}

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

	/** Whether an agent is at work in this workspace, or in any its agent started. */
	const working = (workspace: Item): boolean =>
		workspace.working ||
		(nav?.workspaces ?? []).some((other) => other.parentId === workspace.id && working(other));

	const progressOf = (workspace: Item) =>
		pendingPullAction.get(workspace.id) ??
		(workspace.actions.some((action) => pullActionPending(workspace.id, action))
			? 'merge-pull'
			: workspace.activeAction);

	function attentionKind(workspace: Item, standing: WorkspaceStanding | null, busy: boolean) {
		if (workspace.outcome === 'asking') return 'answer';
		if (workspace.working || workspace.waiting || progressOf(workspace)) return;
		if (workspace.outcome === 'failed' || workspace.outcome === 'interrupted') return 'inspect';
		if (standing?.tone === 'danger') return 'problem';
		if (busy) return;
		if (workspace.reviewTree) return 'review';
		if (standing?.tone === 'ok') return 'ready';
	}

	// The count includes folded work. Walk up from busy sessions once instead of
	// scanning the entire sidebar for descendants of every candidate.
	const unfinishedIds = $derived.by(() => {
		const all = nav?.workspaces ?? [];
		const byId = new Map(all.map((item) => [item.id, item]));
		return new Set(
			all.flatMap((item) =>
				item.working || item.unfinished ? lineOf(byId, item.id).map((parent) => parent.id) : []
			)
		);
	});
	const unfinished = (item: Item) => unfinishedIds.has(item.id);

	function needsAttention(item: Item) {
		if (item.snoozedUntil != null || beingArchived.has(item.id)) return;
		return attentionKind(item, item.standing, unfinished(item));
	}

	function repoAttention(rows: Listed<Item>[]) {
		let questions = 0,
			problems = 0,
			ready = 0;
		const matches = new SvelteSet<string>();
		for (const { item } of rows) {
			const kind = needsAttention(item);
			if (!kind) continue;
			matches.add(item.id);
			if (kind === 'answer') questions++;
			else if (kind === 'inspect' || kind === 'problem') problems++;
			else ready++;
		}
		return { questions, problems, ready, matches };
	}

	// Count each workspace once, before a goal's own PR is repeated under it.
	const repositories = $derived(
		nav
			? sidebarRows(nav.workspaces, nav.repos, {
					showSnoozed,
					focus: focus.current,
					repoOrder,
					order,
					viewed
				}).map(({ repoId, rows }) => ({
					repoId,
					goals: goalsOf(rows),
					counts: repoAttention(rows)
				}))
			: []
	);
	const attentionCount = $derived(
		repositories.reduce((n, repo) => n + repo.counts.matches.size, 0)
	);
	// Use the same order for filtering and jumping, including folded matches.
	const ordered = $derived(
		repositories.map(({ repoId, goals, counts }) => ({
			repoId,
			counts,
			items: goals.flatMap(({ goal, work }) => [
				goal,
				...work.flatMap(({ workspace }) => (workspace !== goal ? [workspace] : []))
			])
		}))
	);
	const groups = $derived(
		!attentionFolds
			? repositories
			: ordered
					.filter(({ counts }) => counts.matches.size)
					.map(({ repoId, items, counts }) => ({
						repoId,
						counts,
						goals: items
							.filter((item) => counts.matches.has(item.id))
							.map((goal) => ({ goal, work: [] as WorkRow<Item>[] }))
					}))
	);

	function pullQuery(pull?: { number: string; repoId?: string } | null) {
		return pull
			? '?work=' +
					encodeURIComponent(pull.number) +
					(pull.repoId ? '&repo=' + encodeURIComponent(pull.repoId) : '')
			: '?work=all';
	}

	// Navigation only: the shortcut must never trigger a merge or send an agent a message.
	export function nextAttention() {
		const all = ordered.flatMap(({ items }) => items);
		const at = all.findIndex((item) => item.id === viewed);
		const next = [...all.slice(at + 1), ...all.slice(0, at + 1)].find(needsAttention);
		if (!next) return;
		const target = sidebarAttention(next, next.standing, unfinished(next));
		const query = next.outcome === 'asking' ? '?question' : (target?.query ?? '');
		const params = new URLSearchParams(query);
		void goto(resolve(`/workspaces/[id]?${params}`, { id: next.id }));
	}

	function sidebarAttention(workspace: Item, standing: WorkspaceStanding | null, busy: boolean) {
		const kind = attentionKind(workspace, standing, busy);
		if (kind === 'inspect')
			return {
				label: 'Inspect',
				title: workspace.outcome === 'failed' ? 'Turn failed' : 'Interrupted',
				icon: 'icon-[lucide--triangle-alert]',
				tone: 'tone-danger',
				query:
					workspace.failedSession && workspace.failedSession !== workspace.id
						? '?agent=' + encodeURIComponent(workspace.failedSession)
						: '?tab=chat'
			};
		const work = pullQuery(workspace.attentionPull ?? workspace.pull);
		if (kind === 'problem' && standing?.problem)
			return {
				label: standing.problem,
				title: standing.label,
				icon: standing.icon,
				tone: 'tone-danger',
				query: standing.checksFailed ? work : work + '&section=pull'
			};
		if (kind === 'review' && workspace.reviewTree)
			return {
				label: 'Review',
				title: 'Review changes',
				icon: 'icon-[lucide--file-diff]',
				tone: 'bg-current/12 text-ink',
				query: '?changes=' + encodeURIComponent(workspace.reviewTree) + '&resume'
			};
		// A team may have several PRs. Open the work instead of merging from here.
		if (kind === 'ready' && standing && (workspace.teamOpenPulls || workspace.pull))
			return {
				label: 'Ready',
				title: standing.label,
				icon: 'icon-[lucide--check]',
				tone: 'tone-ok',
				query: work + '&section=pull'
			};
	}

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
	 * How a goal stands (FDR-024): with a pull request of its own, as that stands, like any
	 * row; else what goes wrong or is to be done in its workspace first, else how many of
	 * the pull requests under it have merged.
	 */
	function goalStanding(goal: Item, work: WorkRow<Item>[]): WorkspaceStanding | null {
		const own = goal.standing;
		if (goal.teamOpenPulls !== undefined || goal.pull) return own;
		if (own && (own.tone === 'danger' || own.tone === 'accent') && !own.merged) return own;
		const kept = work.flatMap(({ pull }) => (pull && pull.state !== 'closed' ? [pull] : []));
		if (!kept.length) return own;
		const done = kept.filter((pull) => pull.state === 'merged').length;
		if (done === kept.length) return MERGED;
		return {
			label: `${done} of ${kept.length} merged`,
			tone: 'neutral',
			icon: 'icon-[lucide--git-merge]',
			merged: { done, of: kept.length }
		};
	}

	/** A removed row may never receive mouseleave or focusout. */
	function trackRow(id: string): Attachment<HTMLElement> {
		return (node) => {
			const controller = new AbortController();
			const { signal } = controller;
			const leave = () => {
				if (hovered === id) hovered = undefined;
			};
			const blur = () => {
				if (focused === id) focused = undefined;
			};
			node.addEventListener('mouseenter', () => (hovered = id), { signal });
			node.addEventListener('mouseleave', leave, { signal });
			node.addEventListener(
				'focusin',
				(event) => {
					if (event.target instanceof Element && event.target.matches(':focus-visible')) {
						hovered = undefined;
						focused = id;
					}
				},
				{ signal }
			);
			node.addEventListener('focusout', blur, { signal });
			return () => {
				controller.abort();
				leave();
				blur();
			};
		};
	}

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
		// what its agent started counts too: none of them may be working
		const busy = unfinished(workspace);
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
			...(workspace.teamOpenPulls !== undefined
				? []
				: [
						{
							label: 'Continue on a new branch',
							icon: 'icon-[lucide--git-branch-plus]',
							disabled: busy,
							onselect: () => continueFromAfar(workspace)
						}
					]),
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
					onselect: () =>
						snoozeAndNavigate(workspace, snoozeDeadline(id), !showSnoozed || !!attentionFolds)
				}))
			},
			...(workspace.snoozedUntil == null
				? []
				: [
						{
							label: 'Unsnooze',
							icon: 'icon-[lucide--sun]',
							onselect: () => snoozeAndNavigate(workspace, null, !showSnoozed || !!attentionFolds)
						}
					]),
			{
				label: workspace.locked ? 'Unlock' : 'Lock',
				icon: workspace.locked ? 'icon-[lucide--lock-open]' : 'icon-[lucide--lock]',
				onselect: () => lockWorkspace({ workspaceId: workspace.id, locked: !workspace.locked })
			},
			// a locked workspace can't be archived (FDR-015)
			...(workspace.locked || workspace.teamOpenPulls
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
				repos={nav?.repos ?? []}
				bind:value={() => focus.current ?? '', (value) => (focus.current = value || null)}
			/>
			<div class="tools">
				<Button
					variant="ghost"
					size="xs"
					icon="icon-[lucide--list-filter]"
					aria-label="Needs attention · {attentionCount} {attentionCount === 1
						? 'workspace'
						: 'workspaces'}"
					title={`${attentionFolds ? 'Show all workspaces' : 'Needs attention'} · Next (${hint('nextAttention')})`}
					aria-pressed={!!attentionFolds}
					class="tabular-nums"
					onclick={() => (attentionFolds = attentionFolds ? undefined : { current: [] })}
				>
					{attentionCount}
				</Button>
				<Button
					variant="ghost"
					icon="icon-[lucide--moon]"
					label="Show snoozed workspaces"
					title={`Show snoozed workspaces (${hint('showSnoozed')})`}
					aria-pressed={!attentionFolds && showSnoozed}
					onclick={toggleSnoozed}
				/>
			</div>
		</div>

		<Outline {folds} class="-mx-2 scroll-fade px-2" watch={watchScrollEdges}>
			<div aria-hidden="true"></div>
			{#if nav}
				{#each groups as { repoId, counts, goals } (repoId)}
					{@const key = groupKey(repoId)}
					{@const isFolded = !folds.isOpen(key)}
					{@const name = repoNames.get(repoId) ?? repoId}
					{@const home = resolve('/repos/[id]', { id: repoId })}
					<div
						role="group"
						aria-label={name}
						class={['relative pb-row-group', draggingRepo === repoId && 'opacity-60']}
						ondragover={(event) => {
							repoTarget = repoPosition(event, event.currentTarget.firstElementChild!, repoId);
							if (repoTarget && event.dataTransfer) event.dataTransfer.dropEffect = 'move';
						}}
						ondragleave={({ currentTarget, relatedTarget }) => {
							if (!(relatedTarget instanceof Node && currentTarget.contains(relatedTarget)))
								repoTarget = undefined;
						}}
						ondrop={(event) => {
							const target = repoPosition(event, event.currentTarget.firstElementChild!, repoId);
							if (target && draggingRepo) moveRepo(draggingRepo, repoId, target.after);
							endRepoDrag();
						}}
					>
						<OutlineNode
							rowKey={key}
							count={goals.length}
							row={{
								class: 'group relative flex h-7 items-center pr-1.5',
								draggable: !attentionFolds && groups.length > 1,
								ondragstart: (event) => {
									if (!event.dataTransfer || event.target !== event.currentTarget) return;
									draggingRepo = repoId;
									event.dataTransfer.effectAllowed = 'move';
									event.dataTransfer.setData('application/x-geordi-repo', repoId);
								},
								ondragend: endRepoDrag
							}}
							title={name}
							href={repoNames.has(repoId) ? home : undefined}
							current={path === home}
							unread={isFolded &&
								goals.some(
									({ goal, work }) =>
										unread.has(goal.id) ||
										work.some(({ workspace }) => !!workspace && unread.has(workspace.id))
								)}
							class="h-6 rounded-control text-sm font-semibold text-muted hover:text-ink aria-[current=page]:text-ink"
						>
							{#snippet icon()}
								<RepoIcon id={repoId} {name} />
							{/snippet}
							{#snippet actions()}
								{#if isFolded}
									{#if counts.questions}
										{@render tally(
											counts.questions,
											'accent',
											'icon-[lucide--message-circle-question]',
											'waiting for your answer'
										)}
									{/if}
									{#if counts.problems}
										{@render tally(
											counts.problems,
											'danger',
											'icon-[lucide--circle-x]',
											'with problems'
										)}
									{/if}
									{#if counts.ready}
										{@render tally(
											counts.ready,
											'ok',
											'icon-[lucide--check]',
											'ready for review or merge'
										)}
									{/if}
								{/if}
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
							{/snippet}
						</OutlineNode>
						{#if !isFolded}
							{@const siblings = attentionFolds
								? []
								: goals.map(({ goal }) => goal).filter((goal) => !beingArchived.has(goal.id))}
							<ul data-outline-children class="space-y-px">
								{#each goals as { goal, work } (goal.id)}
									{@const { rows, rails, trace, description } = stackRails(goal, work)}
									{@const collapsed = !folds.isOpen(goal.id)}
									{@const pathToBase = trace(hovered ?? focused)}
									{@const lanes = Math.max(...rails.map((line) => line.length))}
									<li
										class={['relative', dragging === goal.id && 'opacity-60']}
										style:margin-inline-start="calc(var(--spacing) * 4)"
										transition:slide={motion()}
										{@attach trackRow(goal.id)}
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
										{@render goalRow(goal, work, rows.length, collapsed, description(goal.id))}
										{#if !collapsed}
											{@render rail(rails[0], lanes, pathToBase[0], true)}
										{/if}
										{#if dropTarget?.id === goal.id && !(dropTarget.after && !collapsed && rows.length)}
											<span
												aria-hidden="true"
												class={[
													'pointer-events-none absolute start-0 end-0 z-10 h-0.5 rounded-full bg-accent',
													dropTarget?.after ? '-bottom-px' : '-top-px'
												]}
											></span>
										{/if}
									</li>
									<!-- Fold the group as one so child transitions cannot outlive the goal’s rail. -->
									{#if !collapsed}
										{#each rows as row, index (row.workspace.id)}
											{@const last = index === rows.length - 1}
											<li
												data-outline-children
												class="relative"
												style:margin-inline-start="calc(var(--spacing) * 8)"
												transition:slide={motion()}
												{@attach trackRow(row.workspace.id)}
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
													beingArchived.has(row.workspace.id)
														? []
														: workspaceMenu(row.workspace, [])
												)}
											>
												{@render workRow(row, description(row.workspace.id))}
												{@render rail(rails[index + 1], lanes, pathToBase[index + 1])}
												{#if last && dropTarget?.id === goal.id && dropTarget.after}
													<span
														aria-hidden="true"
														class="pointer-events-none absolute start-0 end-0 -bottom-px z-10 h-0.5 rounded-full bg-accent"
													></span>
												{/if}
											</li>
										{/each}
									{/if}
								{/each}
							</ul>
						{/if}
						{#if repoTarget?.id === repoId}
							<span
								aria-hidden="true"
								class={[
									'pointer-events-none absolute start-0 end-0 z-10 h-0.5 rounded-full bg-accent',
									repoTarget.after ? 'bottom-2' : 'top-0'
								]}
							></span>
						{:else}
							<span aria-hidden="true" class="group-separator bottom-2"></span>
						{/if}
					</div>
				{/each}
				{#if groups.length === 0 && attentionFolds}
					<p class="px-2 py-1 text-sm text-muted">Nothing needs your attention.</p>
					<Button variant="ghost" size="sm" onclick={() => (attentionFolds = undefined)}>
						Show all workspaces
					</Button>
				{:else if groups.length === 0 && nav.workspaces.length > 0}
					<p class="px-2 py-1 text-sm text-muted">No workspaces match these filters.</p>
				{/if}
			{/if}
			<div aria-hidden="true"></div>
		</Outline>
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

<!-- Fit even nested forks into the existing gutter. A goal sits one indent closer. -->
{#snippet rail(segments: RailSegment[], lanes: number, highlight?: RailSegment[], goal = false)}
	{#each [segments, highlight] as line, active (active)}
		{#each line ?? [] as segment, lane (lane)}
			{#if segment}
				{@const offset = lane * Math.min(1.5, 4 / Math.max(1, lanes - 1))}
				<span
					aria-hidden="true"
					data-stack-rail={active ? undefined : segment}
					data-stack-trace={active ? segment : undefined}
					style:width={`calc(var(--spacing) * ${(goal ? 1 : 3) + offset})`}
					style:inset-inline-start={`calc(var(--spacing) * ${(goal ? 1 : -3) - offset})`}
					class={[
						'pointer-events-none absolute border-s',
						active ? 'border-ink' : 'border-faint dark:border-line',
						segment === 'start' ? 'top-1/2 rounded-ss-control border-t' : 'top-0',
						segment === 'end' ? 'bottom-1/2 -mb-px border-b' : '-bottom-px',
						segment === 'end' && segments[lane] !== 'middle' && 'rounded-es-control'
					]}
				>
					{#if segment === 'fork'}
						<span
							class="absolute -start-px end-0 bottom-1/2 -mb-px h-2 rounded-es-control border-s border-b border-inherit"
						></span>
					{:else if segment === 'middle'}
						<span class="absolute inset-x-0 top-1/2 border-t border-inherit"></span>
					{/if}
				</span>
			{/if}
		{/each}
	{/each}
{/snippet}

{#snippet goalRow(
	goal: Item,
	work: WorkRow<Item>[],
	count: number,
	isFolded: boolean,
	description?: string
)}
	{@const asking = isFolded ? asker(goal) : goal.outcome === 'asking' && goal}
	{#snippet icon()}
		<RepoIcon id={goal.repoId!} name={repoNames.get(goal.repoId!) ?? ''} small />
	{/snippet}
	{@render row(goal, {
		title: goal.title,
		icon,
		pull: goal.pull ?? undefined,
		description,
		fold: count ? folds.fold(goal.id, count) : undefined,
		asking: asking ? resolve('/workspaces/[id]', { id: asking.id }) : false,
		working: goal.working || (isFolded && working(goal)),
		standing: work.length ? goalStanding(goal, work) : goal.standing,
		actions: goal.actions,
		busy: unfinished(goal)
	})}
{/snippet}

{#snippet workRow({ workspace, pull }: WorkRow<Item>, description?: string)}
	<!-- a workspace, with its pull request's number and how it stands at its end -->
	{#snippet icon()}
		<!-- the repository its worktree is in -->
		<RepoIcon id={workspace.repoId!} name={repoNames.get(workspace.repoId!) ?? ''} small />
	{/snippet}
	{@render row(workspace, {
		title: workspace.title,
		description,
		icon,
		pull,
		asking: workspace.outcome === 'asking',
		working: workspace.working,
		standing: workspace.standing,
		actions: workspace.actions,
		busy: unfinished(workspace)
	})}
{/snippet}

{#snippet row(
	workspace: Item,
	shown: {
		title: string;
		description?: string;
		icon: string | Snippet;
		pull?: WorkRow<Item>['pull'];
		fold?: { count: number; folded: boolean; toggle(): void };
		asking: boolean | string;
		working: boolean;
		standing: WorkspaceStanding | null;
		actions: Item['actions'];
		busy: boolean;
	}
)}
	{@const href = resolve('/workspaces/[id]', { id: workspace.id })}
	{@const workHref = href + pullQuery(shown.pull)}
	{#snippet pullNumber()}
		{#if workspace.teamOpenPulls && workspace.teamOpenPulls > 1}
			<Badge href={workHref} title="Show the team's work">
				{workspace.teamOpenPulls} PRs
			</Badge>
		{:else if shown.pull}
			<Badge href={workHref} title="Show the pull request">
				#{shown.pull.number}
			</Badge>
		{/if}
	{/snippet}
	{@const attention = sidebarAttention(workspace, shown.standing, shown.busy)}
	{#snippet attentionLink()}
		{#if attention}
			<!-- eslint-disable svelte/no-navigation-without-resolve -- built from the resolved workspace URL -->
			<a
				href={href + attention.query}
				title={attention.title}
				aria-label={attention.title + ' — ' + shown.title}
				class={['indicator-action hover:bg-current/20', attention.tone]}
			>
				<span class={[attention.icon, 'size-4 shrink-0']}></span>{attention.label}
			</a>
			<!-- eslint-enable svelte/no-navigation-without-resolve -->
		{/if}
	{/snippet}
	{@const current = path === `/workspaces/${workspace.id}`}
	{@const leaving = beingArchived.has(workspace.id)}
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div
		class="contents"
		onclickcapture={(event) => {
			// Shift-click snoozes the workspace. Its other controls keep their normal action.
			if (!event.shiftKey || leaving) return;
			if (
				event.target instanceof Element &&
				event.target.closest('button, [data-row-actions] a, [data-row-extra] a')
			)
				return;
			event.preventDefault();
			event.stopPropagation();
			void snoozeAndNavigate(workspace, 'indefinitely', !showSnoozed || !!attentionFolds);
		}}
		ondblclick={(event) => {
			// not on what the row has to click besides its link
			if (
				event.target instanceof Element &&
				event.target.closest('button, [data-row-actions] a, [data-row-extra] a')
			)
				return;
			foreground.ask(workspace.id);
		}}
	>
		<WorkspaceRow
			attention={attention ? attentionLink : undefined}
			title={shown.title}
			description={shown.description}
			{href}
			icon={shown.icon}
			beforeStanding={shown.pull || workspace.teamOpenPulls ? pullNumber : undefined}
			{current}
			{leaving}
			unread={unread.has(workspace.id)}
			asking={shown.asking}
			waiting={workspace.waiting}
			working={shown.working}
			locked={workspace.locked}
			snoozed={workspace.snoozedUntil != null}
			progress={progressOf(workspace)}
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

{#snippet tally(count: number, tone: WorkspaceStanding['tone'], icon: string, reason: string)}
	{@const label = count + (count === 1 ? ' workspace ' : ' workspaces ') + reason}
	<span class="flex shrink-0 items-center text-xs font-medium tabular-nums" title={label}>
		<StatusIcon {tone} {label}><span class={[icon, 'size-3.5']}></span></StatusIcon>
		<span class="-ml-0.5 text-muted" aria-hidden="true">{count}</span>
	</span>
{/snippet}
