<script lang="ts">
	import { resolve } from '$app/paths';
	import { MediaQuery } from 'svelte/reactivity';
	import { persisted } from '@geordi/ui/persisted';
	import type { TeamReference } from '#lib/server/workspace-projection.ts';
	import TeamComposer from './TeamComposer.svelte';
	import { tick, type ComponentProps, untrack, type Snippet } from 'svelte';
	import Button from '@geordi/ui/Button.svelte';
	import Notice from '#lib/ui/Notice.svelte';
	import { archiveProblems } from './archive.svelte.ts';
	import TitleBar from '@geordi/ui/TitleBar.svelte';
	import WorkspaceHeading from './WorkspaceHeading.svelte';
	import Spinner from '@geordi/ui/Spinner.svelte';
	import PaneTabs from '@geordi/ui/PaneTabs.svelte';
	import QuestionLink from '@geordi/ui/QuestionLink.svelte';
	import type { RepoSection } from '@geordi/protocol';
	import DiffViewedButton from './DiffViewedButton.svelte';
	import TeamReview from './TeamReview.svelte';
	import PullRequestTab from '@geordi/ui/PullRequestTab.svelte';
	import ReviewDiff from './ReviewDiff.svelte';
	import {
		type LoadPull,
		localComparison,
		pullComparison,
		reviewPreferences
	} from './comparison.ts';
	import type { DiffScope, LoadDiff } from './DiffWindow.svelte';
	import {
		activityQuery,
		groupWork,
		keyOf,
		pullOverview,
		scopeTitle,
		type LoadThread,
		isBusy,
		isWorking,
		sessionId,
		sessionsOf,
		type Chat,
		type Member,
		type TeamItem
	} from './team-work.ts';
	import Select from '#lib/ui/Select.svelte';
	import { createTeamDraft, type TeamDraft, type Send } from './team-draft.svelte.ts';
	import Split from '#lib/ui/Split.svelte';
	import type { Feedback } from './team-feedback.ts';
	import { commentToShow } from '#lib/review-draft.svelte.ts';
	import TeamWork, { type LoadStats } from './TeamWork.svelte';
	import TeamAvatar from './TeamAvatar.svelte';
	import TeamThread, { type ThreadTarget, type WatchThread } from './TeamThread.svelte';
	import TeamMessages from './TeamMessages.svelte';
	import type { WorktreeChanges } from '#lib/server/views.ts';
	let {
		id,
		title,
		prompt,
		repoId,
		repoName = repoId,
		chat,
		leadSuggestion,
		loadPull,
		loadThread,
		sections,
		loadStats,
		loadDiff,
		watchChanges,
		watchPullActions,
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
		repoName?: string;
		chat: Chat;
		leadSuggestion?: string | null;
		loadPull: LoadPull;
		loadThread: LoadThread;
		sections?: RepoSection[];
		loadStats: LoadStats;
		loadDiff: LoadDiff;
		watchPullActions?: ComponentProps<typeof TeamWork>['watchPullActions'];
		watchChanges: (key: () => string | undefined) => {
			current?: WorktreeChanges;
			error?: { message: string };
		};
		threadActions?: ComponentProps<typeof TeamThread>['actions'];
		watchThread?: WatchThread;
		agentPane?: Snippet<
			[Chat['members'][number], (key: string) => boolean, ThreadTarget | undefined]
		>;
		revealConversation?: () => void;
		files?: ComponentProps<typeof TeamComposer>['files'];
		paths?: ComponentProps<typeof TeamComposer>['paths'];
		send: Send;
		onanswer: ComponentProps<typeof TeamMessages>['onanswer'];
	} = $props();
	let composer: TeamComposer;
	function focusComposer() {
		threadSelection = undefined;
		if (currentTab === 'agent') selectedTab = 'chat';
		showWork = false;
		void tick().then(() => composer?.focus());
	}
	const draft: TeamDraft = createTeamDraft(
		untrack(() => id),
		() => chat,
		() => (reviewing && item && ('number' in item || item.branch) ? { item, scope, local } : {}),
		focusComposer
	);
	const pending = $derived(draft.pending);
	let feed: HTMLElement;
	let atEnd = true;
	function trackEnd() {
		atEnd = feed.scrollHeight - feed.scrollTop - feed.clientHeight < 80;
	}
	let showWork = $state(false);
	let opened = $state<TeamItem | undefined>(draft.initial.item);
	let scope = $state<DiffScope | undefined>(draft.initial.scope);
	const prefix = $props.id();
	let changes = $state(false);
	let diff = $state<{ path?: string }>();
	let inspectedId = $state<string>();
	const sessions = $derived(chat.members.flatMap(sessionsOf));
	const live = $derived(sessions.some(isBusy));
	const inspected = $derived(sessions.find((s) => sessionId(s) === inspectedId));
	const contexts = $derived(inspected ? member(inspected.id)?.sessions : undefined);
	function sessionLabel(s: Member, compact = false) {
		const tree = chat.work.find((tree) => tree.id === s.worktreeId);
		const pull =
			tree?.pull ??
			chat.pulls.find((p) => p.worktreeId === s.worktreeId && p.state === 'open')?.number;
		if (compact && pull) return '#' + pull;
		return (
			(pull ? '#' + pull + ' · ' : '') +
			(s.branch ?? tree?.branch ?? s.worktreeId.slice(0, 8)) +
			(s.archived ? ' (archived)' : '')
		);
	}
	const tabs = $derived([
		'chat',
		...(opened ? ['work'] : []),
		...(diff ? ['diff'] : []),
		...(inspected ? ['agent'] : [])
	]);
	let selectedTab = $state(draft.initial.item ? 'work' : 'chat');
	const currentTab = $derived(tabs.includes(selectedTab) ? selectedTab : 'chat');
	function selectTab(tab: string) {
		threadSelection = undefined;
		selectedTab = tab;
		changes = tab === 'diff';
		showWork = false;
	}
	function closeTab(tab: string) {
		if (currentTab === tab || (tab === 'work' && currentTab === 'diff'))
			selectTab(tab === 'diff' ? 'work' : 'chat');
		if (tab === 'agent') inspectedId = undefined;
		if (tab === 'diff' || tab === 'work') diff = undefined;
		if (tab === 'work') {
			opened = undefined;
			scope = undefined;
		}
	}
	const { view, folds } = reviewPreferences(untrack(() => id));
	const scrolls = new Map<string, number>();
	const localId = $derived(opened && 'id' in opened ? opened.id : undefined);
	const watched = untrack(() => watchChanges(() => localId));
	const local = $derived.by(() => {
		const view = watched.current;
		if (!view || view.id !== localId) return;
		if (!scope) return view;
		const files = scope === 'unpushed' ? view.unpushedFiles : view.uncommittedFiles;
		const unavailable =
			view.unavailable ?? (view.files && !files ? 'Could not load this comparison.' : null);
		return { ...view, files, unavailable };
	});
	const item = $derived.by(() => {
		const target = opened;
		if (!target) return;
		if ('number' in target) return chat.pulls.find((p) => p.number === target.number) ?? target;
		// Keep following the same checkout even if the agent pushes or opens a PR.
		const tree =
			chat.work.find((w) => w.id === target.id) ??
			work.ongoing.find((entry) => entry.key === target.id)?.item ??
			work.finished.find((entry) => entry.key === target.id)?.item ??
			target;
		return local?.branch === undefined
			? tree
			: { ...tree, branch: local.branch ?? 'Detached HEAD' };
	});
	const number = $derived(item && 'number' in item ? item.number : undefined);
	const showingChanges = $derived(currentTab === 'diff' && changes);
	// A comparison kept in an inactive tab must not address the next message.
	const reviewing = $derived(currentTab === 'work' || currentTab === 'diff');
	const work = $derived(groupWork(chat, opened && 'number' in opened ? opened : undefined));
	const revision = $derived(item && 'number' in item ? (item.revision ?? '') : '');
	const known = $derived(number ? chat.pullDetails[number] : undefined);
	const remoteOnly = $derived(item && 'number' in item && !item.worktreeId);
	const thread = $derived(
		number && (!known || (remoteOnly && known.state === 'open' && !known.checks?.items?.length))
			? loadThread({ id: repoId, number, kind: 'pull' })
			: undefined
	);
	const result = $derived(thread?.current);
	const linked = $derived(result && 'pull' in result ? result.pull : undefined);
	const pull = $derived(pullOverview(known, linked));
	const problem = $derived(
		result && 'problem' in result
			? result.problem
			: (thread?.error?.message ??
					(result && !pull ? 'Pull request details are unavailable.' : undefined))
	);
	const review = $derived(number ? loadPull({ id: repoId, number, revision }) : undefined);
	const displayed = $derived(
		number
			? pullComparison(id, number, review, pull?.base, known?.branch ?? linked?.head ?? undefined)
			: localComparison(
					localId ?? id,
					local?.version ?? 0,
					local,
					watched.error?.message ?? local?.unavailable,
					scope
				)
	);
	const groups = $derived(local?.sections ?? sections);
	function revisit(ref: TeamReference, target: TeamItem) {
		openWork(target, 'pull' in ref ? undefined : ref.scope);
		if (ref.path) openDiff(ref.path);
	}
	function openWork(next: TeamItem, nextScope?: DiffScope) {
		if (!opened || keyOf(next) !== keyOf(opened) || scope !== nextScope) diff = undefined;
		opened = next;
		scope = nextScope;
		selectTab('work');
		draft.navigate();
	}
	export function revealWork(target: string) {
		const pull = chat.pulls.find((pull) => pull.number === target);
		if (pull) openWork(pull);
		else {
			changes = false;
			showWork = true;
		}
	}
	function openDiff(path?: string) {
		diff = { path };
		selectTab('diff');
	}
	function showComment(comment: Feedback) {
		commentToShow.id = comment.id;
		if (!draft.sameComparison(comment)) openWork(comment.item, comment.scope);
		openDiff(comment.path);
	}
	function member(key: string) {
		return chat.members.find((m) => m.id === key);
	}
	const wide = new MediaQuery('(min-width: 64rem)');
	let width = $state(0);
	const mainTitle = $derived(
		currentTab === 'agent'
			? inspected?.name
			: currentTab === 'diff'
				? 'Diff'
				: currentTab === 'work'
					? number
						? '#' + number
						: 'Worktree'
					: 'Team Chat'
	);
	const sideTitle = $derived(showingChanges ? 'Changes' : 'Work');
	const splits = persisted<{ team?: number }>('geordi:team-splits', {});
	// Keep the initial sidebar at 352px plus its half of the gap until resized.
	const share = $derived(splits.current.team ?? (width ? 1 - 356 / width : 0.7));
	// Keep the delivery ID, so the open thread follows updates from its own session.
	let threadSelection = $state<{ input: number; trigger: HTMLButtonElement }>();
	const activity = $derived.by(() => {
		const input = threadSelection?.input;
		if (input === undefined) return;
		const thread = chat.threads?.find((t) => t.input === input);
		if (!thread) return;
		const session = sessions.find((s) => sessionId(s) === thread.session);
		return session && { thread, session };
	});
	function closeThread() {
		const trigger = threadSelection?.trigger;
		threadSelection = undefined;
		void tick().then(() => {
			trigger?.focus({ preventScroll: true });
			trackEnd();
		});
	}
	let threadTarget = $state<ThreadTarget>();
	function openAgent(key: string, target?: ThreadTarget) {
		if (!agentPane || !sessions.some((s) => sessionId(s) === key)) return false;
		// The existing tab may still show a terminal or a nested conversation.
		if (key === inspectedId) revealConversation?.();
		threadTarget = target;
		inspectedId = key;
		selectTab('agent');
		return true;
	}
	function inspect(event: MouseEvent, key: string) {
		if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
		if (openAgent(key)) event.preventDefault();
	}
	const waiting = $derived(
		chat.questions?.find(({ request }) => request.open && request.blocking !== false)
	);
	let questionTarget = $state<ComponentProps<typeof TeamMessages>['questionTarget']>();
	export function revealQuestion() {
		selectTab('chat');
		if (!waiting) return;
		// A tab change or a live update can still be waiting to scroll to the end.
		atEnd = false;
		questionTarget = {
			seq: waiting.seq,
			done() {
				questionTarget = undefined;
				trackEnd();
			}
		};
	}
	function ping(key: string) {
		composer.ping(key);
		focusComposer();
	}
	$effect(() => {
		// Keep the end in view when the chat narrows.
		void share;
		void currentTab;
		void opened;
		void showWork;
		const last = chat.posts.at(-1);
		const handoff = chat.handoffs?.at(-1);
		const question = chat.questions?.at(-1);
		if ((last || handoff || question) && atEnd)
			void tick().then(() => {
				// Keep the reading position while a thread or question is in use.
				if (feed && atEnd && !activity && !feed.querySelector('form:focus-within'))
					feed.scrollTop = feed.scrollHeight;
			});
	});
</script>

{#snippet repositoryLink()}
	{#if number}
		<Button
			variant="ghost"
			size="sm"
			icon="icon-[lucide--external-link]"
			label={'Open #' + number + ' in repository'}
			href={resolve('/repos/[id]/[kind=thread]/[number]', {
				id: repoId,
				kind: 'pulls',
				number
			})}
		/>
	{/if}
{/snippet}

{#snippet reviewPane(sidebar: boolean)}
	{#if item}
		<TeamReview
			{sidebar}
			{pull}
			{problem}
			{scope}
			{repositoryLink}
			{item}
			{work}
			{openWork}
			{openDiff}
			comparison={displayed}
			sections={groups}
			activePath={currentTab === 'diff' ? diff?.path : undefined}
			bind:view={view.current}
			bind:folds={folds.current}
		/>
	{/if}
{/snippet}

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
	{#if archiveProblems[id]}
		<div class="mx-2 mb-2 flex items-center gap-2">
			<div class="min-w-0 flex-1"><Notice>{archiveProblems[id]}</Notice></div>
			<Button variant="ghost" onclick={() => delete archiveProblems[id]}>Dismiss</Button>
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
					inert={!!activity}
				>
					<PaneTabs
						{prefix}
						{tabs}
						current={currentTab}
						onselect={selectTab}
						closable={(tab) => tab !== 'chat'}
						onclose={closeTab}
					>
						{#snippet tab(key)}
							{#if key === 'chat'}
								<span class="icon-[lucide--messages-square] size-4 shrink-0"></span>Team Chat
							{:else if key === 'work' && item}
								{#if 'id' in item}
									<span class="icon-[lucide--git-branch] size-4 shrink-0"></span>
									<span class="max-w-48 truncate" title={item.branch || item.title}>
										{scopeTitle(scope) ?? (item.branch || 'Worktree')}
									</span>
								{:else if pull}
									<PullRequestTab {pull} />
								{:else}
									<span class="icon-[lucide--git-pull-request] size-4 shrink-0"
									></span>#{item.number}
								{/if}
							{:else if key === 'agent'}
								{#if inspected}
									<TeamAvatar name={inspected.name} working={isWorking(inspected)} />
									<span class="truncate">{inspected.name}</span>
								{/if}
							{:else}
								<span class="icon-[lucide--file-diff] size-4 shrink-0"></span>
								<span class="truncate" title={diff?.path}>
									{diff?.path?.split('/').pop() ?? 'Combined diff'}
								</span>
								{#if number}<span class="text-muted">#{number}</span>{/if}
							{/if}
						{/snippet}
						{#snippet actions()}
							{#if currentTab === 'agent' && inspected}
								{#if contexts}
									{@const selected = inspected}
									<div class="flex max-w-24 min-w-0 md:max-w-52">
										<Select
											label="Agent worktree"
											options={contexts.map((s) => ({
												value: sessionId(s),
												label: sessionLabel(s)
											}))}
											bind:value={inspectedId}
										>
											{#snippet trigger()}
												<span class="truncate text-ink md:hidden">
													{sessionLabel(selected, true)}
												</span>
												<span class="hidden truncate text-ink md:inline">
													{sessionLabel(selected)}
												</span>
											{/snippet}
											{#snippet icon(option)}
												{#if contexts?.some((s) => sessionId(s) === option.value && isWorking(s))}
													<Spinner label="Working" />
												{:else}
													<span class="icon-[lucide--git-branch] size-4 shrink-0 text-muted"></span>
												{/if}
											{/snippet}
										</Select>
									</div>
								{:else}
									<span
										class={[
											'hidden max-w-48 truncate px-2 text-xs text-muted md:block',
											inspected.branch && 'font-mono'
										]}
										title={inspected.branch ?? inspected.model}
									>
										{inspected.branch ?? inspected.model}
									</span>
								{/if}
								<Button
									variant="ghost"
									size="sm"
									icon="icon-[lucide--expand]"
									label="Open full workspace"
									href={resolve(`/workspaces/[id]${activityQuery(inspected)}`, {
										id: inspected.worktreeId
									})}
								/>
							{:else if currentTab === 'work' && number}
								{@render repositoryLink()}
							{:else if currentTab === 'diff' && diff?.path}
								<DiffViewedButton
									comparison={displayed}
									path={diff.path}
									sections={groups}
									view={view.current}
									onopen={openDiff}
								/>
							{/if}
						{/snippet}
					</PaneTabs>
					{#if inspected && agentPane}
						{@const index = tabs.indexOf('agent')}
						<div
							class={['min-h-0 flex-1 flex-col', currentTab === 'agent' ? 'flex' : 'hidden']}
							role="tabpanel"
							id="{prefix}-panel-{index}"
							aria-labelledby="{prefix}-tab-{index}"
						>
							{#key sessionId(inspected)}
								{@render agentPane(inspected, openAgent, threadTarget)}
							{/key}
						</div>
					{/if}
					{#if item}
						{#key [keyOf(item), scope].join(':')}
							<div
								class={['scroller min-h-0 flex-1', currentTab !== 'work' && 'hidden']}
								role="tabpanel"
								id="{prefix}-panel-1"
								aria-labelledby="{prefix}-tab-1"
								inert={pending}
							>
								<div class="mx-auto w-full max-w-3xl space-y-5 px-4 pt-3 pb-6 md:px-6">
									{@render reviewPane(false)}
								</div>
							</div>
						{/key}
					{/if}
					{#if diff && item}
						<div
							class={['min-h-0 flex-1 flex-col', currentTab === 'diff' ? 'flex' : 'hidden']}
							role="tabpanel"
							id="{prefix}-panel-2"
							aria-labelledby="{prefix}-tab-2"
							inert={pending}
						>
							<ReviewDiff
								comparison={displayed}
								sections={groups}
								path={diff.path}
								{scrolls}
								loadDiff={scope ? (args) => loadDiff({ ...args, scope }) : loadDiff}
								discussion={draft.discussion}
							/>
						</div>
					{/if}
					<div
						class={['scroller min-h-0 flex-1', currentTab !== 'chat' && 'hidden']}
						role="tabpanel"
						id="{prefix}-panel-0"
						aria-labelledby="{prefix}-tab-0"
						bind:this={feed}
						onscroll={trackEnd}
					>
						<TeamMessages
							onthread={(input, trigger) => (threadSelection = { input, trigger })}
							{chat}
							{id}
							{pending}
							{ping}
							{revisit}
							{onanswer}
							{questionTarget}
						/>
					</div>
					<div
						class={[
							'mx-auto w-full max-w-3xl px-4 pb-4 md:px-6',
							currentTab === 'agent' && 'hidden'
						]}
					>
						{#if reviewing && waiting}
							<QuestionLink worded workspaceHref={resolve('/workspaces/[id]', { id })} />
						{/if}
						{#each sessions as m (sessionId(m))}
							{#if !m.archived && ((m.lastTurn === 'failed' && m.status === 'idle') || m.silent)}
								<a
									class="item flex items-center gap-2 p-2 text-sm"
									onclick={(event) => inspect(event, sessionId(m))}
									href={resolve(`/workspaces/[id]${activityQuery(m)}`, { id: m.worktreeId })}
								>
									{m.name}{#if member(m.id)?.sessions}
										({sessionLabel(m)}){/if}
									{m.lastTurn === 'failed' ? 'could not finish' : 'finished without posting'}
									<span class="text-muted">View activity →</span>
								</a>
							{/if}
						{/each}
						<TeamComposer
							bind:this={composer}
							{id}
							{draft}
							members={chat.members}
							{leadSuggestion}
							{live}
							{files}
							{paths}
							{send}
							{showComment}
							posted={() => (atEnd = true)}
						/>
					</div>
				</section>
				{#if activity}
					<TeamThread
						{...activity}
						{chat}
						watch={watchThread}
						actions={threadActions}
						{onanswer}
						inspect={agentPane ? openAgent : undefined}
						onclose={closeThread}
					/>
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
							tabs={currentTab === 'diff' ? ['work', 'changes'] : ['work']}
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
								{inspect}
								lead={id}
								current={currentTab === 'agent' ? inspectedId : undefined}
								{repoId}
								{loadStats}
								{watchPullActions}
								visible={!showingChanges && (wide.current || showWork)}
								{openWork}
								{work}
								selected={reviewing ? item : undefined}
								{scope}
							/>
						</div>
						{#if currentTab === 'diff'}
							<div
								role="tabpanel"
								id="{prefix}-work-panel-1"
								aria-labelledby="{prefix}-work-tab-1"
								class={['min-h-0 flex-1 flex-col', !showingChanges ? 'hidden' : 'flex']}
							>
								{#if showingChanges}{@render reviewPane(true)}{/if}
							</div>
						{/if}
					</section>
				</div>
			{/snippet}
		</Split>
	</div>
</main>
