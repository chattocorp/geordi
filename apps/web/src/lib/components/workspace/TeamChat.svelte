<script lang="ts">
	import ConversationActivity from './ConversationActivity.svelte';
	import { initConversationActivity } from './window-tools.svelte.ts';
	import { resolve } from '$app/paths';
	import Terminal from './Terminal.svelte';
	import TeamRun, { type TeamExecution } from './TeamRun.svelte';
	import { newShellName, terminalTab, terminalOf } from './terminal-tabs.ts';
	import { jobOf } from './task-runner.svelte.ts';
	import { problemOf } from '#lib/problem.ts';
	import JobMark from '@geordi/ui/JobMark.svelte';
	import { MediaQuery, SvelteMap, SvelteSet } from 'svelte/reactivity';
	import { persisted } from '@geordi/ui/persisted';
	import { teamPullKey, teamPullRef } from '#lib/review.ts';
	import { workLinks } from '#lib/workspace-links.ts';
	import { webUrl } from '#lib/url.ts';
	import type { TeamReference } from '#lib/server/workspace-projection.ts';
	import TeamComposer from './TeamComposer.svelte';
	import { tick, type ComponentProps, untrack, type Snippet } from 'svelte';
	import Button from '@geordi/ui/Button.svelte';
	import Notice from '#lib/ui/Notice.svelte';
	import { archiveProblems } from './archive.svelte.ts';
	import TitleBar from '@geordi/ui/TitleBar.svelte';
	import WorkspaceHeading from './WorkspaceHeading.svelte';
	import PaneTabs from '@geordi/ui/PaneTabs.svelte';
	import Panes from '#lib/ui/Panes.svelte';
	import { add, groupsOf, open, prune, singleGroup, tabsOf, type Layout } from '#lib/layout.ts';
	import QuestionLink from '@geordi/ui/QuestionLink.svelte';
	import type { RepoSection } from '@geordi/protocol';
	import DiffViewedButton from './DiffViewedButton.svelte';
	import TeamReview from './TeamReview.svelte';
	import ReviewDiff from './ReviewDiff.svelte';
	import type { LoadPull } from './comparison.ts';
	import { teamComparisons, type WatchChanges } from './team-comparisons.svelte.ts';
	import type { DiffScope, LoadDiff } from './DiffWindow.svelte';
	import {
		activityQuery,
		groupWork,
		matches,
		referenceFor,
		resolveReference,
		pullLabel,
		scopeTitle,
		type LoadThread,
		sessionId,
		teamRoster,
		type Chat,
		type Member,
		type Pull,
		type TeamItem
	} from './team-work.ts';
	import { createTeamDraft, type TeamDraft, type Send } from './team-draft.svelte.ts';
	import Split from '#lib/ui/Split.svelte';
	import type { Feedback } from './team-feedback.ts';
	import { commentToShow } from '#lib/review-draft.svelte.ts';
	import TeamWork, { type LoadStats } from './TeamWork.svelte';
	import TeamOverlay from './TeamOverlay.svelte';
	import TeamThread, { type ThreadTarget, type WatchThread } from './TeamThread.svelte';
	import TeamMessages from './TeamMessages.svelte';
	let {
		id,
		title,
		prompt,
		repoId,
		repos,
		chat,
		workspace,
		transcript = workspace?.transcript,
		onstoptask,
		execution,
		leadSuggestion,
		loadPull,
		loadThread,
		sections,
		loadStats,
		loadDiff,
		loadContext,
		watchChanges,
		watchPullActions,
		archivePull,
		files,
		paths,
		send,
		onanswer,
		agentPane,
		threadActions,
		watchThread,
		revealConversation
	}: {
		id: string;
		title: string;
		prompt?: string;
		repoId: string;
		repos?: { id: string; name: string }[];
		chat: Chat;
		workspace?: ComponentProps<typeof TeamMessages>['workspace'];
		transcript?: ComponentProps<typeof TeamMessages>['transcript'];
		onstoptask?: ComponentProps<typeof TeamMessages>['onstoptask'];
		execution?: TeamExecution;
		leadSuggestion?: string | null;
		loadPull: LoadPull;
		loadThread: LoadThread;
		sections?: RepoSection[];
		loadStats: LoadStats;
		loadDiff: LoadDiff;
		loadContext?: ComponentProps<typeof ReviewDiff>['loadContext'];
		watchPullActions?: ComponentProps<typeof TeamWork>['watchPullActions'];
		archivePull?: ComponentProps<typeof TeamWork>['archivePull'];
		watchChanges: WatchChanges;
		threadActions?: ComponentProps<typeof TeamThread>['actions'];
		watchThread?: WatchThread;
		agentPane?: Snippet<
			[
				Member,
				(key: string) => boolean,
				ThreadTarget | undefined,
				((command: string) => void) | undefined
			]
		>;
		revealConversation?: () => void;
		files?: ComponentProps<typeof TeamComposer>['files'];
		paths?: ComponentProps<typeof TeamComposer>['paths'];
		send: Send;
		onanswer: ComponentProps<typeof TeamMessages>['onanswer'];
	} = $props();
	const repoNames = $derived(new Map(repos?.map((repo) => [repo.id, repo.name])));
	const repoName = $derived(repoNames.get(repoId) ?? repoId);
	initConversationActivity();
	let composer = $state<TeamComposer>();
	function focusComposer() {
		overlay = undefined;
		showWork = false;
		// A terminal can hide the composer while a diff stays open in another pane.
		if (!composer) selectTab('chat');
		void tick().then(() => composer?.focus());
	}
	const draft: TeamDraft = createTeamDraft(
		untrack(() => id),
		() => chat,
		() => (diffVisible && item && ('number' in item || item.branch) ? { item, scope, local } : {}),
		focusComposer
	);
	const pending = $derived(draft.pending);
	let feed = $state<TeamMessages>();
	let workPane: TeamWork;
	let showWork = $state(false);
	const prefix = $props.id();
	type Arrangement = {
		main: Layout;
		review?: TeamReference;
		diff?: { path?: string };
	};
	const arrangement = persisted<Arrangement>(`geordi:team-layout:${untrack(() => id)}`, {
		main: singleGroup(['chat'], { id: 'main' })
	});
	const saved = $derived(arrangement.current);
	// Remember only the reference in this browser. Keep following a checkout picked here
	// even if its branch changes while we are looking at it.
	let picked = $state<TeamItem | undefined>(draft.initialItem);
	const opened = $derived(
		saved.diff &&
			saved.review &&
			(picked && matches(picked, saved.review) ? picked : resolveReference(chat, saved.review))
	);
	const scope = $derived(
		saved.review && 'worktree' in saved.review ? saved.review.scope : undefined
	);
	const diff = $derived(opened ? saved.diff : undefined);
	type View = { input: number; fromChat?: boolean } | { session: string; target?: ThreadTarget };
	let overlay = $state<{ view: View; trigger: HTMLElement | null; fromWork: boolean }>();
	const selection = $derived(overlay?.view);
	const assignment = $derived(
		selection && 'input' in selection
			? chat.threads?.find((t) => t.input === selection.input)
			: undefined
	);
	const inspectedId = $derived(
		selection && 'session' in selection ? selection.session : assignment?.session
	);
	const roster = $derived(teamRoster(chat));
	const { members, sessions } = $derived(roster);
	const inspected = $derived(inspectedId ? sessions.get(inspectedId) : undefined);
	const owners = $derived(
		[...sessions.values()].filter((m) => !m.archived && sessionId(m) === m.worktreeId)
	);
	let runs = $state<Record<string, TeamRun | undefined>>({});
	const starting = new SvelteMap<string, Promise<unknown>>();
	const closing = new SvelteSet<string>();
	let focusTerminal = $state<string>();
	let runProblem = $state<string | null>(null);
	function report(message: string | null) {
		runProblem = message;
	}

	// A browser can reconnect to the forge before the daemon reports its shells.
	function terminalNames(workspaceId: string) {
		const live = runs[workspaceId]?.live;
		return !live?.error && live?.current?.terminalsReady ? live.current.terminals : undefined;
	}

	function exists(tab: string) {
		if (tab === 'chat') return true;
		if (tab === 'diff') return !!diff;
		const at = terminalOf(tab);
		if (!execution || !at || !owners.some((owner) => owner.worktreeId === at.workspaceId))
			return false;
		const names = terminalNames(at.workspaceId);
		return starting.has(tab) || !names || names.includes(at.terminal);
	}
	const main = $derived.by(() => {
		let layout = prune(saved.main, exists);
		// A shell opened in another window has no saved position here. Task logs
		// stay closed until requested, even when the task is running.
		for (const { worktreeId } of owners) {
			for (const name of terminalNames(worktreeId) ?? []) {
				if (jobOf(name)) continue;
				const key = terminalTab(worktreeId, name);
				if (!closing.has(key)) layout = add(layout, key);
			}
		}
		return layout;
	});
	// Forget closed terminals so a later run of the same task cannot reopen a tab.
	$effect(() => {
		const layout = prune(saved.main, (tab) => !terminalOf(tab) || exists(tab));
		if (layout !== saved.main) arrangement.current = { ...saved, main: layout };
	});
	$effect(() => {
		for (const key of starting.keys()) {
			const at = terminalOf(key)!;
			if (terminalNames(at.workspaceId)?.includes(at.terminal)) starting.delete(key);
		}
		for (const key of closing) {
			const at = terminalOf(key)!;
			if (terminalNames(at.workspaceId)?.includes(at.terminal) === false) closing.delete(key);
		}
	});
	function showTerminal(workspaceId: string, terminal: string) {
		const key = terminalTab(workspaceId, terminal);
		focusTerminal = key;
		selectTab(key);
	}
	function openShell(workspaceId: string, initialCommand?: string, fresh = false) {
		const state = runs[workspaceId]?.live.current;
		if (!execution || !state?.available || !terminalNames(workspaceId)) return;
		const existing = state.terminals.findLast((name) => !jobOf(name));
		if (existing && !initialCommand && !fresh) return showTerminal(workspaceId, existing);
		const terminal = newShellName();
		const key = terminalTab(workspaceId, terminal);
		report(null);
		const start = execution
			.startTerminal({ workspaceId, terminal, cols: 80, rows: 24, initialCommand })
			.catch((error) => {
				starting.delete(key);
				report(problemOf(error, 'Could not open terminal'));
			});
		starting.set(key, start);
		showTerminal(workspaceId, terminal);
	}
	function shellFor(member?: Member) {
		if (member && !member.archived && runs[member.worktreeId]?.live.current?.available)
			return (command: string) => openShell(member.worktreeId, command);
	}
	function changeLayout(next: Layout) {
		const remaining = tabsOf(next);
		for (const group of groupsOf(next)) {
			const active = group.active;
			if (active && terminalOf(active) && !panes.some((p) => p.active === active))
				focusTerminal = active;
		}
		for (const key of tabsOf(main)) {
			const at = terminalOf(key);
			// Task tabs only display output. The task row owns the stop action.
			if (!at || remaining.includes(key) || jobOf(at.terminal)) continue;
			const start = starting.get(key);
			starting.delete(key);
			closing.add(key);
			void Promise.resolve(start)
				.then(() => execution?.closeTerminal(at))
				.catch((error) => {
					closing.delete(key);
					report(problemOf(error, 'Could not close terminal'));
				});
		}
		arrange(next);
	}
	function branchFor(workspaceId: string) {
		const owner = sessions.get(workspaceId);
		const branch =
			runs[workspaceId]?.live.current?.branch || owner?.branch || workspaceId.slice(0, 8);
		const repo = owner?.repoId ? (repoNames.get(owner.repoId) ?? owner.repoId) + ' / ' : '';
		// Keep the distinguishing part of generated branch names visible in narrow tabs.
		const label = branch.replace(/^geordi\/(?=[a-f0-9]{8}(?:-\d+)?$)/, '');
		return { title: repo + branch, label: repo + label };
	}
	const panes = $derived(groupsOf(main));
	const chatPane = $derived(panes.find((pane) => pane.tabs.includes('chat'))!);
	const chatVisible = $derived(chatPane.active === 'chat');
	const diffVisible = $derived(panes.some((pane) => pane.active === 'diff'));
	let changes = $state(false);
	function selectTab(tab: string, selection: Omit<Arrangement, 'main'> = saved) {
		overlay = undefined;
		showWork = false;
		if (tab === 'chat' && chatVisible) return;
		arrange(open(main, tab), selection);
	}
	function arrange(next: Layout, selection: Omit<Arrangement, 'main'> = saved) {
		// A split can remount the virtual list at a different width.
		const position = feed?.readingPosition();
		if (position) void tick().then(() => feed?.restorePosition(position));
		arrangement.current = tabsOf(next).includes('diff')
			? { main: next, review: selection.review, diff: selection.diff }
			: { main: next };
	}
	const comparisons = untrack(() =>
		teamComparisons(
			id,
			repoId,
			() => chat,
			() => sections,
			loadPull,
			loadThread,
			watchChanges
		)
	);
	const work = $derived(groupWork(chat, opened));
	// A checkout can move to a new card while its task runner stays mounted.
	function taskSection(tree: string) {
		const key = () =>
			work.cards.find((card) => 'worktreeIds' in card && card.worktreeIds.includes(tree))?.key ??
			tree;
		return comparisons.preferences(key).tasks(tree);
	}
	const review = comparisons.follow(
		() => work.selected,
		() => scope
	);
	const { local } = $derived(review);
	const scrolls = new Map<string, number>();
	const item = $derived(
		work.selected && 'id' in work.selected && local?.branch !== undefined
			? { ...work.selected, branch: local.branch ?? 'Detached HEAD' }
			: work.selected
	);
	const number = $derived(item && 'number' in item ? item.number : undefined);
	const showingChanges = $derived(diffVisible && changes);
	function showDiff(next: TeamItem, path?: string, part?: DiffScope) {
		picked = next;
		changes = showingChanges;
		selectTab('diff', { review: referenceFor(next, part), diff: { path } });
		draft.navigate();
	}
	function showPull(target?: Pull) {
		overlay = undefined;
		changes = false;
		showWork = !wide.current;
		if (target) workPane?.revealPull(target);
	}
	function revisit(ref: TeamReference, target: TeamItem) {
		if ('number' in target && !ref.path) showPull(target);
		else showDiff(target, ref.path, 'worktree' in ref ? ref.scope : undefined);
	}
	function repositoryPull(id: string, number: string) {
		return resolve('/repos/[id]/[kind=thread]/[number]', { id, kind: 'pulls', number });
	}
	// As in the navigation view, keep progress and check updates from making
	// every message render again. Resolve the current comparison at click time.
	const linkable = $derived(
		JSON.stringify(
			chat.pulls.map(({ number, repoId: other, linkedUrl }) => {
				const key = teamPullKey(number, other);
				const href =
					webUrl(chat.pullDetails[key]?.url ?? linkedUrl) ??
					repositoryPull(other ?? repoId, number);
				return { key, label: pullLabel(number, other), href };
			})
		)
	);
	const links = $derived(
		workLinks(JSON.parse(linkable), (key) => {
			const ref = teamPullRef(key);
			showPull(chat.pulls.find((pull) => matches(pull, ref)));
		})
	);
	export function revealWork(target: string) {
		showPull(
			chat.pulls.find((p) => p.number === target && p.state === 'open') ??
				chat.pulls.find((p) => p.number === target)
		);
	}
	function openDiff(path?: string) {
		selectTab('diff', { review: saved.review, diff: { path } });
	}
	function showComment(comment: Feedback) {
		commentToShow.id = comment.id;
		if (draft.sameComparison(comment)) openDiff(comment.path);
		else showDiff(comment.item, comment.path, comment.scope);
	}
	const wide = new MediaQuery('(min-width: 64rem)');
	let width = $state(0);
	const mainTitle = $derived(chatVisible ? 'Team Chat' : diffVisible ? 'Diff' : 'Terminal');
	const sideTitle = $derived(showingChanges ? 'Changes' : 'Work');
	const splits = persisted<{ team?: number }>('geordi:team-splits', {});
	// Keep the initial sidebar at 352px plus its half of the gap until resized.
	const share = $derived(splits.current.team ?? (width ? 1 - 356 / width : 0.7));
	function showActivity(view: View, trigger?: HTMLElement) {
		// The same session may be showing a nested conversation.
		if ('session' in view && !assignment && view.session === inspectedId) revealConversation?.();
		const focused = document.activeElement;
		overlay = {
			view,
			trigger: trigger ?? overlay?.trigger ?? (focused instanceof HTMLElement ? focused : null),
			fromWork: trigger ? showWork : (overlay?.fromWork ?? showWork)
		};
		showWork = false;
	}
	function closeActivity() {
		const previous = overlay;
		overlay = undefined;
		if (previous?.fromWork && !wide.current) showWork = true;
		void tick().then(() => previous?.trigger?.focus({ preventScroll: true }));
	}
	function openAgent(key: string, target?: ThreadTarget, trigger?: HTMLElement) {
		if (!agentPane || !sessions.has(key)) return false;
		showActivity({ session: key, target }, trigger);
		return true;
	}
	function visitAgent(key: string, trigger?: HTMLElement) {
		if (key === id) {
			selectTab('chat');
			return true;
		}
		// Each session lists its active delivery last, including resumed assignments.
		// Pin that delivery so new work cannot redirect an open reply.
		const thread = chat.threads?.findLast((t) => t.session === key);
		if (!thread) return openAgent(key, undefined, trigger);
		showActivity({ input: thread.input }, trigger);
		return true;
	}
	function inspect(event: MouseEvent, key: string) {
		if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
		const trigger = event.currentTarget instanceof HTMLElement ? event.currentTarget : undefined;
		if (visitAgent(key, trigger)) event.preventDefault();
	}
	const waiting = $derived(
		chat.questions?.find(({ request }) => request.open && request.blocking !== false)
	);
	let questionTarget = $state<ComponentProps<typeof TeamMessages>['questionTarget']>();
	export function revealQuestion() {
		selectTab('chat');
		if (!waiting) return;
		questionTarget = {
			seq: waiting.seq,
			done() {
				questionTarget = undefined;
			}
		};
	}
	function ping(key: string) {
		composer?.ping(key);
		focusComposer();
	}
</script>

{#snippet repositoryLink(pull: Pull)}
	<Button
		variant="ghost"
		size="sm"
		icon="icon-[lucide--external-link]"
		label={'Open #' + pull.number + ' in repository'}
		href={repositoryPull(pull.repoId ?? repoId, pull.number)}
	/>
{/snippet}

{#if execution}
	{#each owners as owner (owner.worktreeId)}
		<TeamRun
			bind:this={runs[owner.worktreeId]}
			tasks={taskSection(owner.worktreeId)}
			id={owner.worktreeId}
			{execution}
			show={showTerminal}
			{report}
		/>
	{/each}
{/if}
<svelte:head><title>{title} · Geordi</title></svelte:head>
<main class="flex h-below-bar min-w-0 flex-col overflow-hidden md:h-dvh">
	<TitleBar>
		<div class="min-w-0 flex-1">
			<WorkspaceHeading {title} {prompt} />
			<p class="truncate text-xs text-muted" title={repoName}>{repoName} · Team Chat</p>
		</div>
		<button class="quiet-action max-w-1/2 lg:hidden" onclick={() => (showWork = !showWork)}>
			<span class="truncate">{showWork ? mainTitle : sideTitle}</span>
		</button>
	</TitleBar>
	{#if archiveProblems[id] || runProblem}
		<div class="mx-2 mb-2 flex items-center gap-2">
			<div class="min-w-0 flex-1"><Notice>{runProblem ?? archiveProblems[id]}</Notice></div>
			<Button
				variant="ghost"
				onclick={() => {
					if (runProblem) report(null);
					else delete archiveProblems[id];
				}}
			>
				Dismiss
			</Button>
		</div>
	{/if}
	<div class="mx-2 mb-2 flex min-h-0 flex-1" bind:clientWidth={width}>
		{#snippet mainPane()}
			<div
				class={[
					'relative isolate min-h-0 min-w-0 flex-1 lg:mr-1',
					showWork ? 'hidden lg:flex' : 'flex'
				]}
			>
				<section
					aria-label="Team chat"
					class="flex min-h-0 min-w-0 flex-1 flex-col sheet"
					inert={!!inspected}
				>
					<Panes layout={main} onchange={changeLayout} closable={(tab) => tab !== 'chat'}>
						{#snippet tab(key)}
							{@const at = terminalOf(key)}
							{#if at}
								{@const job = jobOf(at.terminal)}
								{@const checkout = runs[at.workspaceId]}
								{@const branch = branchFor(at.workspaceId)}
								{#if job && checkout}
									<JobMark
										state={checkout.runner.jobState(job)}
										listens={!!checkout.runner.tasks.find((t) => t.name === job)?.ports.length}
									/>
									<span class="truncate" title={checkout.runner.labelOf(job)}>
										{checkout.runner.labelOf(job)}
									</span>
								{:else}
									{@const shells = tabsOf(main)
										.filter((tab) => {
											const target = terminalOf(tab);
											return target?.workspaceId === at.workspaceId && !jobOf(target.terminal);
										})
										.sort()}
									<span class="icon-[lucide--square-terminal] size-3.5 shrink-0"></span>
									Terminal{shells.length > 1 ? ' ' + (shells.indexOf(key) + 1) : ''}
								{/if}
								<span class="truncate code-dense text-muted" title={branch.title}>
									{branch.label}
								</span>
							{:else if key === 'chat'}
								<span class="icon-[lucide--messages-square] size-4 shrink-0"></span>Team Chat
							{:else}
								<span class="icon-[lucide--file-diff] size-4 shrink-0"></span>
								<span class="truncate" title={diff?.path}>
									{diff?.path?.split('/').pop() ?? scopeTitle(scope) ?? 'Combined diff'}
								</span>
								{#if number}<span class="text-muted">{pullLabel(number, item?.repoId)}</span>
								{:else if !diff?.path && item && 'id' in item}<span
										class="truncate code-dense text-muted"
									>
										{item.branch}
									</span>{/if}
							{/if}
						{/snippet}
						{#snippet tools(group)}
							{@const at = terminalOf(group.active ?? '')}
							{#if at && runs[at.workspaceId]?.live.current?.available}
								<Button
									size="sm"
									variant="ghost"
									icon="icon-[lucide--plus]"
									label="New terminal"
									onclick={() => openShell(at.workspaceId, undefined, true)}
								/>
							{:else if group.active === 'chat'}
								<ConversationActivity />
							{:else if group.active === 'diff' && diff?.path}
								<DiffViewedButton
									comparison={review.comparison}
									path={diff.path}
									sections={review.groups}
									view={review.view.current}
									onopen={openDiff}
								/>
							{/if}
						{/snippet}
						{#snippet window(key)}
							{@const at = terminalOf(key)}
							{#if at && terminalNames(at.workspaceId)}
								<Terminal
									workspaceId={at.workspaceId}
									terminal={at.terminal}
									start={starting.get(key)}
									autofocus={focusTerminal === key}
									onautofocus={() => (focusTerminal = undefined)}
								/>
							{:else if key === 'diff' && diff && item}
								<div class="flex min-h-0 flex-1 flex-col" inert={pending}>
									<ReviewDiff
										{loadContext}
										comparison={review.comparison}
										sections={review.groups}
										path={diff.path}
										{scrolls}
										loadDiff={scope ? (args) => loadDiff({ ...args, scope }) : loadDiff}
										discussion={draft.discussion}
									/>
								</div>
							{:else if key === 'chat'}
								<TeamMessages
									{roster}
									{links}
									bind:this={feed}
									{workspace}
									{transcript}
									{onstoptask}
									onopensubagent={agentPane ? (child) => openAgent(id, { child }) : undefined}
									onrun={shellFor(sessions.get(id))}
									{shellFor}
									onremove={(index, text, images) =>
										threadActions?.remove({ workspaceId: id, index, text, images })}
									openPost={selection && 'input' in selection && selection.fromChat
										? assignment?.post
										: undefined}
									onthread={(input, trigger) => showActivity({ input, fromChat: true }, trigger)}
									{chat}
									{id}
									{pending}
									{ping}
									{revisit}
									{onanswer}
									{questionTarget}
								/>
							{/if}
						{/snippet}
						{#snippet footer(group)}
							{#if group.id === chatPane.id && !terminalOf(group.active ?? '')}
								<div class="mx-auto w-full max-w-5xl px-5 pb-5">
									{#if !chatVisible && waiting}
										<QuestionLink worded workspaceHref={resolve('/workspaces/[id]', { id })} />
									{/if}
									{#each sessions as [key, m] (key)}
										{#if !m.archived && key !== id && m.lastTurn === 'failed' && m.status === 'idle'}
											<a
												class="item flex items-center gap-2 p-2 text-sm"
												onclick={(event) => inspect(event, key)}
												href={resolve(`/workspaces/[id]${activityQuery(m)}`, { id: m.worktreeId })}
											>
												{m.name}{#if members.get(m.id)?.sessions}
													({roster.sessionLabel(m)}){/if}
												could not finish
												<span class="text-muted">View activity →</span>
											</a>
										{/if}
									{/each}
									<TeamComposer
										bind:this={composer}
										{id}
										{draft}
										{roster}
										{leadSuggestion}
										stop={threadActions?.stop}
										{files}
										{paths}
										{send}
										{showComment}
										posted={() => feed?.toLatest()}
									/>
								</div>
							{/if}
						{/snippet}
					</Panes>
				</section>
				{#if inspected}
					{@const session = inspected}
					{@const thread = assignment}
					{#key thread?.input ?? sessionId(session)}
						<TeamOverlay
							{links}
							{roster}
							{session}
							{thread}
							openAgent={agentPane ? openAgent : undefined}
							onclose={closeActivity}
						>
							{#if thread}
								<TeamThread
									onrun={shellFor(session)}
									{roster}
									{thread}
									{session}
									{chat}
									watch={watchThread}
									actions={threadActions}
									{onanswer}
									onopensubagent={agentPane
										? (child) => openAgent(thread.session, { input: thread.input, child })
										: undefined}
								/>
							{:else if agentPane}
								{@render agentPane(
									session,
									visitAgent,
									selection && 'session' in selection ? selection.target : undefined,
									shellFor(session)
								)}
							{/if}
						</TeamOverlay>
					{/key}
				{/if}
			</div>
		{/snippet}
		<Split
			dir="row"
			a={mainPane}
			bare
			min={wide.current ? [320, 260] : [0, 0]}
			minRatio={0.5}
			fold={wide.current ? null : showWork ? 'a' : 'b'}
			bind:ratio={() => share, (team) => (splits.current = { ...splits.current, team })}
		>
			{#snippet b()}
				<div
					class={['min-h-0 min-w-0 flex-1 flex-col lg:ml-1', showWork ? 'flex' : 'hidden lg:flex']}
				>
					<section
						inert={pending}
						aria-label={showingChanges ? 'Review' : 'Work'}
						class="flex min-h-0 flex-1 flex-col sheet-quiet"
					>
						<PaneTabs
							prefix="{prefix}-work"
							tabs={diffVisible ? ['work', 'changes'] : ['work']}
							current={showingChanges ? 'changes' : 'work'}
							onselect={(tab) => (changes = tab === 'changes')}
						>
							{#snippet tab(key)}{key === 'work' ? 'Work' : 'Changes'}{/snippet}
						</PaneTabs>
						<div
							role="tabpanel"
							id="{prefix}-work-panel-0"
							aria-labelledby="{prefix}-work-tab-0"
							class={['min-h-0 flex-1 flex-col px-2 pb-2', showingChanges ? 'hidden' : 'flex']}
						>
							<TeamWork
								leadId={id}
								bind:this={workPane}
								{runs}
								{openShell}
								{inspect}
								current={inspectedId}
								{repoId}
								{repoNames}
								{loadStats}
								{comparisons}
								openDiff={showDiff}
								{repositoryLink}
								activePath={diffVisible ? diff?.path : undefined}
								{watchPullActions}
								{archivePull}
								visible={!showingChanges && (wide.current || showWork)}
								{work}
								selected={diffVisible ? item : undefined}
								{scope}
							/>
						</div>
						{#if diffVisible}
							<div
								role="tabpanel"
								id="{prefix}-work-panel-1"
								aria-labelledby="{prefix}-work-tab-1"
								class={['min-h-0 flex-1 flex-col', !showingChanges ? 'hidden' : 'flex']}
							>
								{#if showingChanges && item}
									<TeamReview
										{review}
										{scope}
										{item}
										{work}
										{openDiff}
										switchComparison={(next, part) => showDiff(next, undefined, part)}
										activePath={diff?.path}
										{repositoryLink}
									/>
								{/if}
							</div>
						{/if}
					</section>
				</div>
			{/snippet}
		</Split>
	</div>
</main>
