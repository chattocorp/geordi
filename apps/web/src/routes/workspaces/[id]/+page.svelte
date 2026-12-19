<script lang="ts">
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { untrack } from 'svelte';
	import { getPullContext, getPullFiles, getRepositoryThread } from '../../repos.remote';
	import TeamAgent from '#lib/components/workspace/TeamAgent.svelte';
	import TeamChat from '#lib/components/workspace/TeamChat.svelte';
	import { watchPullActions } from '#lib/components/workspace/review.svelte.ts';
	import {
		answerQuestion,
		approveRun,
		runTasks,
		stopJob,
		startTerminal,
		closeTerminal,
		getDiff,
		findFiles,
		composerPaths,
		replyInThread,
		stopAgent,
		stopTask,
		removeQueued,
		postToTeam,
		archiveWork,
		archiveWorkspace,
		editScratchpad
	} from '../../workspaces.remote';
	import { persisted } from '@geordi/ui/persisted';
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
	let team = $state<TeamChat>();
	let agent = $state<TeamAgent>();
	$effect(() => {
		if (!team || page.params.id !== id.current) return;
		const work = page.url.searchParams.get('work');
		if (!work && !page.url.searchParams.has('question')) return;
		untrack(() => {
			if (work) team?.revealWork(work);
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
		{#if workspace.chat && !workspace.archivedAt && !['activity', 'agent', 'tab'].some( (key) => page.url.searchParams.has(key) )}
			<TeamChat
				bind:this={team}
				revealConversation={() => agent?.revealConversation()}
				scratchpad={workspace.git?.scratchpad
					? {
							text: workspace.git.scratchpad.text,
							save: (text) => editScratchpad({ workspaceId: workspace.id, text })
						}
					: undefined}
				execution={{
					approveRun,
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
												!!workspace.worktree && !workspace.git?.missing && !workspace.archivedAt,
											branch: workspace.git?.changes?.branch ?? workspace.worktree?.branch,
											config: workspace.git?.config ?? null,
											release: workspace.git?.release ?? null,
											terminalsReady: workspace.terminalsReady,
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
				prompt={workspace.named ? undefined : workspace.chat.posts[0]?.text}
				repoId={workspace.repoId}
				repos={navigation.current?.repos}
				{workspace}
				onstoptask={(stopId) => stopTask({ workspaceId: workspace.id, stopId })}
				chat={workspace.chat}
				leadSuggestion={workspace.suggestion}
				files={(query) => findFiles({ repoId: workspace.repoId, query })}
				paths={(paths) => composerPaths({ repoId: workspace.repoId, paths })}
				threadActions={{
					send: replyInThread,
					stop: stopAgent,
					remove: removeQueued,
					files: findFiles,
					paths: composerPaths
				}}
				send={(text, mentions, extra) => postToTeam({ id: workspace.id, text, mentions, ...extra })}
			>
				{#snippet agentPane(member, inspect, target, onrun)}
					<TeamAgent bind:this={agent} {onrun} {member} {inspect} {target} />
				{/snippet}
			</TeamChat>
		{:else}<WorkspaceView {workspace} {frame} />{/if}
	{:else if live.error}
		<Page title={live.error.status === 404 ? 'No such workspace' : 'Something went wrong'}>
			<p class="text-sm text-muted">{live.error.message}</p>
		</Page>
	{:else}
		<Page title="Workspace"><WaitingForView lost={connection.state === 'lost'} /></Page>
	{/if}
{/key}
