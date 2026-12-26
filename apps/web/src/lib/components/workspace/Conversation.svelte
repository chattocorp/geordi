<script lang="ts">
	import { workspaceReferences } from '#lib/references.svelte.ts';
	import { tick, type ComponentProps } from 'svelte';
	import { resolve } from '$app/paths';
	import ForwardedQuestions from './ForwardedQuestions.svelte';
	import MessageView, { workspaceMessages } from './MessageView.svelte';
	import type { Workspace } from '#lib/server/workspaces.ts';
	import { draft } from '#lib/drafts.svelte.ts';
	import SessionControls from './SessionControls.svelte';
	import ReplyComposer from '@geordi/ui/ReplyComposer.svelte';
	import { toBlocks, type TurnChanges } from '#lib/transcript.ts';
	import WithMessageImages from '#lib/components/WithMessageImages.svelte';
	import type { WorkspaceUpdate } from '#lib/server/views.ts';
	import {
		findFiles,
		composerPaths,
		answerQuestion,
		cancelCodexLogin,
		removeQueued,
		say,
		sendMessage,
		signInToCodex,
		stopTask,
		stopAgent
	} from '../../../routes/workspaces.remote';
	import type { CodexLogin } from '@geordi/protocol';
	import { signInStep } from '#lib/codex-login.ts';
	import { follow } from '#lib/live.svelte.ts';
	import { RETRY } from '@geordi/ui/actions';
	import { agentName } from '#lib/format.ts';
	import { problemOf } from '#lib/problem.ts';
	import Notice from '#lib/ui/Notice.svelte';
	import TurnNotice from './TurnNotice.svelte';
	import ConversationSupervisor from './ConversationSupervisor.svelte';
	import Button from '@geordi/ui/Button.svelte';
	import { whereIs, type ReviewComment } from '#lib/review.ts';
	import { commentToShow, draftComments, dropComments } from '#lib/review-draft.svelte.ts';
	import { openMenu } from '#lib/ui/menu.svelte.ts';

	/**
	 * A workspace's conversation with its agent, and the box to reply in. `senders` names
	 * the workspaces whose agents may have written here, by ID.
	 */
	let {
		workspace,
		member,
		withComposer = true,

		questionTarget,
		threadTarget,
		senders,
		autofocus = false,
		onautofocus,
		onmessagesupervisor,
		onrun,
		onopenturn,
		onopensubagent,
		onopendiff
	}: {
		workspace: Workspace &
			Pick<
				WorkspaceUpdate,
				'background' | 'suggestion' | 'sessionModel' | 'forwardedQuestions' | 'supervisor'
			>;
		member?: ComponentProps<typeof MessageView>['member'];
		threadTarget?: { input: number };
		questionTarget?: { id: string; done(): void };
		withComposer?: boolean;

		onrun?: (command: string) => void;
		onopenturn?: (changes: TurnChanges) => void;
		onopensubagent: (id: string) => void;
		/**
		 * Comments on the workspace's changes go out with the next message (FDR-023): given
		 * where its own changes are talked about, to open a commented file's diff.
		 */
		onopendiff?: (path: string, pull?: string) => void;
		senders?: Record<string, string>;
		/** Put the cursor in the reply box now (it may be in a tab that was in the background). */
		autofocus?: boolean;
		onautofocus?: () => void;
		onmessagesupervisor: (
			event: MouseEvent,
			supervisor: NonNullable<WorkspaceUpdate['supervisor']>
		) => void;
	} = $props();

	let reply = $state<HTMLElement>();
	let refocus = $state(false);
	const supervisor = $derived(workspace.supervisor);
	workspaceReferences(() => workspace.repoId);

	$effect(() => {
		if ((!autofocus && !refocus) || !reply) return;
		reply.querySelector<HTMLElement>('.cm-content')?.focus();
		refocus = false;
		onautofocus?.();
	});

	const searchFiles = $derived.by(() => {
		const workspaceId = workspace.id;
		return (query: string) => findFiles({ workspaceId, query });
	});

	const running = $derived(workspace.status === 'running');
	const blocks = $derived(toBlocks(workspace.transcript));
	// Each workspace needs its own instance of the form. What is sent comes back over the
	// page's WebSocket, so nothing on the page is reloaded after sending (SvelteKit would,
	// and the composer would stay full and disabled until that is done).
	const form = $derived.by(() => {
		const form = sendMessage.for(workspace.id);
		form.enhance(async ({ element, submit }) => {
			if (!(await submit().updates())) return;
			await tick();
			if (element.isConnected) element.reset();
		});
		return form;
	});
	// What is written and not sent yet stays, when one goes elsewhere and comes back.
	const written = draft(
		() => `reply:${workspace.id}`,
		() => form.fields.text
	);

	// The comments written on its changes, sent with the next message; taken away once sent.
	const comments = $derived(onopendiff ? draftComments(workspace.id) : []);
	let sending: ReviewComment[] = [];
	const commentsSent = () => {
		dropComments(
			workspace.id,
			sending.map((comment) => comment.id)
		);
		sending = [];
	};
	function showComments(event: MouseEvent & { currentTarget: HTMLElement }) {
		openMenu(event.currentTarget, [
			...comments.map((comment) => ({
				label: `${comment.pull ? `PR #${comment.pull}, ` : ''}${comment.path}, ${whereIs(comment.range)}`,
				icon: 'icon-[lucide--file-diff]',
				onselect: () => {
					commentToShow.id = comment.id;
					onopendiff?.(comment.path, comment.pull);
				}
			})),
			'separator',
			{
				label: 'Discard the comments',
				icon: 'icon-[lucide--trash-2]',
				tone: 'danger',
				onselect: () =>
					dropComments(
						workspace.id,
						comments.map((comment) => comment.id)
					)
			}
		]);
	}

	const codexLogin = follow<CodexLogin | null>('codexLogin');
	let retrying = $state(false);
	let retryProblem = $state<string>();
	async function retry(prompt: string) {
		if (retrying) return;
		retrying = true;
		retryProblem = undefined;
		try {
			await say({ workspaceId: workspace.id, text: prompt, action: RETRY.id });
		} catch (error) {
			retryProblem = problemOf(error, 'Could not retry this turn.');
		} finally {
			retrying = false;
		}
	}

	let messages = $state<MessageView>();
	const toLatest = () => messages?.toLatest();
</script>

{#snippet notices()}
	<TurnNotice
		name={workspace.team?.name ?? agentName[workspace.agent]}
		interrupted={workspace.interrupted}
		busy={retrying}
		signIn={signInStep(workspace.needsCodexLogin, codexLogin.current)}
		onsignin={() => signInToCodex(workspace.id)}
		oncancelsignin={cancelCodexLogin}
		onretry={retry}
	/>
	{#if retryProblem}<Notice>{retryProblem}</Notice>{/if}
{/snippet}

<div class="relative flex min-h-0 flex-1 flex-col">
	{#key workspace.id}
		<MessageView
			bind:this={messages}
			{member}
			{questionTarget}
			{threadTarget}
			showJump
			{blocks}
			withComposer={withComposer && !workspace.archivedAt}
			onstoptask={(stopId) => stopTask({ workspaceId: workspace.id, stopId })}
			{...workspaceMessages(workspace)}
			{senders}
			notices={!workspace.archivedAt &&
			workspace.lastTurn === 'failed' &&
			workspace.status === 'idle'
				? notices
				: undefined}
			{onopensubagent}
			{onrun}
			{onopenturn}
			onremove={(index, text, images) =>
				removeQueued({ workspaceId: workspace.id, index, text, images })}
			onanswer={(question, answers) =>
				answerQuestion({ workspaceId: workspace.id, question, answers })}
		/>
		{#if workspace.forwardedQuestions.length}
			<ForwardedQuestions
				requests={workspace.forwardedQuestions}
				onanswer={(workspaceId, question, answers) =>
					answerQuestion({ workspaceId, question, answers })}
			/>
		{/if}
	{/key}

	<div class="relative mx-auto flex max-h-full min-h-0 w-full max-w-5xl flex-col">
		{#if withComposer && !workspace.archivedAt}
			<!-- Saying something brings the reader back down, to where it and the answer appear. -->
			<div
				class="flex min-h-0 flex-col px-5 pb-5"
				onsubmit={() => {
					sending = comments;
					toLatest();
				}}
				onreset={commentsSent}
				bind:this={reply}
			>
				{#if supervisor}
					<ConversationSupervisor
						title={supervisor.title}
						href={resolve('/workspaces/[id]', { id: supervisor.id })}
						onmessage={(event) => onmessagesupervisor(event, supervisor)}
					/>
				{/if}
				<SessionControls {workspace}>
					{#snippet children(controls)}
						<WithMessageImages
							{form}
							bind:images={written.images}
							imageField={form.fields.images.as('hidden', '[]')}
							disabled={form.pending > 0}
							allowEmpty={comments.length > 0}
						>
							{#snippet children(imageProps, hasImages)}
								{#snippet attachments()}
									{#if comments.length}
										<input
											{...form.fields.review.as('hidden', '[]')}
											value={JSON.stringify(comments)}
										/>
										<div class="flex px-4 pt-3">
											<Button
												variant="secondary"
												icon="icon-[lucide--message-square-text]"
												onclick={showComments}
											>
												{comments.length === 1 ? '1 comment' : `${comments.length} comments`}
											</Button>
										</div>
									{/if}
									{@render imageProps.attachments()}
								{/snippet}
								<ReplyComposer
									canSteer={workspace.agent !== 'opencode'}
									bind:pills={written.pills}
									paths={(paths) => composerPaths({ workspaceId: workspace.id, paths })}
									files={searchFiles}
									{...imageProps}
									{attachments}
									focused
									disabled={form.pending > 0}
									{running}
									{...controls}
									empty={workspace.transcript.length === 0}
									sendButton={form.fields.mode.as('submit', 'steer')}
									queueButton={form.fields.mode.as('submit', 'queue')}
									onstop={() => stopAgent(workspace.id)}
									suggestion={!hasImages && !comments.length && workspace.status === 'idle'
										? workspace.suggestion
										: null}
									field={form.fields.text.as('text')}
									problems={[
										...(controls.problem ? [{ message: controls.problem }] : []),
										...(form.fields.text.issues() ?? []),
										...(form.fields.images.issues() ?? []),
										...(form.fields.review.issues() ?? [])
									].map((problem) => problem.message)}
								>
									{#snippet header()}
										<input
											{...form.fields.pills.as('hidden', '[]')}
											value={JSON.stringify(written.pills)}
										/>
										<input {...form.fields.workspaceId.as('hidden', workspace.id)} />
									{/snippet}
								</ReplyComposer>
							{/snippet}
						</WithMessageImages>
					{/snippet}
				</SessionControls>
			</div>
		{/if}
	</div>
</div>
