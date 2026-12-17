<script lang="ts">
	import { resolve } from '$app/paths';
	import { MediaQuery } from 'svelte/reactivity';
	import { persisted } from '@geordi/ui/persisted';
	import type { TeamReference } from '#lib/server/workspace-projection.ts';
	import TeamComposer from './TeamComposer.svelte';
	import { tick, type ComponentProps, untrack, type Snippet } from 'svelte';
	import Badge from '@geordi/ui/Badge.svelte';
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
	import TeamReview, { type LoadThread } from './TeamReview.svelte';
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
		isBusy,
		isWorking,
		sessionId,
		sessionsOf,
		type Chat,
		type Member,
		type TeamItem
	} from './team-work.ts';
	import Select from '#lib/ui/Select.svelte';
	import { openMenu } from '#lib/ui/menu.svelte.ts';
	import { createTeamDraft, type TeamDraft, type Send } from './team-draft.svelte.ts';
	import Split from '#lib/ui/Split.svelte';
	import type { Feedback } from './team-feedback.ts';
	import { commentToShow } from '#lib/review-draft.svelte.ts';
	import TeamWork, { type LoadStats } from './TeamWork.svelte';
	import TeamAvatar from './TeamAvatar.svelte';
	import TeamMessages from './TeamMessages.svelte';
	import TeamThoughts from './TeamThoughts.svelte';
	import TeamRoster from './TeamRoster.svelte';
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
		agentPane?: Snippet<[Chat['members'][number], (key: string) => boolean]>;
		revealConversation?: () => void;
		files?: ComponentProps<typeof TeamComposer>['files'];
		paths?: ComponentProps<typeof TeamComposer>['paths'];
		send: Send;
		onanswer: ComponentProps<typeof TeamMessages>['onanswer'];
	} = $props();
	let composer: TeamComposer;
	function focusComposer() {
		if (currentTab === 'agent') selectedTab = 'chat';
		showTeam = false;
		void tick().then(() => composer?.focus());
	}
	const draft: TeamDraft = createTeamDraft(
		untrack(() => id),
		() => chat,
		() => (reviewing ? { item, scope, local } : {}),
		focusComposer
	);
	const pending = $derived(draft.pending);
	let feed: HTMLElement;
	let atEnd = true;
	function trackEnd() {
		atEnd = feed.scrollHeight - feed.scrollTop - feed.clientHeight < 80;
	}
	let showTeam = $state(false);
	let opened = $state<TeamItem | undefined>(draft.initial.item);
	let scope = $state<DiffScope | undefined>(draft.initial.scope);
	const prefix = $props.id();
	let changes = $state(!!draft.initial.item && 'id' in draft.initial.item);
	let diff = $state<{ path?: string }>();
	let inspectedId = $state<string>();
	const sessions = $derived(chat.members.flatMap(sessionsOf));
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
	const tabs = $derived(['chat', ...(diff ? ['diff'] : []), ...(inspected ? ['agent'] : [])]);
	let selectedTab = $state('chat');
	const currentTab = $derived(tabs.includes(selectedTab) ? selectedTab : 'chat');
	function closeTab(tab: string) {
		if (currentTab === tab) selectedTab = 'chat';
		if (tab === 'agent') inspectedId = undefined;
		if (tab === 'diff') diff = undefined;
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
		const work = chat.work.find((w) => w.id === target.id) ?? target;
		return local?.branch === undefined
			? work
			: { ...work, branch: local.branch ?? 'Detached HEAD' };
	});
	const number = $derived(item && 'number' in item ? item.number : undefined);
	const expanded = $derived(item && 'number' in item && !changes ? item : undefined);
	const showingChanges = $derived(!!item && changes);
	// A local comparison kept in an inactive tab must not address the next message.
	const reviewing = $derived(!!(expanded || showingChanges || diff));
	const work = $derived(groupWork(chat, expanded));
	const hasWork = $derived(!!item || work.entries.length > 0 || work.unmanaged.length > 0);
	const revision = $derived(item && 'number' in item ? (item.revision ?? '') : '');
	// Opening a PR only shows its details. Fetch patches once the person asks for files.
	const review = $derived(
		number && (changes || diff) ? loadPull({ id: repoId, number, revision }) : undefined
	);
	const displayed = $derived(
		number
			? pullComparison(id, number, review)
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
		else showTeam = true;
	}
	function openWork(next?: TeamItem, nextScope?: DiffScope) {
		closeTab('diff');
		if (next && splits.current.fold === 'work') toggleFold('work');
		changes = !!next && 'id' in next;
		opened = next;
		scope = nextScope;
		draft.navigate();
	}
	export function revealWork(target: string) {
		openWork(chat.pulls.find((pull) => pull.number === target));
		if (splits.current.fold === 'work') toggleFold('work');
		showTeam = true;
	}
	function openDiff(path?: string) {
		if (splits.current.fold === 'work') toggleFold('work');
		changes = true;
		diff = { path };
		selectedTab = 'diff';
		showTeam = false;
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
		currentTab === 'agent' ? inspected?.name : currentTab === 'diff' ? 'Diff' : 'Team Chat'
	);
	const sideTitle = $derived(showingChanges ? 'Changes' : 'Team & work');
	type Sheet = 'work' | 'team';
	const splits = persisted<{
		team?: number;
		workHeight?: number;
		fold?: Sheet | null;
	}>('geordi:team-splits', {});
	const folded = $derived(hasWork ? splits.current.fold : null);
	function toggleFold(sheet: Sheet) {
		splits.current = { ...splits.current, fold: splits.current.fold === sheet ? null : sheet };
	}
	// Keep the initial sidebar at 352px plus its half of the gap until resized.
	const share = $derived(splits.current.team ?? (width ? 1 - 356 / width : 0.7));
	function openAgent(key: string) {
		if (!agentPane || !sessions.some((s) => sessionId(s) === key)) return false;
		// The existing tab may still show a terminal or a nested conversation.
		if (key === inspectedId) revealConversation?.();
		inspectedId = key;
		selectedTab = 'agent';
		showTeam = false;
		return true;
	}
	function inspect(event: MouseEvent, key: string) {
		if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
		if (openAgent(key)) event.preventDefault();
	}
	function chooseSession(anchor: HTMLElement, active: Member[]) {
		openMenu(
			anchor,
			active.map((session) => ({
				label: sessionLabel(session),
				icon: 'icon-[lucide--git-branch]',
				onselect: () => openAgent(sessionId(session))
			}))
		);
	}
	function sessionHere(agent: Member) {
		const worktree = item && ('id' in item ? item.id : item.worktreeId);
		return sessionsOf(agent).find((s) => !s.archived && s.worktreeId === worktree) ?? agent;
	}
	function inspectMember(event: MouseEvent, key: string) {
		const agent = member(key);
		if (agent) inspect(event, sessionId(sessionHere(agent)));
	}
	const waiting = $derived(
		chat.questions?.find(({ request }) => request.open && request.blocking !== false)
	);
	let questionTarget = $state<ComponentProps<typeof TeamMessages>['questionTarget']>();
	export function revealQuestion() {
		selectedTab = 'chat';
		showTeam = false;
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
		void showTeam;
		const last = chat.posts.at(-1);
		const handoff = chat.handoffs?.at(-1);
		const question = chat.questions?.at(-1);
		if ((last || handoff || question) && atEnd)
			void tick().then(() => {
				// Leave a question in place while the person is answering it.
				if (feed && atEnd && !feed.querySelector('form:focus-within'))
					feed.scrollTop = feed.scrollHeight;
			});
	});
</script>

<svelte:head><title>{title} · Geordi</title></svelte:head>
<main class="flex h-below-bar min-w-0 flex-col overflow-hidden md:h-dvh">
	<TitleBar>
		<div class="min-w-0 flex-1">
			<WorkspaceHeading {title} {prompt} />
			<p class="truncate text-xs text-muted" title={repoName}>{repoName} · Team Chat</p>
		</div>
		<button class="quiet-action max-w-1/2 lg:hidden" onclick={() => (showTeam = !showTeam)}>
			<span class="truncate">{showTeam ? mainTitle : sideTitle}</span>
		</button>
	</TitleBar>
	{#if archiveProblems[id]}
		<div class="mx-2 mb-2 flex items-center gap-2">
			<div class="min-w-0 flex-1"><Notice>{archiveProblems[id]}</Notice></div>
			<Button variant="ghost" onclick={() => delete archiveProblems[id]}>Dismiss</Button>
		</div>
	{/if}
	<div class="mx-2 mb-2 flex min-h-0 flex-1" bind:clientWidth={width}>
		<Split
			dir="row"
			bare
			min={wide.current ? [320, 260] : [0, 0]}
			minRatio={0.5}
			fold={wide.current ? null : showTeam ? 'a' : 'b'}
			bind:ratio={() => share, (team) => (splits.current = { ...splits.current, team })}
		>
			{#snippet a()}
				<section
					aria-label="Team chat"
					class={[
						'min-h-0 min-w-0 flex-1 flex-col sheet lg:mr-1',
						showTeam ? 'hidden lg:flex' : 'flex'
					]}
				>
					<PaneTabs
						{prefix}
						{tabs}
						current={currentTab}
						onselect={(tab) => (selectedTab = tab)}
						closable={(tab) => tab !== 'chat'}
						onclose={closeTab}
					>
						{#snippet tab(key)}
							{#if key === 'chat'}
								<span class="icon-[lucide--messages-square] size-4 shrink-0"></span>Team Chat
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
								{@render agentPane(inspected, openAgent)}
							{/key}
						</div>
					{/if}
					{#if diff && item}
						<div
							class={['min-h-0 flex-1 flex-col', currentTab === 'diff' ? 'flex' : 'hidden']}
							role="tabpanel"
							id="{prefix}-panel-1"
							aria-labelledby="{prefix}-tab-1"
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
						<TeamMessages {chat} {id} {pending} {ping} {revisit} {onanswer} {questionTarget} />
					</div>
					<div
						class={[
							'mx-auto w-full max-w-3xl px-4 pb-4 md:px-6',
							currentTab === 'agent' && 'hidden'
						]}
					>
						{#if currentTab === 'diff' && waiting}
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
						<div
							role="group"
							aria-label="Team members"
							style:anchor-name="--{prefix}-row"
							class="scrollbar-none flex justify-center-safe overflow-x-auto px-2 pt-2 pb-1.5"
						>
							<TeamThoughts members={chat.members} within="{prefix}-row">
								{#snippet children(agent, trigger)}
									{@const active = sessionsOf(agent).filter(isWorking)}
									{#if active.length > 1}
										<button
											{...trigger}
											type="button"
											class="relative item w-full justify-center"
											aria-haspopup="menu"
											aria-label={agent.name + ', ' + active.length + ' active worktrees'}
											onclick={(event) => chooseSession(event.currentTarget, active)}
										>
											<TeamAvatar name={agent.name} compact desk working />
											<span
												class="absolute -top-1.5 -right-1 flex rounded-full bg-bg *:px-1.5 *:py-0"
											>
												<Badge tone="accent">{active.length}</Badge>
											</span>
										</button>
									{:else}
										{@const session = active[0] ?? sessionHere(agent)}
										<a
											{...trigger}
											class={[
												'item w-full justify-center motion-safe:transition-opacity motion-safe:duration-200',
												!active.length && 'opacity-35 hover:opacity-100 focus-visible:opacity-100'
											]}
											href={resolve(`/workspaces/[id]${activityQuery(session)}`, {
												id: session.worktreeId
											})}
											onclick={(event) => inspect(event, sessionId(session))}
											aria-label={'Open conversation with ' + agent.name}
										>
											<TeamAvatar name={agent.name} compact desk working={active.length > 0} />
										</a>
									{/if}
								{/snippet}
							</TeamThoughts>
						</div>
						<TeamComposer
							bind:this={composer}
							{id}
							{draft}
							members={chat.members}
							{leadSuggestion}
							live={sessions.some(isBusy)}
							{files}
							{paths}
							{send}
							{showComment}
							posted={() => (atEnd = true)}
						/>
					</div>
				</section>
			{/snippet}
			{#snippet b()}
				<div
					class={['min-h-0 min-w-0 flex-1 flex-col lg:ml-1', showTeam ? 'flex' : 'hidden lg:flex']}
				>
					{#snippet review()}
						{#if item}
							<TeamReview
								{chat}
								{scope}
								{repoId}
								{item}
								{work}
								{loadThread}
								{openWork}
								{openDiff}
								comparison={displayed}
								sections={groups}
								activePath={currentTab === 'diff' ? diff?.path : undefined}
								bind:changes
								bind:view={view.current}
								bind:folds={folds.current}
							/>
						{/if}
					{/snippet}
					<Split
						dir="column"
						bare
						min={[160, 112]}
						fold={!hasWork || folded === 'work' ? 'a' : folded === 'team' ? 'b' : null}
						bind:ratio={
							() => splits.current.workHeight ?? 0.6,
							(workHeight) => (splits.current = { ...splits.current, workHeight })
						}
					>
						{#snippet a()}
							{#if hasWork}
								<section
									inert={pending}
									aria-label={showingChanges ? 'Review' : 'Work'}
									class="mb-1 flex min-h-0 flex-1 flex-col sheet-quiet"
								>
									<PaneTabs
										prefix="{prefix}-work"
										tabs={item ? ['work', 'changes'] : ['work']}
										current={showingChanges ? 'changes' : 'work'}
										fold={{ folded: folded === 'work', toggle: () => toggleFold('work') }}
										onselect={(tab) => (changes = tab === 'changes')}
									>
										{#snippet tab(key)}{key === 'work' ? 'Work' : 'Changes'}{/snippet}
									</PaneTabs>
									<div
										role="tabpanel"
										id="{prefix}-work-panel-0"
										aria-labelledby="{prefix}-work-tab-0"
										class={[
											'min-h-0 flex-1 flex-col px-2 pb-2',
											showingChanges || folded === 'work' ? 'hidden' : 'flex'
										]}
									>
										<TeamWork
											{repoId}
											{loadStats}
											{watchPullActions}
											visible={!showingChanges && folded !== 'work' && (wide.current || showTeam)}
											{openWork}
											{work}
											expanded={expanded?.number}
											details={review}
										/>
									</div>
									{#if item}
										<div
											role="tabpanel"
											id="{prefix}-work-panel-1"
											aria-labelledby="{prefix}-work-tab-1"
											class={[
												'min-h-0 flex-1 flex-col',
												!showingChanges || folded === 'work' ? 'hidden' : 'flex'
											]}
										>
											{#if showingChanges}{@render review()}{/if}
										</div>
									{/if}
								</section>
							{/if}
						{/snippet}
						{#snippet b()}
							<aside
								aria-label="Team"
								class={['flex min-h-0 flex-1 flex-col sheet-quiet', hasWork && 'mt-1']}
							>
								<TeamRoster
									fold={hasWork
										? { folded: folded === 'team', toggle: () => toggleFold('team') }
										: undefined}
									{id}
									members={chat.members}
									current={currentTab === 'agent' ? inspected?.id : undefined}
									inspect={inspectMember}
								/>
							</aside>
						{/snippet}
					</Split>
				</div>
			{/snippet}
		</Split>
	</div>
</main>
