<script lang="ts">
	import { gitRun } from '#lib/worktree-run.ts';
	import { managementCommands } from '#lib/components/workspace/commands.ts';
	import { snoozeAndNavigate } from '#lib/components/workspace/afar.svelte.ts';
	import { getShowSnoozed } from '#lib/components/settings.svelte.ts';
	import { RETRY } from '@geordi/ui/actions';
	import type { CodexLogin } from '@geordi/protocol';
	import { page } from '$app/state';
	import { afterNavigate, goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { untrack } from 'svelte';
	import { getPullContext, getPullFiles, getRepositoryThread } from '../../repos.remote';
	import SessionControls from '#lib/components/workspace/SessionControls.svelte';
	import { sessionsOf, sessionId } from '#lib/components/workspace/team-work.ts';
	import {
		readActivity,
		withActivity,
		type Activity
	} from '#lib/components/workspace/activity-location.ts';
	import TeamAgent from '#lib/components/workspace/TeamAgent.svelte';
	import ArchivedChat from '#lib/components/workspace/ArchivedChat.svelte';
	import TeamChat from '#lib/components/workspace/TeamChat.svelte';
	import { watchPullActions } from '#lib/components/workspace/review.svelte.ts';
	import {
		answerQuestion,
		restoreWorkspace,
		restoreWorktree,
		lockWorkspace,
		approveRun,
		editReleaseNote,
		listBranches,
		setBase,
		runSetup,
		runTasks,
		stopJob,
		startTerminal,
		closeTerminal,
		getDiff,
		findFiles,
		getSource,
		getTurnFile,
		findPaths,
		openFolder,
		openPage,
		openFile,
		revealFile,
		composerPaths,
		say,
		replyInThread,
		stopAgent,
		stopTask,
		signInToCodex,
		cancelCodexLogin,
		removeQueued,
		removeTeamMember,
		postToTeam,
		continuePull,
		changeTodo,
		linkIssue,
		unlinkIssue,
		dismissPull,
		editScratchpad
	} from '../../workspaces.remote';
	import { findIssues } from '#lib/references.svelte.ts';

	import { archiveWithConfirmation } from '#lib/components/workspace/archive.svelte.ts';
	import NewWorkspace from '#lib/components/workspace/NewWorkspace.svelte';
	import ConversationPage from '#lib/components/workspace/ConversationPage.svelte';
	import WaitingForView from '#lib/components/WaitingForView.svelte';
	import { connection, follow } from '#lib/live.svelte.ts';
	import { ownParam } from '#lib/route.svelte.ts';
	import type {
		Navigation,
		WorkspaceLive,
		WorktreeChanges,
		WorktreeRun
	} from '#lib/server/views.ts';
	import Page from '#lib/ui/Page.svelte';

	let { params } = $props();
	// not another route's `id`, which this page sees while it is being left (see `ownParam`)
	const id = ownParam('/workspaces/[id]', () => params.id);
	const navigation = follow<Navigation>('navigation');
	const codexLogin = follow<CodexLogin | null>('codexLogin');
	const live = follow<WorkspaceLive>('workspace', () => id.current);
	// the one asked for, not for a moment the one that was on screen before
	const workspace = $derived(live.current?.id === id.current ? live.current : undefined);
	const showSnoozed = getShowSnoozed();
	const listed = $derived(navigation.current?.workspaces.find((w) => w.id === id.current));
	let team = $state<TeamChat>();
	let agent = $state<TeamAgent>();
	$effect(() => {
		const root = workspace?.activeChatId;
		if (!root || page.params.id !== id.current) return;
		void goto(resolve(`/workspaces/[id]?agent=${encodeURIComponent(id.current)}`, { id: root }), {
			replace: true
		});
	});

	// Repeating a sidebar link is a fresh request even if only the selected tab changed.
	let repeat = $state(0);
	afterNavigate(({ from, to }) => {
		if (from?.url.href === to?.url.href) repeat++;
	});
	const location = $derived(page.shallow?.url ?? page.url);
	const activity = $derived(readActivity(location.search));
	const activitySearch = $derived(withActivity('', activity));
	// A redirect after joining can arrive before the socket delivers the new session.
	const session = $derived.by(() => {
		if (!activity || !('session' in activity)) return;
		const key = activity.session;
		return workspace?.chat?.members.flatMap(sessionsOf).find((m) => sessionId(m) === key);
	});
	const ready = $derived.by(() => {
		if (!activity || !('input' in activity)) return !!session;
		const { input } = activity;
		return !!workspace?.chat?.threads?.some((t) => t.input === input);
	});
	const readyActivity = $derived(ready ? activitySearch : '');
	const archivedActivity = $derived(!!activity?.expanded && !!session?.archived);
	// Going back takes a moment. What follows it must start from where it ends.
	let steps: Promise<unknown> = Promise.resolve();
	function step(run: () => unknown) {
		steps = steps
			.then(() => (page.params.id === id.current ? run() : undefined))
			.catch((error) => console.error(error));
	}
	function goBack(count: number) {
		return new Promise<void>((done) => {
			// SvelteKit updates the page right after the event.
			addEventListener('popstate', () => setTimeout(done), { once: true });
			setTimeout(done, 1000);
			history.go(-count);
		});
	}
	function navigateActivity(next?: Activity, replace = false) {
		step(() => {
			if (withActivity('', next) === activitySearch) return;
			const depth = page.state.overlays;
			if (!next && depth) return goBack(depth);
			let overlays: number | undefined;
			if (next && replace) overlays = depth;
			// A direct link has no chat under it to go back to.
			else if (next && (depth || !activity)) overlays = (depth ?? 0) + 1;
			return goto(
				resolve(`/workspaces/[id]${withActivity(location.search, next)}`, { id: id.current }),
				{ shallow: true, replace: replace || !next, state: { overlays } }
			);
		});
	}
	$effect(() => {
		if (!team || page.params.id !== id.current) return;
		const next = readActivity(readyActivity);
		if (next && 'session' in next && archivedActivity) {
			void goto(resolve('/workspaces/[id]', { id: next.session }), { replace: true });
			return;
		}
		const current = team;
		untrack(() => current.syncActivity(next));
	});
	$effect(() => {
		if ((!team && !agent) || page.params.id !== id.current) return;
		const question = location.searchParams.get('question');
		if (question === null) return;
		untrack(() => {
			if (team) team.revealQuestion(question ? Number(question) : undefined);
			else agent?.revealQuestion();
			void goto(resolve('/workspaces/[id]', { id: id.current }), {
				shallow: true,
				replace: true
			});
		});
	});
</script>

<!-- A workspace's windows, layout and terminal are its own: start afresh for each one. -->
{#key id.current}
	{#if workspace}
		{#if workspace.archivedAt}
			<ArchivedChat
				id={workspace.id}
				title={workspace.title}
				repo={navigation.current?.repos.find((r) => r.id === workspace.repoId)?.name}
				{workspace}
				chat={workspace.chat}
				restore={restoreWorkspace}
				bind:openThread={
					() => (activity && 'input' in activity ? activity.input : undefined),
					(input) => navigateActivity(input === undefined ? undefined : { input, expanded: false })
				}
			/>
		{:else if workspace.chat}
			{@const chat = workspace.chat}
			<SessionControls {workspace}>
				{#snippet children(controls)}
					<TeamChat
						management={managementCommands({
							locked: workspace.locked,
							snoozed: listed ? listed.snoozedUntil != null : null,
							lock: (locked) => void lockWorkspace({ workspaceId: workspace.id, locked }),
							snooze: (until) => {
								if (listed) void snoozeAndNavigate(listed, until, !showSnoozed.current);
							}
						})}
						navigation={{
							getSource,
							getTurnFile,
							findPaths,
							openFolder,
							openPage,
							openFile,
							revealFile
						}}
						{controls}
						bind:this={team}
						{navigateActivity}
						workSearch={withActivity(location.search)}
						workRequest={repeat}
						navigateChanges={(tree) => {
							const query = tree ? (`?changes=${encodeURIComponent(tree)}` as const) : '';
							step(() =>
								goto(resolve(`/workspaces/[id]${query}`, { id: id.current }), {
									shallow: true,
									replace: !tree
								})
							);
						}}
						agentMarkdown={() => agent?.markdown() ?? null}
						agentAsks={(session, question) => agent?.asks(session, question) ?? false}
						agentNested={() => agent?.nested() ?? false}
						revealConversation={() => agent?.revealConversation()}
						scratchpad={workspace.git?.scratchpad
							? {
									text: workspace.git.scratchpad.text,
									save: (text, expected) =>
										editScratchpad({ workspaceId: workspace.id, text, expected })
								}
							: undefined}
						restoreTree={connection.state === 'connected' && navigation.current?.harnesses
							? restoreWorktree
							: undefined}
						execution={{
							watchSessions: (key) => follow<WorkspaceLive>('workspace', key),
							listBranches,
							setBase,
							approveRun,
							editReleaseNote,
							runSetup,
							runTasks,
							stopJob,
							startTerminal,
							closeTerminal,
							watch: (key) =>
								key === workspace.id
									? {
											get current() {
												return {
													...(workspace.worktree &&
														workspace.git?.missing && { missing: true as const }),
													available:
														!!workspace.worktree &&
														!workspace.git?.missing &&
														!workspace.archivedAt,
													repoId: workspace.repoId,
													base: workspace.base,
													...gitRun(workspace.git),
													root: workspace.worktree?.path,
													branch: workspace.git?.changes?.branch ?? workspace.worktree?.branch,
													config: workspace.git?.config ?? null,
													terminalsReady: workspace.terminalsReady,
													skippedSetup: workspace.skippedSetup,
													terminals: workspace.terminals,
													startingJobs: workspace.startingJobs,
													finished: workspace.finished
												};
											}
										}
									: follow<WorktreeRun>('worktreeRun', () => key)
						}}
						onanswer={(workspaceId, question, answers) =>
							answerQuestion({ workspaceId, question, answers })}
						loadPull={getPullFiles}
						loadContext={getPullContext}
						loadThread={getRepositoryThread}
						sections={workspace.git?.config?.sections}
						loadDiff={getDiff}
						{watchPullActions}
						continuePull={(target) => continuePull({ workspaceId: workspace.id, ...target })}
						saveTodo={(change) => changeTodo({ workspaceId: workspace.id, change })}
						issueLinks={{
							find: findIssues(workspace.repoId),
							link: (url) => linkIssue({ workspaceId: workspace.id, url }),
							unlink: (url) => unlinkIssue({ workspaceId: workspace.id, url })
						}}
						dismissPull={({ number: pullNumber, repoId }) =>
							dismissPull({ workspaceId: workspace.id, pullNumber, repoId })}
						archiveTree={(workspaceId) =>
							archiveWithConfirmation(
								workspaceId,
								chat.members.flatMap(sessionsOf).find((member) => sessionId(member) === workspaceId)
									?.title ??
									workspace?.title ??
									'Worktree'
							)}
						watchChanges={(key) => follow<WorktreeChanges>('worktreeChanges', key)}
						id={workspace.id}
						title={workspace.title}
						prompt={workspace.named ? undefined : chat.posts[0]?.text}
						repoId={workspace.repoId}
						repos={navigation.current?.repos}
						{workspace}
						retrySession={(workspaceId, prompt) =>
							say({ workspaceId, text: prompt, action: RETRY.id })}
						codexLogin={{
							get current() {
								return codexLogin.current;
							},
							start: signInToCodex,
							cancel: cancelCodexLogin
						}}
						onstoptask={(stopId) => stopTask({ workspaceId: workspace.id, stopId })}
						{chat}
						harnesses={navigation.current?.harnesses ?? []}
						removeMember={chat.legacy
							? undefined
							: (member) => removeTeamMember({ id: workspace.id, member })}
						leadSuggestion={workspace.suggestion}
						files={(query) => findFiles({ workspaceId: workspace.id, query })}
						paths={(paths) => composerPaths({ workspaceId: workspace.id, paths })}
						threadActions={{
							send: replyInThread,
							stop: stopAgent,
							remove: removeQueued,
							files: findFiles,
							paths: composerPaths
						}}
						send={(text, mentions, extra) =>
							postToTeam({ id: workspace.id, text, mentions, ...extra })}
					>
						{#snippet alongside()}
							<NewWorkspace
								repos={[
									{
										id: workspace.repoId,
										name:
											navigation.current?.repos.find((r) => r.id === workspace.repoId)?.name ??
											workspace.repoId
									}
								]}
								alongside={workspace.id}
								focused
							/>
						{/snippet}
						{#snippet agentPane(member, inspect, target, onrun)}
							<TeamAgent bind:this={agent} {onrun} {member} {inspect} {target} />
						{/snippet}
					</TeamChat>
				{/snippet}
			</SessionControls>
		{:else if workspace.activeChatId}
			<Page title={workspace.title}><WaitingForView lost={connection.state === 'lost'} /></Page>
		{:else}
			<ConversationPage
				title={workspace.title}
				repo={navigation.current?.repos.find((r) => r.id === workspace.repoId)?.name}
				subtitle={workspace.team?.name ?? 'Conversation'}
				usage={workspace.tokenUsage}
				label="Conversation tokens"
			>
				<TeamAgent bind:this={agent} standalone={workspace} />
			</ConversationPage>
		{/if}
	{:else if live.error}
		<Page title={live.error.status === 404 ? 'No such workspace' : 'Something went wrong'}>
			<p class="text-sm text-muted">{live.error.message}</p>
		</Page>
	{:else}
		<Page title="Workspace"><WaitingForView lost={connection.state === 'lost'} /></Page>
	{/if}
{/key}
