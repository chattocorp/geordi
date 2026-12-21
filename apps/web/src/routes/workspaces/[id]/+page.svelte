<script lang="ts">
	import { managementCommands } from '#lib/components/workspace/commands.ts';
	import { snoozeAndNavigate } from '#lib/components/workspace/afar.svelte.ts';
	import { getShowSnoozed } from '#lib/components/settings.svelte.ts';
	import { RETRY } from '@geordi/ui/actions';
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { untrack } from 'svelte';
	import { getPullContext, getPullFiles, getRepositoryThread } from '../../repos.remote';
	import SessionControls from '#lib/components/workspace/SessionControls.svelte';
	import TeamAgent from '#lib/components/workspace/TeamAgent.svelte';
	import ArchivedChat from '#lib/components/workspace/ArchivedChat.svelte';
	import TeamChat from '#lib/components/workspace/TeamChat.svelte';
	import { watchPullActions } from '#lib/components/workspace/review.svelte.ts';
	import {
		answerQuestion,
		restoreWorkspace,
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
		revealFile,
		composerPaths,
		say,
		replyInThread,
		stopAgent,
		stopTask,
		removeQueued,
		removeTeamMember,
		postToTeam,
		continuePull,
		archiveWork,
		archiveWorkspace,
		editScratchpad
	} from '../../workspaces.remote';
	import { persisted } from '@geordi/ui/persisted';
	import NewWorkspace from '#lib/components/workspace/NewWorkspace.svelte';
	import WorkspaceView, {
		type WorkspaceFrame
	} from '#lib/components/workspace/WorkspaceView.svelte';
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
	// The frame belongs to this browser and survives the keyed workspace view below.
	const frame = persisted<WorkspaceFrame>('geordi:frame', {
		side: 0.28,
		changes: 0.45,
		open: true,
		fold: null
	});
	// not another route's `id`, which this page sees while it is being left (see `ownParam`)
	const id = ownParam('/workspaces/[id]', () => params.id);
	const navigation = follow<Navigation>('navigation');
	const live = follow<WorkspaceLive>('workspace', () => id.current);
	// the one asked for, not for a moment the one that was on screen before
	const workspace = $derived(live.current?.id === id.current ? live.current : undefined);
	const showSnoozed = getShowSnoozed();
	const listed = $derived(navigation.current?.workspaces.find((w) => w.id === id.current));
	let team = $state<TeamChat>();
	let agent = $state<TeamAgent>();
	$effect(() => {
		if (!team || page.params.id !== id.current) return;
		const work = page.url.searchParams.get('work');
		const legacyAgent = workspace?.chat?.legacy && page.url.searchParams.get('agent');
		if (
			legacyAgent &&
			legacyAgent !== workspace?.id &&
			!workspace?.aides.some((a) => a.id === legacyAgent)
		)
			return;
		if (!legacyAgent && !work && !page.url.searchParams.has('question')) return;
		untrack(() => {
			if (legacyAgent) team?.revealLegacyAgent(legacyAgent);
			else if (work) team?.revealWork(work);
			else team?.revealQuestion();
			void goto(resolve('/workspaces/[id]', { id: id.current }), {
				shallow: true,
				replace: true,
				state: page.state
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
			/>
		{:else if workspace.chat && (workspace.chat.legacy || !page.url.searchParams.has('agent')) && !['activity', 'tab'].some( (key) => page.url.searchParams.has(key) )}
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
						navigation={{ getSource, getTurnFile, findPaths, openFolder, revealFile }}
						{controls}
						bind:this={team}
						agentMarkdown={() => agent?.markdown() ?? null}
						revealConversation={() => agent?.revealConversation()}
						scratchpad={workspace.git?.scratchpad
							? {
									text: workspace.git.scratchpad.text,
									save: (text) => editScratchpad({ workspaceId: workspace.id, text })
								}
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
													available:
														!!workspace.worktree &&
														!workspace.git?.missing &&
														!workspace.archivedAt,
													repoId: workspace.repoId,
													base: workspace.base,
													target: workspace.git?.changes?.comparisonTarget,
													pullTarget: workspace.git?.upstream?.pull?.base,
													root: workspace.worktree?.path,
													version: workspace.git?.version,
													paths: workspace.git?.changes?.files.map((file) => file.path),
													branch: workspace.git?.changes?.branch ?? workspace.worktree?.branch,
													config: workspace.git?.config ?? null,
													release: workspace.git?.release ?? null,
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
						archivePull={(pull) =>
							archiveWork({
								workspaceId: workspace.id,
								pullNumber: pull.number,
								repoId: pull.repoId
							})}
						archiveTree={(workspaceId) =>
							archiveWorkspace({ workspaceId, discard: false, stopAgents: false })}
						watchChanges={(key) => follow<WorktreeChanges>('worktreeChanges', key)}
						id={workspace.id}
						title={workspace.title}
						prompt={workspace.named ? undefined : chat.posts[0]?.text}
						repoId={workspace.repoId}
						repos={navigation.current?.repos}
						{workspace}
						retrySession={(workspaceId) =>
							say({ workspaceId, text: RETRY.prompt, action: RETRY.id })}
						onstoptask={(stopId) => stopTask({ workspaceId: workspace.id, stopId })}
						{chat}
						harnesses={chat.legacy ? [] : (navigation.current?.harnesses ?? [])}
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
		{:else}<WorkspaceView {workspace} {frame} />{/if}
	{:else if live.error}
		<Page title={live.error.status === 404 ? 'No such workspace' : 'Something went wrong'}>
			<p class="text-sm text-muted">{live.error.message}</p>
		</Page>
	{:else}
		<Page title="Workspace"><WaitingForView lost={connection.state === 'lost'} /></Page>
	{/if}
{/key}
