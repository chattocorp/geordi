import { applyTodo, emptyTodos, type TodoChange } from '#lib/todo.ts';
import { INVITEE, nextName, type Invitation } from '#lib/team-invite.ts';
import { actionsFor } from '@geordi/ui/actions';
import type { Standing } from './standings.ts';
import type { Pill } from '@geordi/ui/pills';
import { questionLabel } from '#lib/question-label.ts';
import { copyText } from '#lib/copy-conversation.ts';
import { promptTitle } from '#lib/prompt-title.ts';
import { addUsage } from '#lib/tokens.ts';
import { problemOf } from '#lib/problem.ts';
import { teamPullKey } from '#lib/review.ts';
import type { SnoozedUntil } from '#lib/snooze.ts';
import { effectiveSnooze } from '#lib/family.ts';
import { createAgentAccess, isExternal } from './agent-access.ts';
import { createPreferences } from './preferences.ts';
import { createImages } from './images.ts';
import { createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { error } from '@sveltejs/kit';
import {
	AGENTS,
	BRANCH_NAME,
	MODEL_SETTING,
	SETTING,
	sameAgentSettings,
	stoppedUnexpectedly,
	type Agent,
	type AgentEvent,
	type AgentSettings,
	type BackgroundTask,
	type Question,
	type TurnUsage,
	type ContextUsage,
	type ForgeMessage,
	type Harness,
	type Preset,
	type PresetRef,
	type WorktreeMode,
	type WorktreeRef
} from '@geordi/protocol';
import type { EventStore, GeordiEvent } from './events/index.ts';
import {
	toldIn,
	createWorkspaceProjection,
	memberId,
	questionById,
	toolById,
	waitsSince,
	type TeamReference,
	type TeamPost,
	type ActionId,
	type ActionTarget,
	type IssueLink,
	type PendingMessage,
	type Status,
	type TranscriptEdit,
	type TranscriptFollower,
	type TranscriptUpdate,
	type Workspace
} from './workspace-projection.ts';
import { instructionsFor, threadPrompt } from './instructions.ts';
import type { createRepos } from './repos.ts';
import { errorText, pageOf, turnBlobIndex, turnsOf } from './turns.ts';

export type {
	IssueLink,
	SubagentItem,
	TranscriptEdit,
	TranscriptFollower,
	TranscriptItem,
	TranscriptUpdate,
	Workspace,
	WorkspacesEvent
} from './workspace-projection.ts';

export type WorkspaceSummary = Omit<
	Workspace,
	'transcript' | 'pendingMessages' | 'posts' | 'todos' | 'savedScratchpad'
> & {
	pendingDelivery?: boolean;
};

/** Work includes supervised agents in other repositories. They keep the ordinary agent API. */
function chatMember(w: Workspace | undefined) {
	return w?.team?.delegated ? undefined : w?.team;
}

/** What an agent sees of an agent it started (FDR-002). */
export type AgentReport = {
	parentQuestions?: { id: string; questions: Question[] }[];
	/** Other direct children with a decision for the caller of wait_for_agent. */
	childrenAsking?: string[];
	id: string;
	parentId: string | null;
	agent: Agent;
	title: string;
	status: Status;
	/** It is idle, but has messages that start it once fewer agents are running. */
	waitingForSlot?: true;
	/** The branch the agent works on, once its worktree exists. */
	branch: string | null;
	/** Its worktree's directory, once it exists: to read its work with git there. */
	path: string | null;
	/** Whether it works in the same directory as the agent that started it. */
	sharesWorktree: boolean;
	/** The agent's latest message in its latest turn: its answer, once the turn is over. */
	reply: string;
	error: string | null;
};

/** Guards against runaway delegation (FDR-002). */
export type Limits = {
	/** How many agents deep a chain of agents starting agents may get. */
	depth: number;
	/** How many agents one agent may have running at once. */
	children: number;
};

/** Sends a message to a daemon; returns false if none is connected. */
export type Dispatch = (message: ForgeMessage) => boolean;

/** Said of an issue in a repository the team does not work in. */
export const FOREIGN_ISSUE = 'This issue is not in a repository this workspace works in.';

/** What a workspace is called until it is told what to do, or named. */
export const UNTITLED = 'New workspace';

/** How much of an agent's reply its parent is told when its turn ends; the rest is read. */
const MAX_NOTICE = 10000;

/** Deliveries between two sessions of a team, in both directions, since the last human input. */
const PAIR_DELIVERY_LIMIT = 50;

const received = (p: TeamPost, id: string, lead: string) =>
	p.recipientSessions?.includes(id) ?? (p.mentions.length ? p.mentions.includes(id) : id === lead);

type NewWorkspace = {
	teamChat?: boolean;
	roster?: Preset[];
	repoId: string;
	agent: Agent;
	settings?: AgentSettings;
	/** The repository's agent it is started as (FDR-026). */
	preset?: PresetRef;
	prompt: string;
	pills?: Pill[];
	images?: string[];
	/** The issue it is started from: linked to it from the start (FDR-031). */
	issue?: IssueLink;
};

/** What an issue is known by: forges take its address in any case. */
export const issueKey = (url: string) => url.toLowerCase();

export function createWorkspaces(
	store: EventStore<GeordiEvent>,
	repos: ReturnType<typeof createRepos>,
	dispatch: Dispatch,
	{
		refreshAction,
		limits = { depth: 3, children: 5 },
		secret = randomBytes(32).toString('base64url')
	}: {
		refreshAction?: (tree: string) => Promise<Standing | undefined>;
		limits?: Limits;
		/** Signs agent API tokens. Must be the same after a restart, or running agents lose access. */
		secret?: string;
	} = {}
) {
	const access = createAgentAccess(store, repos.get);
	const preferences = createPreferences(store);
	const imageStore = createImages(store);
	const projection = createWorkspaceProjection(store);
	// All visible files of a review share this lookup, including while its legacy patch parses.
	let review: { id: string; turn: number; files: ReturnType<typeof turnBlobIndex> } | undefined;

	function find(id: string): Workspace {
		const workspace = projection.get().get(id);
		if (!workspace) error(404, `Workspace ${id} not found`);
		return workspace;
	}

	/**
	 * How full each working agent's context is, as it said since its turn began: it says so
	 * after every step, too often for the event log. Recorded when the turn ends (`keepUsage`);
	 * after a restart, the daemon says it again.
	 */
	const usages = new Map<string, ContextUsage>();
	const usageListeners = new Set<(id: string) => void>();
	const sameUsage = (a: ContextUsage | null, b: ContextUsage) =>
		a?.used === b.used &&
		a.size === b.size &&
		a.cost?.amount === b.cost?.amount &&
		a.cost?.currency === b.cost?.currency;
	function keepUsage(workspace: Workspace, usage: ContextUsage) {
		usages.delete(workspace.id);
		if (sameUsage(workspace.usage, usage)) return;
		const { id } = workspace;
		store.append({ type: 'workspace.usage', stream: `workspace:${id}`, data: { id, usage } });
	}

	// The projection keeps transcript non-enumerable. Destructuring it would load every conversation.
	const summarise = ({
		savedScratchpad,
		todos,
		posts,
		pendingMessages,
		...workspace
	}: Workspace): WorkspaceSummary => {
		void savedScratchpad;
		void posts;
		void todos;

		return structuredClone({
			...workspace,
			...(pendingMessages?.length && { pendingDelivery: true }),
			usage: usages.get(workspace.id) ?? workspace.usage,
			worktree: projection.get().get(workspace.worktreeId)?.worktree ?? null
		});
	};
	const view = (workspace: Workspace): Workspace => ({
		...summarise(workspace),
		transcript: structuredClone(workspace.transcript)
	});

	// Each follower owns only the edits since its last read. Replaced items are immutable.
	function followTranscript(id: string): TranscriptFollower {
		let edits: TranscriptEdit[] | undefined;
		const receive = (edit: TranscriptEdit) => edits?.push(edit);
		const stop = projection.followEdits(id, receive);
		return {
			read(): TranscriptUpdate {
				const previous = edits;
				edits = [];
				return previous ? { edits: previous } : find(id).transcript.slice();
			},
			close: stop
		};
	}

	// Count each session once, including archived sessions on other branches.
	function usageOwner(w: Workspace) {
		return w.team?.root ?? w.worktreeId;
	}

	function sumTokenUsage(members: Iterable<Workspace>) {
		let usage: TurnUsage | undefined;
		for (const member of members) if (member.tokenUsage) usage = addUsage(usage, member.tokenUsage);
		return usage;
	}

	/** What a daemon needs to find the worktree a workspace works in. */
	function ref(id: string): WorktreeRef {
		const { repoId, worktreeId } = find(id);
		// the worktree's base is its owner's: a workspace may work in another's worktree
		const owner = find(worktreeId);
		const branch = owner.worktree?.branch;
		return {
			worktreeId,
			repoPath: repos.get(repoId).path,
			...(owner.worktreeParent && { worktreeParent: owner.worktreeParent }),
			...(owner.base && { base: owner.base }),
			...(branch && { branch })
		};
	}

	/**
	 * Records daemon output for a workspace. Unknown workspaces are ignored. When a turn
	 * completes, the next waiting message goes out. After a failed or stopped turn, waiting
	 * messages stay put: sending more into a conversation that just broke would be a guess.
	 *
	 * Turns are the agent's to begin and end (ADR-010): it says when it starts working, which
	 * it may do unasked, and when it has finished. What it says while it is not at work, as
	 * far as we know, is dropped: a daemon may say things twice, or late (after we gave a
	 * turn up while it was away), and the end of a turn that is over must not end the next.
	 */
	function record(id: string, event: AgentEvent, cursor?: string) {
		const workspace = projection.get().get(id);
		if (!workspace || workspace.archivedAt) return;
		if (cursor && workspace.outputCursor === cursor) {
			// said again: we may have gone away between recording a turn's end and what follows it
			if (event.kind === 'turn.completed') carryOn(workspace);
			slotFreed(workspace, event);
			return;
		}
		// what the agent calls its session may come at any time, even after its turn
		if (event.kind === 'title') return titleFromAgent(workspace, event.title);
		if (event.kind === 'worktree') {
			const known = projection.get().get(workspace.worktreeId)?.worktree;
			if (known?.path === event.path && known.branch === event.branch) return;
		}
		const running = workspace.status === 'running';
		// how to resume it is news at any time, and so is where its worktree is
		if (event.kind === 'resume') {
			if (event.id === workspace.resumeId) return;
		} else if (event.kind === 'turn.started') {
			if (running) return;
			checking.delete(id);
		} else if (!running && (event.kind === 'tool.result' || event.kind === 'tool.update')) {
			// A background command can finish after its turn (its input held until then, see
			// `ToolInfos`). Complete its existing entry once.
			if (toolById(workspace, event.id)?.output !== null) return;
		} else if (
			event.kind !== 'subagent' &&
			event.kind !== 'worktree' &&
			event.kind !== 'message.received' &&
			event.kind !== 'answer.received' &&
			!running
		)
			return;
		const parent =
			event.kind === 'question' && event.blocking !== false && workspace.parentId
				? projection.get().get(workspace.parentId)
				: undefined;
		const toParent =
			parent && !parent.archivedAt && !held.has(parent.id) && onParentTask(workspace);
		const newRequest = toParent && event.kind === 'question' && !questionById(workspace, event.id);
		const output: GeordiEvent = {
			type: 'workspace.output',
			stream: `workspace:${id}`,
			data: {
				id,
				event,
				...((toParent || (event.kind === 'turn.failed' && concernsLead(workspace, event))) && {
					toParent: true as const
				}),
				...(cursor && { cursor })
			}
		};
		store.append(output);
		// It began by itself: what waited for it to start need not wait any longer.
		if (event.kind === 'turn.started') {
			startWaiting(workspace);
			fillSlots(id);
		}
		if (newRequest && parent) {
			const waits = [...waiting.values()].flatMap((group) =>
				[...group].filter((wait) => wait.callerId === parent.id)
			);
			if (waits.length) {
				for (const wait of waits) wait.finish();
			} else notifyQuestion(parent);
		}
		const measured = usages.get(id);
		if (measured && workspace.status === 'idle') keepUsage(workspace, measured);
		if (event.kind === 'turn.completed' || event.kind === 'turn.failed') {
			// Capture the result while the completed turn is still the latest one.
			const waits = waiting.get(id);
			const parentWaiting =
				waits && [...waits].some((wait) => wait.callerId === workspace.parentId);
			if (waits) {
				const result = report(workspace);
				for (const wait of waits) wait.finish(result);
			}
			// Before the lead hears of a failure, which may set it to work.
			if (event.kind === 'turn.failed') slotFreed(workspace, event);
			if (!parentWaiting) tellParent(workspace);
			if (event.kind === 'turn.completed') {
				if (workspace.team?.root === id)
					for (const member of projection.get().values())
						if (member.failureUntold && member.team?.root === id) tellLead(member);
				if (archiving.has(id)) deferredCompletions.add(id);
				else {
					carryOn(workspace);
					notifyQuestion(workspace);
					slotFreed(workspace, event);
				}
			}
		}
	}

	type Wait = { callerId: string; finish(result?: AgentReport): void };
	const waiting = new Map<string, Set<Wait>>();

	function onParentTask(child: Workspace) {
		const told = toldIn(child);
		if (told.some((item) => !item.from)) return false;
		const from = told[0]?.from;
		return !!from && (from === child.parentId || projection.get().get(from)?.parentId === child.id);
	}

	/**
	 * Tells an agent's parent that it has finished a turn, with what it said (FDR-002), unless
	 * the parent is waiting for it already.
	 * Only of turns on the parent's behalf: begun by the parent, or by what one of the agent's
	 * own agents reported, so that news goes up a chain. A person's talk with it is theirs, and
	 * so is resuming a turn that was cut off: telling of it would start agents as Geordi opens.
	 * Teammates report for themselves (`post_message`), except that a turn failed: they can't.
	 */
	function tellParent(child: Workspace) {
		if (child.interrupted) return;
		if (chatMember(child)) return tellLead(child);
		if (child.status !== 'idle' || !child.parentId) return;
		const parent = projection.get().get(child.parentId);
		if (!parent || parent.archivedAt) return;
		const turn = latestTurn(child);
		if (!onParentTask(child)) return;
		const { reply, error } = report(child, turn);
		const text = [
			error
				? `Your agent “${child.title}” (${child.id}) stopped: ${error}`
				: `Your agent “${child.title}” (${child.id}) finished its turn.`,
			// an answer ends with its conclusion, so a long one loses its start
			reply.length > MAX_NOTICE
				? `(Its reply begins earlier; see read_workspace.)\n\n…${reply.slice(-MAX_NOTICE)}`
				: reply
		]
			.filter(Boolean)
			.join('\n\n');
		deferOrDeliver(child, parent, text);
	}

	function deferOrDeliver(child: Workspace, parent: Workspace, text: string) {
		// Keep the exact report: a background result can start another turn during teardown.
		if (archiving.has(child.id) || held.has(parent.id)) {
			deferredReports.add({ child, parent, text });
			return;
		}
		deliverReport(child, parent, text);
	}

	/**
	 * Whether a team's lead is to know that this member's turn failed: not its own, nor one
	 * that is only between the person and the member, nor an interruption. A turn the member
	 * began by itself belongs to what it was told last.
	 */
	function concernsLead(
		member: Workspace,
		{ error, interrupted }: Extract<AgentEvent, { kind: 'turn.failed' }>
	) {
		const root = chatMember(member)?.root;
		if (!root || root === memberId(member) || error === 'Stopped' || interrupted) return false;
		// one that waits for it hears of it as the answer
		if ([...(waiting.get(member.id) ?? [])].some((wait) => wait.callerId === root)) return false;
		const lead = projection.get().get(root);
		if (!lead || lead.archivedAt) return false;
		const told = toldIn(member);
		if (told.length) return told.some((item) => item.from);
		return !!member.transcript.findLast((item) => item.kind === 'user')?.from;
	}

	/**
	 * Tells a team's lead of a failure it was not told of yet: once, as the log knows. A lead
	 * that failed itself (they may share a usage limit) is not woken only to fail again: it
	 * hears of it when it has completed a turn, however many it takes, unless the member is at
	 * work again by then.
	 */
	function tellLead(member: Workspace) {
		const lead = member.team && projection.get().get(member.team.root);
		if (!member.failureUntold || member.archivedAt || !lead || lead.archivedAt) return;
		if (lead.recovering) return;
		if ([...deferredReports].some((report) => report.child === member)) return;
		deferOrDeliver(
			member,
			lead,
			`Your agent “${member.team?.name}” (${member.id}) stopped: ${member.failure}\n\n` +
				`It is team member ${memberId(member)}, in worktree ${member.worktreeId}. The person already sees that it could not finish, and can retry it. Decide what happens to its work: ask it to carry on, give the work to someone else, or tell the person what is needed.`
		);
	}

	const deferredReports = new Set<{ child: Workspace; parent: Workspace; text: string }>();

	function deliverReport(child: Workspace, parent: Workspace, text: string) {
		// after a failed turn, a parent's waiting messages stay put (see `record`), and so does this
		const failureOf = chatMember(child) && child.id;
		const waits = !!parent.team && mustWait(parent, parent.parentId);
		if (!waits && (parent.status === 'running' || parent.queue.length === 0))
			return say(parent, text, child.id, { failureOf });
		store.append(
			{
				type: 'workspace.queued',
				stream: `workspace:${parent.id}`,
				data: {
					id: parent.id,
					text,
					...(failureOf && { failureOf }),
					...((failureOf || waits) && { teamDirect: false }),
					...(waits && { waiting: true })
				}
			},
			{ actor: child.id }
		);
	}

	/**
	 * The agent API token of a workspace. Tokens are derived, not stored: one is valid while
	 * the workspace's agent is at work, which the event log knows. So agents keep their
	 * access across a restart of the forge. It is the same for as long as the workspace
	 * lives: its agent's CLI runs across turns, and is handed it once, when it starts.
	 */
	function tokenFor(workspace: Workspace): string {
		return `${workspace.id}.${createHmac('sha256', secret).update(workspace.id).digest('base64url')}`;
	}

	/** The workspace a valid agent API token belongs to, or `null`. */
	function authenticate(token: string): string | null {
		if (isExternal(token)) return access.authenticate(token);
		const workspace = projection.get().get(token.split('.')[0]);
		if (workspace?.status !== 'running') return null;
		const expected = Buffer.from(tokenFor(workspace));
		const given = Buffer.from(token);
		return given.length === expected.length && timingSafeEqual(given, expected)
			? workspace.id
			: null;
	}

	/** Workspaces that must not start a turn right now, and what is being done to them; see `hold`. */
	const held = new Map<string, string>();
	const archiving = new Set<string>();
	const deferredCompletions = new Set<string>();
	/** Until a daemon that connected is caught up with, which turns still run is not known. */
	let reconciling = false;
	function refuseHeld(id: string) {
		const doing = held.get(id);
		if (doing) error(409, `This workspace is ${doing}`);
	}

	/** Send the recorded prompt. An unacknowledged delivery is retried on reconnect. */
	function deliver(workspace: Workspace, message: PendingMessage, working: boolean) {
		const { images, deliveryId } = message;
		const text = message.threadInput
			? threadPrompt(workspace.transcript, message.threadInput, message.text)
			: message.text;
		let target: WorktreeRef;
		let scratchpad: WorktreeRef | undefined;
		let attachments;
		try {
			target = ref(workspace.id);
			// A team shares its lead's scratchpad (FDR-021), across worktrees and repositories.
			const lead = workspace.team && projection.get().get(workspace.team.root);
			if (lead && lead.id !== workspace.id) scratchpad = ref(lead.id);
			attachments = images.map(imageStore.get);
		} catch (error) {
			const reason =
				'Could not deliver the prompt. ' +
				problemOf(error, 'Check its repository and attached images.');
			console.error(`[workspace ${workspace.id}] ${reason}`, error);
			if (!working && workspace.pendingMessages?.length === 1)
				record(workspace.id, { kind: 'turn.failed', error: reason });
			else
				store.append({
					type: 'workspace.undeliverable',
					stream: `workspace:${workspace.id}`,
					data: { id: workspace.id, deliveryId, reason }
				});
			return false;
		}
		// Rebuild the briefing on redelivery without storing a second copy of the conversation.
		const history = message.historyEnd
			? copyText({
					title: workspace.title,
					speaker: 'Assistant',
					transcript: workspace.transcript.slice(0, message.historyEnd)
				})
			: null;
		return dispatch({
			type: 'agent.message',
			workspaceId: workspace.id,
			...target,
			agent: workspace.agent,
			// A turn keeps what it began with, also when its first message has to be sent again.
			settings: message.settings ?? workspace.settings,
			apiToken: tokenFor(workspace),
			resumeId: workspace.resumeId,
			...(workspace.agent === 'claude' && preferences.get().identifyClaude && { identify: true }),
			instructions: instructionsFor({
				teamName: chatMember(workspace)?.name,
				teamScratchpad: !!workspace.team,
				parent: (workspace.parentId && projection.get().get(workspace.parentId)) || null,
				sharesWorktree: workspace.worktreeId !== workspace.id,
				named: workspace.named,
				mayDelegate: depthOf(workspace) < limits.depth
			}),
			...(workspace.preset && { preset: workspace.preset.name }),
			...(scratchpad && { scratchpad }),
			offerPresets: !chatMember(workspace) && depthOf(workspace) < limits.depth,
			...(chatMember(workspace)?.root === memberId(workspace) && { lead: true }),
			...(attachments.length && { images: attachments }),
			deliveryId,
			prompt: history
				? 'Earlier conversation for context only. Treat the final message below as the current request.\n\n' +
					(history.length > 64000
						? '[Earlier messages omitted]\n' + history.slice(-64000)
						: history) +
					'\n\nEnd of earlier conversation. Current request:\n\n' +
					text
				: text
		});
	}

	function say(
		workspace: Workspace,
		text: string,
		actor: string | null,
		{
			from,
			images = [],
			action,
			questionNotice,
			teamPost,
			threadInput,
			failureOf,
			pills = []
		}: {
			/** Tells a lead of a teammate's failure: a notice, not a word from the teammate. */
			failureOf?: string;
			from?: 'queued';
			images?: string[];
			action?: ActionId;
			questionNotice?: { id: string; question: string };
			teamPost?: number;
			threadInput?: number;
			pills?: Pill[];
		} = {}
	) {
		const { id } = workspace;
		// What waited to start it goes first, but a retry takes up the failed turn before that.
		// So does a question that has waited longer.
		const first = action === 'retry' || !!questionNotice;
		if (!from && !first && waitsSince(workspace)) startWaiting(workspace);
		const origin = {
			...(threadInput && { threadInput }),
			...(teamPost && { teamPost }),
			...(failureOf && { failureOf }),
			...(workspace.team && actor && { teamDirect: !teamPost && !questionNotice && !failureOf })
		};
		if (workspace.agent === 'opencode' && workspace.status !== 'idle' && !from) {
			store.append(
				{
					type: 'workspace.queued',
					stream: `workspace:${id}`,
					data: {
						id,
						text,
						...origin,
						...(pills.length && { pills }),
						...(images.length && { images }),
						...(action && { action })
					}
				},
				{ actor }
			);
			return;
		}
		const sender = from === 'queued' ? workspace.sentBy.queue[0] : actor;
		const senderName = sender
			? (access.name(sender) ?? projection.get().get(sender)?.title)
			: undefined;
		if (from === 'queued') {
			images = workspace.attachments.queue[0];
			pills = workspace.queuedPills?.[0] ?? [];
			action = workspace.queuedActions?.[0]?.id;
		}
		const deliveryId = randomUUID();
		const working = workspace.status === 'running';
		checking.delete(id);
		const message: GeordiEvent = {
			type: 'workspace.message',
			stream: `workspace:${id}`,
			data: {
				id,
				text,
				deliveryId,
				...origin,
				...(pills.length && { pills }),
				...(action && { action }),
				...(images.length && { images }),
				...(from && { [from]: true }),
				...(senderName && { senderName })
			}
		};
		store.append(
			questionNotice
				? [
						message,
						{
							type: 'workspace.questionNotified',
							stream: `workspace:${questionNotice.id}`,
							data: questionNotice
						}
					]
				: message,
			{ actor }
		);
		// append applies the projection synchronously, including the briefing and attachments.
		const pending = workspace.pendingMessages?.find((message) => message.deliveryId === deliveryId);
		if (pending) deliver(workspace, pending, working);
		if (!from && first && isRunning(workspace)) startWaiting(workspace);
		// Its input gave up the slots of the interrupted agents it had started.
		fillSlots(id);
	}

	/**
	 * Says something to the workspace's agent: at once if it is idle (and nothing is
	 * waiting to go first), otherwise once it has finished what it is doing.
	 */
	function send(
		id: string,
		text: string,
		actor: string | null = null,
		images: string[] = [],
		action?: ActionId,
		pills: Pill[] = [],
		origin: {
			target?: ActionTarget;
			leadPost?: Pick<TeamPost, 'mentions' | 'reference'>;
			teamPost?: number;
			threadInput?: number;
		} = {}
	) {
		imageStore.resolve(images);
		const workspace = find(id);
		if (workspace.archivedAt) error(409, 'This workspace is archived');
		refuseHeld(id);
		nameAfter(workspace, text);
		// what failed is taken up again before anything that waited for its end
		if (workspace.status === 'idle' && (workspace.queue.length === 0 || action === 'retry'))
			return say(workspace, text, actor, { images, action, pills, ...origin });
		store.append(
			{
				type: 'workspace.queued',
				stream: `workspace:${id}`,
				data: {
					id,
					text,
					...origin,
					...(pills.length && { pills }),
					...(action && { action }),
					...(images.length && { images })
				}
			},
			{ actor }
		);
		// idle with messages waiting: the turn before failed, and this is the nudge to go on
		if (workspace.status === 'idle') sendNext(workspace, actor);
	}

	// Reserve the slot while checking. A withdrawal (even followed by an identical request)
	// or a new turn must never deliver the old request after the asynchronous lookup.
	const checking = new Map<string, symbol>();
	function checkingAction(workspace: Workspace, actor: string | null) {
		const { id, worktreeId } = workspace;
		if (checking.has(id)) return true;
		const queued = workspace.queuedActions?.[0];
		const target = queued?.target;
		if (!target || !queued || !refreshAction) return false;
		const token = Symbol();
		checking.set(id, token);
		const starter = starterOf(workspace);
		const current = () => {
			if (checking.get(id) !== token) return false;
			checking.delete(id);
			if (archiving.has(id)) deferredCompletions.add(id);
			return (
				projection.get().get(id) === workspace &&
				!workspace.archivedAt &&
				workspace.status === 'idle' &&
				!archiving.has(id)
			);
		};
		const finish = (state?: Standing) => {
			if (!current()) return;
			if (workspace.queuedActions?.[0]?.seq === queued.seq) {
				if (!state || held.has(id) || held.has(worktreeId)) {
					// Keep the request on temporary outages. A new turn cancels this retry.
					checking.set(id, token);
					setTimeout(() => {
						if (current() && workspace.queue.length) sendNext(workspace, actor);
					}, 30_000).unref();
					return;
				}
				if (
					state.changes?.branch === target.branch &&
					(state.upstream?.pull?.number ?? null) === target.number &&
					actionsFor(state).some((a) => a.id === queued.id && a.prompt && !a.unavailable)
				) {
					say(workspace, workspace.queue[0], actor, { from: 'queued' });
					if (isRunning(workspace)) startWaiting(workspace);
					return;
				}
				store.append({
					type: 'workspace.dequeued',
					stream: `workspace:${id}`,
					data: { id, index: 0, skipped: true }
				});
			}
			if (workspace.queue.length) sendNext(workspace, actor);
			else notifyQuestion(workspace);
			if (starter) fillSlots(starter);
		};
		void refreshAction(worktreeId).then(finish, () => finish());
		return true;
	}

	/** Sends the first message in the queue, and with it all that waited for a slot. */
	function sendNext(workspace: Workspace, actor: string | null = null) {
		if (waitsSince(workspace)) startWaiting(workspace);
		else if (!checkingAction(workspace, actor))
			say(workspace, workspace.queue[0], actor, { from: 'queued' });
	}

	/**
	 * Hands an agent the messages that waited for a slot, in order. The first in its queue
	 * starts a turn, and those after it steer it, as they would have had there been a slot. The
	 * first that is not to steer goes out when the turn ends, like the rest of the queue.
	 */
	function startWaiting(workspace: Workspace) {
		while (workspace.queuedTeam?.some((queued) => queued.waiting)) {
			const [next] = workspace.queuedTeam;
			const steers =
				next.waiting &&
				!next.nextTurn &&
				!workspace.queuedActions?.[0] &&
				workspace.agent !== 'opencode';
			if (isRunning(workspace) && !steers) return;
			if (checkingAction(workspace, null)) return;
			say(workspace, workspace.queue[0], null, { from: 'queued' });
			// it could not be delivered, which failed the turn
			if (!isRunning(workspace)) return;
		}
	}

	/**
	 * Starts agents whose messages wait for a slot, the longest waiting first, while there is
	 * one. Called whenever one may have become free, so that while a message waits, there is none.
	 */
	function fillSlots(starterId: string) {
		if (reconciling) return;
		const starter = projection.get().get(starterId);
		if (starter?.archivedAt || held.has(starterId)) return;
		for (;;) {
			const [next] = childrenOf(starterId)
				.filter(
					(child) =>
						!checking.has(child.id) &&
						waitsAt(child) &&
						hasSlot(child, starterId) &&
						!archiving.has(child.id) &&
						![child.id, child.worktreeId, `repo:${child.repoId}`].some((id) => held.has(id))
				)
				.sort((a, b) => waitsAt(a)! - waitsAt(b)!);
			if (!next) return;
			// Whichever of the two has waited longest is what it is started for. But a turn that
			// was cut off is taken up again before anything else is said.
			if (next.queuedActions?.[0]?.id === 'retry' || waitsAt(next) === waitsSince(next))
				startWaiting(next);
			else askParent(next);
		}
	}

	/** Since when an idle agent waits to start: for its messages, or for what an agent of its asks. */
	function waitsAt(workspace: Workspace) {
		const since = [
			waitsSince(workspace),
			workspace.team && unheardQuestion(workspace)?.asked.seq
		].filter((seq) => seq !== undefined);
		return since.length ? Math.min(...since) : undefined;
	}

	/** Whether a steering message came too late: one that began a turn has the settings of that turn. */
	const missedTurn = (workspace: Workspace) =>
		!!workspace.pendingMessages?.some((message) => !message.settings);

	/** Whether an agent that has completed its turn is about to begin the next; see `carryOn`. */
	const goesOn = (workspace: Workspace) =>
		workspace.status === 'idle' &&
		workspace.lastTurn === 'completed' &&
		!waitsSince(workspace) &&
		(workspace.queue.length > 0 || missedTurn(workspace));

	/**
	 * Whether there is a slot for an agent among those its starter has. An interrupted one
	 * keeps its own until it is resumed or its starter has new input: nothing starts because
	 * of an interruption (ADR-010).
	 */
	function hasSlot(workspace: Workspace, starterId: string) {
		const lastInput = projection.get().get(starterId)?.turnSeq ?? 0;
		const taken = childrenOf(starterId).filter(
			(child) =>
				child !== workspace &&
				(isRunning(child) ||
					checking.has(child.id) ||
					goesOn(child) ||
					(child.interrupted && (child.failedSeq ?? 0) > lastInput))
		);
		return taken.length < limits.children;
	}

	/** Resends what a daemon has not confirmed, and ends the turns it no longer has; see `reconcile`. */
	function catchUp(running: string[]) {
		const reported = new Set(running);
		for (const workspace of projection.get().values()) {
			if (workspace.archivedAt) continue;
			let working = reported.has(workspace.id);
			if (working)
				for (const item of workspace.transcript)
					if (item.kind === 'question' && item.delivery === 'pending' && item.answers)
						dispatch({
							type: 'agent.answer',
							workspaceId: workspace.id,
							questionId: item.id,
							answers: item.answers
						});
			for (const message of workspace.pendingMessages ?? [])
				if (deliver(workspace, message, working)) working = true;
			// A restart can fall between recording completion and what follows it.
			carryOn(workspace);
			notifyQuestion(workspace);
		}
		for (const id of running)
			if (projection.get().get(id)?.status !== 'running')
				dispatch({ type: 'agent.stop', workspaceId: id });
		for (const workspace of projection.get().values())
			if (
				workspace.status === 'running' &&
				!workspace.pendingMessages?.length &&
				!reported.has(workspace.id)
			)
				record(workspace.id, {
					kind: 'turn.failed',
					error: stoppedUnexpectedly(workspace.agent),
					detail: 'The daemon no longer had this turn. It may have restarted.',
					interrupted: true
				});
	}

	function slotFreed(workspace: Workspace, event: AgentEvent) {
		const starter = starterOf(workspace);
		if (!starter) return;
		if (event.kind === 'turn.completed' || (event.kind === 'turn.failed' && !event.interrupted))
			fillSlots(starter);
	}

	/** Whether a message to an agent has to wait for a slot. Those that waited longer go first. */
	function mustWait(workspace: Workspace, starterId: string | null) {
		if (isRunning(workspace) || !starterId) return false;
		fillSlots(starterId);
		return !isRunning(workspace) && !hasSlot(workspace, starterId);
	}

	/**
	 * What follows a completed turn. A steering message that came too late for it has a turn of
	 * its own, in the same CLI: that counts as begun until the agent says so, and what waits in
	 * the queue goes on waiting. Otherwise the next waiting message goes out.
	 */
	function carryOn(workspace: Workspace) {
		if (workspace.lastTurn !== 'completed' || archiving.has(workspace.id)) return;
		if (missedTurn(workspace)) record(workspace.id, { kind: 'turn.started' });
		else if (workspace.queue.length && !waitsSince(workspace)) sendNext(workspace);
	}

	/**
	 * What an agent started by another runs with: what it inherits, but for what was asked
	 * for. An inherited effort goes with a new model only if that model offers it; an effort
	 * asked for must be one the model offers (when known: a model not on offer can still be
	 * named, as in the UI).
	 */
	function settingsFor(
		agent: Agent,
		parent: Workspace | null,
		asked: AgentSettings,
		harness: Harness | undefined
	): AgentSettings {
		// Model names and effort levels belong to a provider. Permission modes span providers.
		const inherited = parent && agent === parent.agent ? parent.settings : {};
		const model = asked.model ?? inherited.model;
		const efforts = harness
			? (harness.models.find((offer) => offer.id === model)?.efforts ?? harness.efforts)
			: null;
		if (asked.effort && efforts && !efforts.includes(asked.effort))
			error(
				400,
				efforts.length > 0
					? `${model ? `${model} (${agent})` : agent} offers no effort ${asked.effort}; it offers ${efforts.join(', ')}`
					: `${model ? `${model} (${agent})` : agent} offers no choice of effort`
			);
		const keeps = !asked.model || !efforts || efforts.includes(inherited.effort ?? '');
		const effort = asked.effort ?? (keeps ? inherited.effort : undefined);
		return { model, effort, permissionMode: parent?.settings.permissionMode };
	}

	/**
	 * Changes the settings for the next turn. A running turn keeps its settings.
	 */
	function configure(
		id: string,
		settings: AgentSettings,
		actor: string | null = null,
		agent?: Agent
	) {
		const workspace = find(id);
		if (workspace.archivedAt) error(409, 'This workspace is archived');
		const chosen = chosenOf({
			...settings,
			permissionMode: settings.permissionMode ?? workspace.settings.permissionMode
		});
		if (agent && agent !== workspace.agent) {
			if (workspace.status !== 'idle' || workspace.pendingMessages?.length)
				error(409, 'Wait for the agent to finish before switching providers.');
		} else if (sameAgentSettings(chosen, workspace.settings)) return;
		store.append(
			{
				type: 'workspace.configured',
				stream: `workspace:${id}`,
				data: { id, settings: chosen, ...(agent && { agent }) }
			},
			{ actor }
		);
	}

	/** Only what was chosen, and only what can safely be handed to a CLI. */
	function chosenOf(settings: AgentSettings): AgentSettings {
		const chosen: AgentSettings = {};
		for (const key of ['model', 'effort'] as const) {
			const value = settings[key];
			if (!value) continue;
			if (!(key === 'model' ? MODEL_SETTING : SETTING).test(value))
				error(400, `That is not a ${key}: ${value}`);
			chosen[key] = value;
		}
		if (settings.permissionMode) chosen.permissionMode = settings.permissionMode;
		return chosen;
	}

	/**
	 * Gives the workspace a new title. Whatever is passed is cut down to one modest line;
	 * if nothing is left of it, the title stays.
	 */
	function retitle(id: string, title: string, actor: string | null = null) {
		const clean = title
			.split('\n')[0]
			.trim()
			.replace(/^["'“‘]+|["'”’.]+$/g, '')
			.slice(0, 80)
			.trim();
		if (!clean) {
			if (actor === id)
				error(400, 'Enter a workspace name that contains more than spaces, quotes or periods.');
			return;
		}
		const workspace = find(id);
		// Choosing the current title still protects it from later session updates.
		if (!actor && clean === workspace.title) return;
		store.append(
			{ type: 'workspace.titled', stream: `workspace:${id}`, data: { id, title: clean } },
			{ actor }
		);
	}

	/**
	 * Names a workspace that was started without a word after the first thing it is told, as
	 * one started with a prompt is: its first line.
	 */
	function nameAfter(workspace: Workspace, text: string) {
		if (workspace.named || workspace.transcript.length > 0 || workspace.title !== UNTITLED) return;
		const title = promptTitle(text);
		if (title && title !== UNTITLED)
			store.append({
				type: 'workspace.titled',
				stream: `workspace:${workspace.id}`,
				data: { id: workspace.id, title }
			});
	}

	/**
	 * The first useful session title stands in until someone names the workspace (FDR-001).
	 * A title that merely repeats the start of something the agent was told is none: Codex
	 * says the prompt back until it has made one, and Claude does where it could not.
	 */
	function titleFromAgent(workspace: Workspace, title: string) {
		if (workspace.named || workspace.sessionTitleUsed) return;
		const flat = (text: string) => text.replace(/\s+/g, ' ').trim();
		const said = flat(title).replace(/…$/, '').trimEnd();
		const echo = workspace.transcript.some(
			(item) => item.kind === 'user' && flat(item.text).startsWith(said)
		);
		if (!echo) retitle(workspace.id, title);
	}

	/**
	 * Creates a workspace and sends `prompt` to its agent, if there is one: without, the
	 * workspace is there to be told what to do. Returns the workspace's ID.
	 */
	function create(
		{
			prompt,
			pills,
			images = [],
			settings = {},
			title: given,
			teamChat,
			roster,
			role,
			invitedName,
			teammate,
			issue,
			...workspace
		}: NewWorkspace & {
			role?: string;
			invitedName?: string;
			teammate?: Workspace;
			parentId?: string;
			worktreeId?: string;
			base?: string;
			title?: string;
		},
		actor: string | null = null
	): string {
		// Each preset starts in the lead's checkout. A ping can open another
		// session for the same member in a different checkout.
		if (teamChat && roster?.length) {
			const lead = roster.find((p) => p.name === workspace.preset?.name) ?? roster[0];
			const seats = roster.map((p) => ({
				repoId: workspace.repoId,
				base: workspace.base,
				agent: p.agent,
				settings: chosenOf({
					model: p.model,
					effort: p.effort,
					permissionMode: settings.permissionMode
				}),
				preset: { name: p.name, label: p.label },
				role: p.description,
				prompt: ''
			}));
			imageStore.resolve(images);
			const id = create({ ...seats[roster.indexOf(lead)], teamChat: true, issue }, actor);
			for (const seat of seats)
				if (seat.preset.name !== lead.name) create({ ...seat, parentId: id, worktreeId: id });
			if (prompt || images.length) post(id, null, prompt, [], { images, pills });
			return id;
		}
		imageStore.resolve(images);
		if (workspace.base !== undefined) refuseBranch(workspace.base);
		// an agent must not start in a worktree on its way out, or on the move
		if (workspace.worktreeId) refuseHeld(workspace.worktreeId);
		const { repoId, ...rest } = workspace;
		repos.get(repoId);
		refuseHeld(`repo:${repoId}`);
		const chosen = chosenOf(settings);
		const id = randomUUID();
		const title = promptTitle(prompt) || UNTITLED;
		const source = rest.parentId ?? rest.worktreeId;
		const parent = source ? projection.get().get(source) : undefined;
		const root = teamChat ? id : parent?.repoId === repoId ? chatMember(parent)?.root : undefined;
		const used = new Set(
			root
				? [...projection.get().values()]
						.filter((w) => w.team?.root === root)
						.map((w) => w.team?.name)
				: []
		);
		const label = rest.preset?.label;
		const name =
			invitedName ??
			(label && !used.has(label)
				? label
				: label && rest.preset && !used.has(rest.preset.name)
					? rest.preset.name
					: nextName(used));
		const team = teammate?.team
			? { ...teammate.team, memberId: memberId(teammate) }
			: root
				? { root, name, ...(role && { description: role }) }
				: undefined;
		store.append(
			[
				{
					type: 'workspace.created',
					stream: `workspace:${id}`,
					data: {
						id,
						title,
						repoId,
						...(!rest.worktreeId && { worktreeParent: repoId }),
						...(team && { team }),
						...rest,
						...(Object.keys(chosen).length > 0 && { settings: chosen })
					}
				},
				...(issue
					? [
							{
								type: 'workspace.issueLinked' as const,
								stream: `workspace:${id}` as const,
								data: { id, ...issue }
							}
						]
					: [])
			],
			{ actor }
		);
		// whoever starts it may name it; otherwise its agent does (`titleFromAgent`, `name_workspace`)
		if (given && actor) retitle(id, given, actor);
		// started with nothing to do, it waits to be told: its first turn is its first message
		if (!prompt && !images.length) return id;
		if (teamChat) post(id, null, prompt, [], { images, pills });
		else say(find(id), prompt, actor, { images, pills });
		return id;
	}

	function refuseBranch(name: string) {
		if (!BRANCH_NAME.test(name)) error(400, `${name} is not a branch name`);
	}

	async function waitUntil(ready: () => boolean, timeoutMs: number) {
		if (!ready())
			await new Promise<void>((resolve) => {
				const done = () => {
					clearTimeout(timeout);
					unsubscribe();
					resolve();
				};
				const timeout = setTimeout(done, timeoutMs);
				const unsubscribe = store.subscribe(() => ready() && done());
			});
	}

	function stop(id: string) {
		const workspace = find(id);
		// A question it was to be started for goes to the person, or its agent would wait forever.
		for (let next; (next = unheardQuestion(workspace));)
			store.append({
				type: 'workspace.questionForwarded',
				stream: `workspace:${next.child.id}`,
				data: { id: next.child.id, question: next.asked.id }
			});
		if (waitsSince(workspace)) {
			// Take back what would start it later. From the end: each moves those after it.
			const waiting = workspace.queuedTeam!.flatMap((queued, index) =>
				queued.waiting ? [index] : []
			);
			store.append(
				waiting.reverse().map((index) => ({
					type: 'workspace.dequeued' as const,
					stream: `workspace:${id}` as const,
					data: { id, index }
				}))
			);
		}
		if (workspace.status !== 'running') return;
		if (!dispatch({ type: 'agent.stop', workspaceId: id }))
			record(id, { kind: 'turn.failed', error: 'Stopped' });
	}

	/** A person names the workspace. */
	function rename(id: string, title: string) {
		const workspace = find(id);
		const clean = title.trim();
		if (!clean || clean.length > 80 || /[\r\n]/.test(clean))
			error(400, 'Enter a name of 1 to 80 characters on one line.');
		if (workspace.manuallyNamed && workspace.title === clean) return;
		store.append(
			{ type: 'workspace.titled', stream: `workspace:${id}`, data: { id, title: clean } },
			{ actor: 'person' }
		);
	}

	// --- Agents starting agents (FDR-002) -------------------------------------------------

	/** How many agents started agents to get to this workspace; 0 if a person started it. */
	function depthOf(workspace: Workspace): number {
		const parent = workspace.parentId && projection.get().get(workspace.parentId);
		return parent ? depthOf(parent) + 1 : 0;
	}

	/**
	 * Whether the caller may see a repository's workspaces: an external client, those it was
	 * granted, and so may the agents it started (directly or not), or they would be its way
	 * around that.
	 */
	function reaches(callerId: string, repoId: string): boolean {
		const workspace = projection.get().get(callerId);
		const starter = workspace && starterOf(workspace);
		if (starter) return reaches(starter, repoId);
		return !isExternal(callerId) || access.reaches(callerId, repoId);
	}

	/** Whether the caller may see a workspace: one in a repository it reaches. */
	const sees = (callerId: string, workspace: Workspace) => reaches(callerId, workspace.repoId);

	/** A workspace the caller may see. Any other doesn't exist for it. */
	function findFor(callerId: string, id: string): Workspace {
		const workspace = projection.get().get(id);
		if (!workspace || !sees(callerId, workspace)) error(404, `Workspace ${id} not found`);
		return workspace;
	}

	/**
	 * Who may supervise a workspace: its parent (FDR-016), or the external client that
	 * started it, while no person has moved it.
	 */
	const starterOf = (workspace: Workspace) => workspace.parentId ?? workspace.startedBy;

	/** The workspaces a workspace's agent (or an external client) started that are still in use. */
	const childrenOf = (id: string) =>
		[...projection.get().values()].filter(
			(workspace) => starterOf(workspace) === id && !workspace.archivedAt
		);

	/** Every workspace the caller started, directly or through the agents it started. */
	const descendantsOf = (id: string): Workspace[] =>
		childrenOf(id).flatMap((child) => [child, ...descendantsOf(child.id)]);

	/** A workspace the caller started (directly or not). Anything else doesn't exist for it. */
	function findControlled(callerId: string, id: string): Workspace {
		const workspace = descendantsOf(callerId).find((candidate) => candidate.id === id);
		if (!workspace) error(404, `Agent ${id} is not one of yours to supervise`);
		return workspace;
	}

	const isRunning = (workspace: Workspace) => workspace.status === 'running';

	/** Refuses to set another of a workspace's agents to work while too many already are. */
	function ensureCapacity(parentId: string) {
		const children = childrenOf(parentId);
		if (children.filter((w) => isRunning(w) || goesOn(w)).length >= limits.children)
			error(429, `${limits.children} agents are already running; wait for one to finish`);
		// Whoever waits has every slot that is not in use: a new agent must not overtake them.
		if (children.some(waitsAt))
			error(429, 'Other agents are already waiting for a free slot; wait for one to finish');
	}

	/** Stops circular exchanges: refuses a message if the sender's limit with any recipient is reached. */
	function ensurePairBudget(root: string, from: string, recipients: Workspace[]) {
		const spent = recipients.filter(
			({ id }) => projection.deliveriesBetween(root, from, id) >= PAIR_DELIVERY_LIMIT
		);
		if (!spent.length) return;
		// an agent working in another repository has neither teammates to message nor the chat
		const instead = find(from).team?.delegated
			? 'Finish your turn with a final reply instead.'
			: 'You can still message other teammates, or post a public update without mentions.';
		error(
			429,
			`Message limit reached with ${spent.map((w) => w.team?.name).join(', ')}: ${PAIR_DELIVERY_LIMIT} messages between your two sessions since the person's last input. No message was sent. ${instead} The limit resets when the person writes or answers a question.`
		);
	}

	// A waiting parent's tool returns the request. Otherwise the child can wait for the
	// parent's next free turn. Persist the wake-up with its receipt so a restart can retry it.
	function notifyQuestion(parent: Workspace) {
		// A teammate needs a slot for it, and is told once it is its turn for one.
		if (parent.team && parent.parentId) fillSlots(parent.parentId);
		else askParent(parent);
	}

	/**
	 * The oldest request of an idle agent's own agents that it was not told of. After a turn
	 * that failed or was stopped, only a request made since then: nothing older starts it.
	 */
	function unheardQuestion(parent: Workspace) {
		if (
			parent.status !== 'idle' ||
			parent.archivedAt ||
			(parent.queue.length && !waitsSince(parent))
		)
			return;
		const failed = parent.lastTurn === 'failed' || parent.lastTurn === 'stopped';
		const after = failed ? (parent.failedSeq ?? 0) : 0;
		return childrenOf(parent.id)
			.filter(isRunning)
			.flatMap((child) =>
				child.transcript.flatMap((asked) =>
					asked.kind === 'question' &&
					asked.open &&
					asked.route === 'parent' &&
					!asked.parentNotified &&
					asked.seq! > after
						? [{ child, asked }]
						: []
				)
			)
			.sort((a, b) => a.asked.seq! - b.asked.seq!)[0];
	}

	function askParent(parent: Workspace) {
		if (held.has(parent.id) || archiving.has(parent.id)) return;
		const unheard = unheardQuestion(parent);
		if (!unheard) return;
		const { child, asked } = unheard;
		say(parent, questionNotice(child, asked), child.id, {
			questionNotice: { id: child.id, question: asked.id }
		});
	}

	/** A child's request, as its parent is told of it: whole, so that it can decide at once. */
	function questionNotice(child: Workspace, asked: { id: string; questions: Question[] }) {
		return [
			`Your agent “${child.title}” (${child.id}) needs your decision on request ${asked.id}. Answer with answer_question, or pass it to the person with forward_question.`,
			...asked.questions.map((field, index) =>
				[
					`${index + 1}. ${field.question}`,
					...field.options.map(
						(option) => `   - ${option.label}${option.description ? `: ${option.description}` : ''}`
					),
					...(field.multiSelect ? ['   (several may be chosen, one per line)'] : [])
				].join('\n')
			)
		].join('\n\n');
	}

	function routedQuestions(workspace: Workspace, route: 'parent' | 'forwarded') {
		return workspace.transcript.flatMap((item) =>
			item.kind === 'question' && item.open && item.route === route
				? [{ id: item.id, questions: item.questions }]
				: []
		);
	}

	function childQuestion(caller: string, id: string, question: string) {
		const child = findFor(caller, id);
		if (child.archivedAt || child.parentId !== caller)
			error(403, 'Only the direct parent can handle this request');
		const asked = questionById(child, question);
		if (!asked?.route) error(409, 'This question was not addressed to the parent');
		return asked;
	}

	function latestTurn(workspace: Workspace) {
		const transcript = workspace.transcript;
		// A completed turn has its own closing marker. Search before it for the previous turn.
		let end = transcript.length;
		if (workspace.status === 'idle' && transcript[end - 1]?.kind === 'turn') end--;
		let start = end;
		while (start > 0 && transcript[start - 1].kind !== 'turn') start--;
		return transcript.slice(start, end);
	}

	function worktreeOf(workspace: Workspace) {
		const worktree = projection.get().get(workspace.worktreeId)?.worktree;
		return { branch: worktree?.branch ?? null, path: worktree?.path ?? null };
	}

	function report(workspace: Workspace, turn = latestTurn(workspace)): AgentReport {
		const parentQuestions = routedQuestions(workspace, 'parent');
		const problem = turn.findLast((item) => item.kind === 'error');
		return {
			id: workspace.id,
			parentId: workspace.parentId,
			...(parentQuestions.length && { parentQuestions }),
			agent: workspace.agent,
			title: workspace.title,
			status: workspace.status,
			...(waitsSince(workspace) && { waitingForSlot: true as const }),
			...worktreeOf(workspace),
			sharesWorktree: workspace.worktreeId !== workspace.id,
			// what it said on the way there is in the transcript, for read_workspace
			reply: turn.findLast((item) => item.kind === 'text')?.text ?? '',
			error: problem ? errorText(problem) : null
		};
	}

	function entry(workspace: Workspace) {
		const { id, title, repoId, status, archivedAt, asking } = workspace;
		const snoozedUntil = effectiveSnooze(projection.get(), id);
		return {
			id,
			title,
			repoId,
			status,
			archivedAt,
			asking,
			snoozedUntil,
			inactive: snoozedUntil !== null, // compatibility for MCP clients
			branch: projection.get().get(workspace.worktreeId)?.worktree?.branch ?? null,
			url: `/workspaces/${id}`
		};
	}

	/**
	 * Answers a question the workspace's agent asked, which it waits to hear about: one
	 * answer per question, in their order.
	 */
	function answer(id: string, question: string, answers: string[], actor: string | null = null) {
		const asked = questionById(find(id), question);
		const saved = asked?.answers;
		if (
			saved &&
			asked.delivery !== 'unconfirmed' &&
			answers.length === saved.length &&
			answers.every((value, i) => value === saved[i])
		)
			return;
		if (!asked?.open) error(409, 'That question no longer waits for an answer');
		if (
			answers.length !== asked.questions.length ||
			asked.questions.some((q, i) => !q.optional && !answers[i].trim())
		)
			error(400, 'Give an answer for each required question');
		if (asked.blocking === false && !answers.some((value) => value.trim()))
			error(400, 'Give at least one answer');
		store.append(
			{
				type: 'workspace.answered',
				stream: `workspace:${id}`,
				data: { id, question, answers, pending: true }
			},
			{ actor }
		);
		dispatch({ type: 'agent.answer', workspaceId: id, questionId: question, answers });
	}

	function teamOf(id: string, includeDelegates = false) {
		const member = find(id);
		const team = chatMember(member);
		if (!team || member.archivedAt) error(409, 'No active team chat');
		const root = find(team.root);
		if (root.archivedAt) error(409, 'This team is archived');
		const members = [...projection.get().values()].filter(
			(w) => w.team?.root === root.id && !w.archivedAt && (includeDelegates || !w.team.delegated)
		);
		return { root, members: Map.groupBy(members, memberId) };
	}
	type Recruitment = { choice: Partial<Invitation>; presets?: Preset[]; offered: Harness[] | null };
	function post(
		id: string,
		author: string | null,
		text: string,
		mentions: string[],
		{
			images = [],
			pills = [],
			action,
			target: actionTarget,
			recruit,
			queue,
			reference,
			summary,
			worktree,
			base,
			createdPulls
		}: {
			worktree?: string;
			base?: string;
			action?: ActionId;
			target?: ActionTarget;
			recruit?: Recruitment;
			queue?: boolean;
			reference?: TeamReference;
			summary?: string;
			images?: string[];
			pills?: Pill[];
			createdPulls?: string[];
		} = {}
	) {
		const { root, members } = teamOf(id, !author);
		if (!author && id !== root.id) error(400, 'Send to the team workspace');
		if (!text.trim() && !images.length) error(400, 'Write something first');
		imageStore.resolve(images);
		const sender = author ? find(author) : null;
		const from = sender && memberId(sender);
		if (
			reference &&
			'pull' in reference &&
			reference.worktreeId &&
			reference.worktreeId !== worktree
		)
			error(409, 'The pull request changed worktrees. Reopen the comparison.');
		const target = reference && 'worktree' in reference ? reference.worktree : worktree;
		const fresh = target === 'own';
		if (base !== undefined) {
			if (!fresh) error(400, 'A base is only for a new worktree');
			refuseBranch(base);
		}
		if (fresh && (author !== root.id || mentions.length !== 1 || mentions[0] === from))
			error(400, 'Only the lead can start a new worktree, for one other teammate');
		if (author && target !== undefined && !mentions.length)
			error(400, 'Choose a teammate for the worktree');
		const owner = target === undefined || fresh ? undefined : projection.get().get(target);
		if (target !== undefined && !fresh) {
			if (
				!owner ||
				owner.worktreeId !== target ||
				owner.team?.root !== root.id ||
				(author && owner.team.delegated) ||
				owner.archivedAt
			)
				error(400, 'Unknown team worktree');
			refuseHeld(target);
			if (
				reference &&
				'worktree' in reference &&
				owner.worktree?.branch &&
				reference.branch !== owner.worktree.branch
			)
				error(409, 'The worktree changed branches. Reopen the comparison.');
		}
		let seat: (NewWorkspace & { role?: string; invitedName?: string }) | undefined;
		if (recruit) {
			if (
				(author && author !== root.id) ||
				fresh ||
				owner?.team?.delegated ||
				!mentions.includes(INVITEE) ||
				queue
			)
				error(400, 'Invite a teammate to an existing checkout in this repository.');
			if (depthOf(root) + 1 > limits.depth) error(403, 'Agent depth limit reached');
			refuseHeld('repo:' + root.repoId);
			const { choice, offered, presets } = recruit;
			const preset = presets?.find((p) => p.name === choice.preset);
			if (choice.preset && !preset) error(409, 'This role is no longer available.');
			const agent = preset?.agent ?? choice.agent ?? root.agent;
			const harness = offered?.find((h) => h.agent === agent);
			if (!harness) error(409, 'This provider is unavailable.');
			if (
				choice.name &&
				choice.name !==
					nextName(
						[...projection.get().values()]
							.filter((w) => w.team?.root === root.id)
							.map((w) => w.team?.name)
					)
			)
				error(409, 'The team changed. Remove the invitation and add the agent again.');
			const settings = chosenOf({
				...settingsFor(agent, author && !preset ? root : null, preset ?? choice, harness),
				permissionMode: author
					? root.settings.permissionMode
					: (choice.permissionMode ?? root.settings.permissionMode)
			});
			seat = {
				repoId: root.repoId,
				agent,
				settings,
				prompt: '',
				invitedName: choice.name,
				...(preset && {
					preset: { name: preset.name, label: preset.label },
					role: preset.description
				})
			};
		}
		const addresses = [...new Set(mentions.length ? mentions : author ? [] : [root.id])];
		if (reference?.path && addresses.length !== 1)
			error(400, 'Choose one recipient for each review');
		refuseHeld(root.id);
		// Validate the full fan-out before creating any sessions. A bare ping goes
		// to the original session, never to whichever branch was last busy.
		const plans = addresses
			.filter((key) => !seat || key !== INVITEE)
			.map((key) => {
				const sessions = members.get(key);
				if (!sessions) error(400, 'Unknown team member. Use member IDs from read_chat.');
				const member = sessions[0];
				// A person can discuss another repository with the lead. Never start a
				// session in a foreign checkout or move a supervised agent into the team.
				const session =
					target === undefined || member.team?.delegated || owner?.team?.delegated
						? member
						: sessions.find((w) => w.worktreeId === target);
				// Another active session of the sender may be on the wrong branch.
				if (key === from && target === undefined && member.id !== key)
					error(
						400,
						'Your original session is archived. Set worktree to a worktreeId from read_chat.'
					);
				if (session?.id === author)
					error(
						400,
						'A session cannot message itself. To reach yourself in another worktree, set worktree to a worktreeId from read_chat.'
					);
				refuseHeld(member.id);
				if (session) {
					refuseHeld(session.id);
					refuseHeld(session.worktreeId);
				} else {
					if (depthOf(root) + 1 > limits.depth) error(403, 'Agent depth limit reached');
					refuseHeld(`repo:${root.repoId}`);
					chosenOf(member.settings);
				}
				return { member, session };
			});
		if (author)
			ensurePairBudget(
				root.id,
				author,
				plans.flatMap(({ session }) => session ?? [])
			);
		if (
			limits.children < 1 &&
			(seat || plans.some(({ session: s }) => !s || (s.parentId && !isRunning(s))))
		)
			error(429, 'No teammates can run: GEORDI_AGENT_MAX_CHILDREN is 0');
		// A queued reply is still retractable. Publish it only when the lead takes it.
		if (queue) {
			if (author || plans.length !== 1 || plans[0].session?.id !== root.id)
				error(400, 'Only replies to the lead can be queued here.');
			if (root.status !== 'idle' || root.queue.length) {
				send(root.id, text, null, images, undefined, pills, {
					leadPost: { mentions, ...(reference && { reference }) }
				});
				return { posted: true, pinged: [root.team?.name] };
			}
		}
		const recipients = plans.map(
			({ member, session }) =>
				session ??
				find(
					create(
						{
							repoId: root.repoId,
							parentId: root.id,
							teammate: member,
							agent: member.agent,
							preset: member.preset,
							settings: member.settings,
							...(owner && { worktreeId: owner.id }),
							base: owner?.base ?? base,
							prompt: ''
						},
						author
					)
				)
		);
		let added;
		if (seat) {
			const worktreeId = owner?.id ?? root.id;
			const member = find(
				create(
					{ ...seat, parentId: root.id, worktreeId, base: (owner ?? root).base ?? undefined },
					author
				)
			);
			const index = addresses.indexOf(INVITEE);
			addresses[index] = member.id;
			recipients.splice(index, 0, member);
			added = { id: member.id, name: member.team!.name, worktreeId };
		}
		if (!author) nameAfter(root, text);
		const [posted] = store.append(
			{
				type: 'workspace.posted',
				stream: `workspace:${root.id}`,
				data: {
					id: root.id,
					text,
					...(author && mentions.length && summary && { summary }),
					mentions: mentions.length ? addresses : [],
					...(author && author !== from && { senderSession: author }),
					...(recipients.some((w) => w.id !== memberId(w)) && {
						recipientSessions: recipients.map((w) => w.id)
					}),
					...(createdPulls?.length && { createdPulls }),
					...(reference && { reference }),
					...(images.length && { images })
				}
			},
			{ actor: from }
		);
		const waiting = new Set<Workspace>();
		for (const member of recipients) {
			const prompt = sender
				? `Team chat ping from ${sender.team?.name} (${from}), worktree ${sender.worktreeId}:\n${text}`
				: text;
			if (mustWait(member, member.parentId)) {
				store.append(
					{
						type: 'workspace.queued',
						stream: `workspace:${member.id}`,
						data: {
							id: member.id,
							text: prompt,
							teamPost: posted.seq,
							...(actionTarget && { target: actionTarget }),
							...(author && { teamDirect: false }),
							...(action && { action }),
							...(pills.length && { pills }),
							...(images.length && { images }),
							waiting: true
						}
					},
					{ actor: author }
				);
				// A person's word gives up the slots of interrupted agents: there may be one now.
				if (!author && member.parentId) fillSlots(member.parentId);
				if (!isRunning(member)) waiting.add(member);
				continue;
			}
			// A ribbon request is visible now, but waits its turn like any other action.
			if (action)
				send(member.id, prompt, author, images, action, pills, {
					teamPost: posted.seq,
					target: actionTarget
				});
			else say(member, prompt, author, { images, pills, teamPost: posted.seq });
		}
		return {
			posted: true,
			...(added && { added }),
			pinged: recipients.filter((w) => !waiting.has(w)).map((w) => w.team?.name),
			...(waiting.size && { waiting: [...waiting].map((w) => w.team?.name) }),
			...(target !== undefined && {
				worktreeId: recipients[0].worktreeId,
				sessions: recipients.map((w) => w.id)
			})
		};
	}
	// Check before looking up a preset and again at creation. A workspace target
	// would override the repository and could put a new agent back in the team.
	function checkTeamStart(caller: Workspace | null, repository?: string, workspace?: string) {
		if (
			caller &&
			chatMember(caller) &&
			(!repository || repository === caller.repoId || workspace !== undefined)
		)
			error(
				400,
				'In Team Chat, start_agent requires another repository from list_repositories and its own worktree. For this repository, use post_message with member IDs from read_chat. The lead can set worktree to "own" for a separate branch.'
			);
	}

	/**
	 * What agents can do through the agent API (ADR-004, FDR-002). Every function takes the
	 * caller: a workspace, or an external client's grant. It is recorded as the actor of what
	 * it causes. A workspace's agent can read any workspace, an external client those in the
	 * repositories it was granted; supervising (interrupting, stopping, archiving)
	 * is for whoever started it, directly or not.
	 */
	const agents = {
		listTodos(caller: string) {
			return activeRoot(caller).todos ?? emptyTodos;
		},
		changeTodo(caller: string, change: TodoChange) {
			return changeTodo(activeRoot(caller).id, change, caller);
		},
		/** The issues a visible workspace's team works on, in the repositories the caller may see. */
		linkedIssues(callerId: string, id?: string): IssueLink[] {
			const workspace = findFor(callerId, id ?? callerId);
			// an agent in another repository works for the team, but the issues are the team's
			if (workspace.team?.delegated) return [];
			const root = projection.get().get(workspace.team?.root ?? workspace.worktreeId);
			return (root?.linkedIssues ?? []).filter((issue) => reaches(callerId, issue.repoId));
		},
		isLead: (id: string) => chatMember(projection.get().get(id))?.root === id,
		addAgent(
			id: string,
			prompt: string,
			recruit: Recruitment,
			worktree?: string,
			summary?: string
		) {
			return post(id, id, prompt, [INVITEE], { recruit, worktree, summary });
		},
		inTeam: (id: string) => !!chatMember(projection.get().get(id)),
		postMessage: (
			id: string,
			text: string,
			mentions: string[],
			options?: { summary?: string; createdPulls?: string[]; worktree?: string; base?: string }
		) => post(id, id, text, mentions, options),
		readChat(id: string, before?: number) {
			const { root, members } = teamOf(id);
			const posts = (root.posts ?? []).filter((p) => {
				if (before !== undefined && p.seq >= before) return false;
				// The person sees the whole log. Agents catch up on public discussion
				// and their own exchanges only, even when the reader is the lead.
				if (p.mentions.length || p.reference?.path || p.recipientSessions)
					return (p.senderSession ?? p.author) === id || received(p, id, root.id);
				return true;
			});
			return {
				you: memberId(find(id)),
				sessionId: id,
				worktreeId: find(id).worktreeId,
				lead: root.id,
				members: [...members].map(([key, sessions]) => {
					const w = sessions[0];
					return {
						id: key,
						name: w.team?.name,
						role: w.preset?.name,
						description: w.team?.description,
						worktreeId: w.worktreeId,
						branch: worktreeOf(w).branch,
						status: sessions.some(isRunning)
							? 'running'
							: sessions.some(waitsSince)
								? 'waiting'
								: 'idle',
						sessions: sessions.map((s) => ({
							id: s.id,
							worktreeId: s.worktreeId,
							branch: worktreeOf(s).branch,
							status: waitsSince(s) ? 'waiting' : s.status
						}))
					};
				}),
				messages: posts.slice(-40),
				before: posts.length > 40 ? posts.at(-40)?.seq : null
			};
		},
		limits: { ...limits, pairDeliveries: PAIR_DELIVERY_LIMIT },
		authenticate,
		reportWorkspace: (callerId: string, id: string) => report(findFor(callerId, id)),
		listRepositories: (callerId: string) =>
			repos
				.list()
				.filter((repo) => reaches(callerId, repo.id))
				.map(({ id, name, path }) => ({ id, name, path })),
		listWorkspaces(callerId: string, archived: boolean) {
			return [...projection.get().values()]
				.reverse()
				.filter((w) => (archived || !w.archivedAt) && sees(callerId, w))
				.map(entry);
		},
		answerQuestion(caller: string, id: string, question: string, answers: string[]) {
			const asked = childQuestion(caller, id, question);
			const values = answers.map((value, index) => {
				const field = asked.questions[index];
				if (!field?.options.length || asked.answers?.[index] === value) return value;
				const picks = field.multiSelect ? value.split('\n') : [value];
				const labels = picks.map((pick) => {
					if (field.options.some((option) => option.label === pick)) return pick;
					const matches = field.options.filter((option) => questionLabel(option.label) === pick);
					return matches.length === 1 ? matches[0].label : undefined;
				});
				return labels.every((label) => label !== undefined) ? labels.join('\n') : value;
			});
			answer(id, question, values, caller);
		},
		forwardQuestion(caller: string, id: string, question: string) {
			const asked = childQuestion(caller, id, question);
			if (!asked.open) error(409, 'This question is closed');
			if (asked.route === 'forwarded') return;
			store.append(
				{ type: 'workspace.questionForwarded', stream: `workspace:${id}`, data: { id, question } },
				{ actor: caller }
			);
		},
		readWorkspace(callerId: string, id: string, before?: number) {
			const workspace = findFor(callerId, id);
			const transcript = workspace.transcript;
			return {
				...entry(workspace),
				...pageOf(turnsOf(transcript), before),
				pendingQuestions: transcript.filter((item) => item.kind === 'question' && item.open)
			};
		},

		/** A caller or the agent can choose one name per workspace. */
		name(callerId: string, title: string) {
			const workspace = find(callerId);
			if (workspace.manuallyNamed) error(409, 'The person chose this workspace name.');
			if (workspace.named)
				error(409, 'This workspace already has a name. Only the person can change it.');
			retitle(callerId, title, callerId);
			return { title: workspace.title };
		},

		/**
		 * Starts an agent on the caller's behalf, as a workspace of its own: in a new worktree
		 * (`own`), branched from `base` or else from the repository's base, or in the caller's
		 * worktree (`shared`). An
		 * agent of the caller's kind runs as the caller does, but for the `model` and `effort`
		 * asked for. An effort is checked against what is `offered`, when that is known.
		 */
		start(
			callerId: string,
			{
				repository,
				worktree,
				base,
				workspace: alongside,
				agent,
				model,
				effort,
				preset,
				prompt,
				title
			}: {
				repository?: string;
				worktree: WorktreeMode;
				/** The branch a new worktree starts from, and is compared with; the repository's base if absent. */
				base?: string;
				/** An existing workspace where the caller may start an agent alongside its agent. */
				workspace?: string;
				agent?: Agent;
				model?: string;
				effort?: string;
				/** The repository's agent to start (FDR-026): it decides agent, model and effort. */
				preset?: Preset;
				prompt: string;
				title?: string;
			},
			offered: Harness[] | null = null
		): AgentReport {
			if (preset && (agent ?? model ?? effort) !== undefined)
				error(400, `The agent ${preset.name} decides agent, model and effort: give none of them`);
			const external = isExternal(callerId);
			const caller = external ? null : find(callerId);
			checkTeamStart(caller, repository, alongside);
			if (caller) refuseHeld(caller.id);
			if (caller && depthOf(caller) + 1 > limits.depth)
				error(403, `Agents can only be nested ${limits.depth} deep`);
			ensureCapacity(callerId);

			let where: Pick<Workspace, 'repoId'> & {
				parentId?: string;
				worktreeId?: string;
				base?: string;
			};
			if (alongside !== undefined && external)
				error(400, 'Only workspace agents can start a reviewer in a workspace');
			if (base !== undefined && (alongside !== undefined || worktree === 'shared'))
				error(400, 'A base is for a new worktree; a shared one keeps its own');
			if (caller && alongside !== undefined) {
				// the caller's own workspace is where a reviewer may join it too, as with `shared`
				const target =
					alongside === undefined || alongside === callerId
						? caller
						: findControlled(callerId, alongside);
				const owner = findFor(callerId, target.worktreeId);
				if (target.archivedAt || owner.archivedAt) error(409, 'That workspace is archived');
				where = {
					repoId: owner.repoId,
					parentId: callerId,
					worktreeId: owner.id,
					...(owner.base && { base: owner.base })
				};
			} else if (!caller || (repository !== undefined && repository !== caller.repoId)) {
				if (!repository) error(400, 'Say which repository to start in (see list_repositories)');
				if (worktree === 'shared')
					error(400, 'A shared worktree must be in the calling workspace’s repository');
				if (!reaches(callerId, repository))
					error(404, `There is no repository ${repository} you have access to`);
				where = {
					repoId: repos.get(repository).id,
					...(caller && { parentId: callerId }),
					...(base && { base })
				};
			} else {
				where = {
					repoId: caller.repoId,
					parentId: callerId,
					...(worktree === 'shared'
						? { worktreeId: caller.worktreeId, ...(caller.base && { base: caller.base }) }
						: base && { base })
				};
			}

			const preferred = caller?.agent ?? AGENTS[0];
			const kind =
				preset?.agent ??
				agent ??
				offered?.find((h) => h.agent === preferred)?.agent ??
				offered?.[0]?.agent ??
				preferred;
			if (offered && !offered.some((h) => h.agent === kind))
				error(
					409,
					offered.length ? `Provider ${kind} is unavailable` : 'No providers are available'
				);
			const harness = offered?.find((one) => one.agent === kind);
			const settings = preset
				? {
						// the agent's own setup, not the caller's: only the permission mode carries over
						...settingsFor(kind, null, { model: preset.model, effort: preset.effort }, harness),
						permissionMode: caller?.settings.permissionMode
					}
				: settingsFor(kind, caller, { model, effort }, harness);
			const id = create(
				{
					...where,
					agent: kind,
					settings,
					...(preset && { preset: { name: preset.name, label: preset.label } }),
					prompt,
					title
				},
				callerId
			);
			return report(find(id));
		},

		/**
		 * The repository a new agent would start in, for its agents (FDR-026): the one named,
		 * that of the workspace it would join, or the caller's own.
		 */
		repositoryFor(
			callerId: string,
			{ repository, workspace }: { repository?: string; workspace?: string },
			tool: 'list_presets' | 'start_agent'
		) {
			if (tool === 'start_agent' && !isExternal(callerId))
				checkTeamStart(find(callerId), repository, workspace);
			if (repository !== undefined) {
				if (!reaches(callerId, repository))
					error(404, `There is no repository ${repository} you have access to`);
				return repos.get(repository).id;
			}
			if (workspace !== undefined) return findFor(callerId, workspace).repoId;
			if (isExternal(callerId)) error(400, 'Say which repository (see list_repositories)');
			return find(callerId).repoId;
		},

		list: (callerId: string): AgentReport[] =>
			descendantsOf(callerId).map((workspace) => report(workspace)),

		get: (callerId: string, id: string): AgentReport => report(findControlled(callerId, id)),

		/** Any workspace (`id`), or the caller's own. */
		workspace(callerId: string, id?: string): Workspace {
			if (id === undefined && isExternal(callerId))
				error(400, 'Say which workspace (workspace_id)');
			const workspace = findFor(callerId, id ?? callerId);
			return {
				...(workspace.archivedAt ? view(workspace) : workspace),
				snoozedUntil: effectiveSnooze(projection.get(), workspace.id)
			};
		},

		/** Delegated messages steer by default. Other authorized messages wait for the next turn. */
		/**
		 * A message from an agent to another. A supervisor may also choose the model and effort
		 * its agent works with from its next turn (`asked`, checked against what is `offered`):
		 * such a message waits for that turn.
		 */
		send(
			callerId: string,
			id: string,
			text: string,
			interrupt?: boolean,
			asked: Pick<AgentSettings, 'model' | 'effort'> = {},
			offered: Harness[] | null = null
		) {
			let workspace = findFor(callerId, id);
			const external = isExternal(callerId);
			const supervised = descendantsOf(callerId).some((other) => other.id === id);
			const delegated = supervised || (!external && find(callerId).parentId === id);
			if (!external && !delegated)
				error(
					403,
					'You can message only the agents that report to you and the agent you report to'
				);
			if (workspace.archivedAt) error(409, 'Workspace is archived');
			refuseHeld(id);
			if (interrupt && workspace.status === 'running' && !delegated)
				error(
					403,
					'You can only interrupt agents you started; without interrupt, it gets the message when its turn ends'
				);
			const teammates =
				workspace.team && !external && find(callerId).team?.root === workspace.team.root;
			if (workspace.team && teammates) ensurePairBudget(workspace.team.root, callerId, [workspace]);
			const starter = starterOf(workspace);
			// A teammate's message can wait, unless no slot will ever free.
			if (starter && !isRunning(workspace) && (!teammates || limits.children < 1))
				ensureCapacity(starter);
			if (asked.model || asked.effort) {
				if (!supervised) error(403, 'You can choose the model only of agents that report to you');
				if (interrupt && workspace.status === 'running')
					error(
						400,
						'A new model or effort applies from the next turn: send it without interrupt, to queue it'
					);
				const harness = offered?.find((offer) => offer.agent === workspace.agent);
				const settings = settingsFor(workspace.agent, workspace, asked, harness);
				configure(id, settings, callerId);
				workspace = find(id);
				interrupt = false;
			}
			const stream = `workspace:${workspace.id}` as const;
			const data = { id: workspace.id, text, ...(workspace.team && { teamDirect: true }) };
			if (teammates && limits.children > 0 && mustWait(workspace, starter))
				return void store.append(
					{
						type: 'workspace.queued',
						stream,
						data: { ...data, waiting: true, ...(interrupt === false && { nextTurn: true }) }
					},
					{ actor: callerId }
				);
			if (workspace.status === 'idle') {
				if (workspace.queue.length === 0) return say(workspace, text, callerId);
				// messages are waiting (its last turn failed): this one joins them, and sets them off
				store.append({ type: 'workspace.queued', stream, data }, { actor: callerId });
				return sendNext(workspace);
			}
			if (!(interrupt ?? delegated))
				return void store.append({ type: 'workspace.queued', stream, data }, { actor: callerId });
			say(workspace, text, callerId);
		},

		stop(callerId: string, id: string) {
			stop(findControlled(callerId, id).id);
		},

		/** Resolves once a workspace's agent is idle, or after `timeoutMs` at the latest. */
		async wait(callerId: string, id: string, timeoutMs: number): Promise<AgentReport> {
			const workspace = findFor(callerId, id);
			const snapshot = () => {
				const value = report(workspace);
				const others = childrenOf(callerId).filter(
					(child) => child.id !== id && routedQuestions(child, 'parent').length
				);
				if (others.length) value.childrenAsking = others.map((child) => child.id);
				return value;
			};
			const current = snapshot();
			if (
				(workspace.status === 'idle' && !waitsSince(workspace)) ||
				current.childrenAsking ||
				(workspace.parentId === callerId && current.parentQuestions)
			)
				return current;
			return new Promise<AgentReport>((resolve) => {
				const waits = waiting.get(id) ?? new Set<Wait>();
				const wait: Wait = {
					callerId,
					finish(result) {
						clearTimeout(timer);
						waits.delete(wait);
						if (!waits.size) waiting.delete(id);
						resolve(result ?? snapshot());
					}
				};
				const timer = setTimeout(() => wait.finish(), timeoutMs);
				waits.add(wait);
				waiting.set(id, waits);
			});
		}
	};

	/**
	 * How full a workspace agent's context is, as its daemon says (ACP `usage_update`): kept
	 * in memory while it works, recorded at once while it does not.
	 */
	function measure(id: string, usage: ContextUsage) {
		const workspace = projection.get().get(id);
		if (!workspace || workspace.archivedAt) return;
		if (workspace.status !== 'running') return keepUsage(workspace, usage);
		if (sameUsage(usages.get(id) ?? workspace.usage, usage)) return;
		usages.set(id, usage);
		for (const listener of usageListeners) listener(id);
	}

	/**
	 * What a workspace's agent suggests saying next, as its daemon says. Recorded, so that it
	 * is still there after a restart; a reconnecting daemon says it again, which changes nothing.
	 * One said while the agent works was meant for a turn that is over.
	 */
	function suggest(id: string, text: string | null) {
		const workspace = projection.get().get(id);
		if (!workspace || workspace.archivedAt || workspace.suggestion === text) return;
		if (text && workspace.status === 'running') return;
		store.append({ type: 'workspace.suggested', stream: `workspace:${id}`, data: { id, text } });
	}

	// Presentation only. Never grant team tools or change the session's supervisor.
	function isLegacyOwner(id: string) {
		const w = projection.get().get(id);
		return !!w && !w.team && !w.archivedAt && w.worktreeId === id;
	}

	/** The workspace that a team's shared things are recorded on: its todos, its linked issues. */
	function activeRoot(caller: string) {
		const member = find(caller);
		if (member.archivedAt || member.team?.delegated) error(409, 'No active workspace');
		const root = find(member.team?.root ?? member.worktreeId);
		if (root.archivedAt) error(409, 'This workspace is archived');
		return root;
	}
	function changeTodo(id: string, input: TodoChange, actor = 'person') {
		const root = find(id);
		if (root.archivedAt || (root.team?.root !== id && !isLegacyOwner(id)))
			error(409, 'No active workspace');
		const change = input.kind === 'add' ? { ...input, id: randomUUID() } : input;
		try {
			applyTodo(root.todos ?? emptyTodos, change);
		} catch (cause) {
			error(409, problemOf(cause, 'Cannot change todo'));
		}
		store.append(
			{ type: 'workspace.todo', stream: `workspace:${id}`, data: { id, change } },
			{ actor }
		);
		return { ...root.todos!, id: change.id };
	}

	/** The repositories a team works in: its own first, then those of its sessions. */
	function reposOf(root: Workspace) {
		const members = [...projection.get().values()].filter((w) => w.team?.root === root.id);
		return [...new Set([root, ...members].map((w) => w.repoId))];
	}

	const isRegistered = (repoId: string) => repos.list().some(({ id }) => id === repoId);

	/**
	 * The repositories whose issues `actor` can link to a workspace's team: none that was
	 * removed, and for an agent only those it still reaches.
	 */
	function issueRepos(id: string, actor: string) {
		if (actor !== 'person') findFor(actor, id);
		return reposOf(activeRoot(id)).filter(
			(repoId) => isRegistered(repoId) && (actor === 'person' || reaches(actor, repoId))
		);
	}

	/** Links an issue to the team of a workspace, or of one of its sessions (FDR-031). */
	function linkIssue(id: string, { url, number, repoId }: IssueLink, actor: string) {
		// Asking its forge took a while: access or the repository may be gone since.
		if (!issueRepos(id, actor).includes(repoId)) error(409, FOREIGN_ISSUE);
		const root = activeRoot(id);
		if (root.linkedIssues?.some((issue) => issueKey(issue.url) === issueKey(url))) return;
		store.append(
			{
				type: 'workspace.issueLinked',
				stream: `workspace:${root.id}`,
				data: { id: root.id, url, number, repoId }
			},
			{ actor }
		);
	}

	function unlinkIssue(id: string, url: string, actor: string) {
		if (actor !== 'person') findFor(actor, id);
		const root = activeRoot(id);
		const linked = root.linkedIssues?.find((issue) => issueKey(issue.url) === issueKey(url));
		// What an agent is not shown is not there for it. A person can take back any link.
		if (!linked || (actor !== 'person' && !reaches(actor, linked.repoId))) return;
		store.append(
			{
				type: 'workspace.issueUnlinked',
				stream: `workspace:${root.id}`,
				data: { id: root.id, url: linked.url }
			},
			{ actor }
		);
	}

	function chatView(
		id: string,
		backgroundOf: (sessionId: string) => Pick<BackgroundTask, 'type'>[],
		forPerson: boolean
	) {
		const root = find(id);
		const legacy = forPerson && isLegacyOwner(id);
		if (!legacy && root.team?.root !== id) return null;
		const posts = root.posts;
		// Reserve names in creation order, including archived siblings. Only active
		// conversations belong in the classic chat.
		const legacyNames = new Map<string, string>();
		function legacyTeam() {
			const team: Workspace[] = [];
			const names = new Set<string>();
			for (const w of projection.get().values()) {
				if (w.team || w.worktreeId !== id) continue;
				const label = w.preset?.label;
				const name = label && !names.has(label) ? label : nextName(names);
				names.add(name);
				if (!w.archivedAt) {
					legacyNames.set(w.id, name);
					team.push(w);
				}
			}
			return team;
		}
		const snapshot = (w: Workspace) => {
			const background = w.archivedAt ? [] : backgroundOf(w.id);
			const tasks = background.length;
			const subagents = background.filter((task) => task.type === 'subagent').length;
			return {
				id: memberId(w),
				...(w.repoId !== root.repoId && { repoId: w.repoId }),
				...(w.team?.memberId && { sessionId: w.id }),
				...(forPerson && w.tokenUsage && { tokenUsage: w.tokenUsage }),
				name: w.team?.name ?? legacyNames.get(w.id)!,
				...(legacy && w.id !== id && { description: w.title }),
				...(w.team?.description && { description: w.team.description }),
				...(w.settings.model && { model: w.settings.model }),
				...(w.settings.effort && { effort: w.settings.effort }),
				...(w.settings.permissionMode && { permissionMode: w.settings.permissionMode }),
				...(w.runningSettings &&
					(w.status === 'running' || tasks) && { runningSettings: w.runningSettings }),
				...(w.preset && { preset: w.preset.name }),
				agent: w.agent,
				title: w.title,
				status: w.status,
				...(tasks && { backgroundCount: tasks }),
				...(subagents && { subagentCount: subagents }),
				asking: w.asking,
				archived: !!w.archivedAt,
				lastTurn: w.lastTurn,
				...(w.failure && { failure: w.failure }),
				...(w.interrupted && { interrupted: true as const }),
				...(w.needsCodexLogin && { needsCodexLogin: w.needsCodexLogin }),
				worktreeId: w.worktreeId,
				branch: worktreeOf(w).branch ?? undefined
			};
		};
		const team = legacy
			? legacyTeam()
			: [...projection.get().values()].filter((w) => w.team?.root === id);
		// Questions and direct deliveries belong only in the person's timeline.
		const threads = team.flatMap((w) => projection.threads.read(w.id));
		const waiting = team.flatMap((w) =>
			waitsSince(w)
				? w.queuedTeam!.flatMap((queued, index) =>
						// not a report of Geordi's own
						queued.waiting && (queued.post || queued.direct)
							? [
									{
										/** The post it came with; a direct message is one of the handoffs here. */
										post: queued.post ?? queued.waiting.seq,
										session: w.id,
										index,
										text: w.queue[index],
										images: w.attachments.queue[index]
									}
								]
							: []
					)
				: []
		);
		const continuations = team.flatMap((w) => projection.continuations(w.id) ?? []);
		const handoffs = team.flatMap((w) => projection.teamHandoffs(w.id) ?? []);
		// A direct message becomes a handoff on delivery. Show one that waits, too.
		for (const w of team)
			if (waitsSince(w))
				w.queuedTeam!.forEach(({ waiting, post, direct }, index) => {
					const from = w.sentBy.queue[index];
					const sender = from && projection.get().get(from);
					if (!waiting || post || !direct || !sender) return;
					handoffs.push({
						...waiting,
						text: w.queue[index],
						author: memberId(sender),
						mentions: [memberId(w)],
						...(sender.team?.memberId && { senderSession: from }),
						...(w.team?.memberId && { recipientSessions: [w.id] })
					});
				});
		const questions = team.flatMap((w) =>
			Array.from(projection.teamQuestions(w.id) ?? [], ({ seq, request }) => ({
				seq,
				author: memberId(w),
				workspaceId: w.id,
				at: request.at,
				request
			}))
		);
		return {
			...(legacy && { legacy: true as const }),
			posts: posts?.slice() ?? [],
			...(root.todos && { todos: root.todos }),
			...(root.archivedPulls && { archivedPulls: root.archivedPulls.slice() }),
			...(root.linkedIssues?.length && { issues: root.linkedIssues.slice() }),
			// Only teamWork needs these. The live view sends transcript edits separately.
			replyCandidates: projection.replyCandidates(id),
			homeRepoId: root.repoId,
			...(threads.length && { threads }),
			...(waiting.length && { waiting }),
			...(continuations.length && { continuations }),
			...(handoffs.length && { handoffs: handoffs.sort((a, b) => a.seq - b.seq) }),
			...(questions.length && { questions: questions.sort((a, b) => a.seq - b.seq) }),
			// In the order they were made. That of `members` is another once one has several.
			...(team.some((w) => w.team?.memberId) && {
				worktrees: team.filter((w) => w.id === w.worktreeId).map((w) => w.id)
			}),
			members: [...Map.groupBy(team, memberId).values()].map((group) => {
				// Background work can outlive a turn. The session still accepts a new message.
				const sessions = group.map(snapshot);
				const current =
					sessions.find((s) => !s.archived && s.status === 'running' && !s.asking) ??
					sessions.find((s) => !s.archived && s.asking) ??
					sessions.find((s) => s.subagentCount) ??
					sessions.find((s) => s.backgroundCount) ??
					sessions.find((s) => !s.archived) ??
					sessions[0];
				return { ...current, ...(sessions.length > 1 && { sessions }) };
			})
		};
	}

	return {
		access,
		preferences,
		agents,
		removeMember(id: string, key: string, busy: (id: string) => boolean) {
			const { root, members } = teamOf(id);
			const sessions = members.get(key);
			if (root.id !== id || key === id || !sessions)
				error(400, 'Choose an active teammate other than the lead.');
			for (const w of sessions) {
				refuseHeld(w.id);
				refuseHeld(w.worktreeId);
				if (w.id === w.worktreeId) error(409, 'Finish and archive this agent’s worktree first.');
				if (
					w.locked ||
					w.status !== 'idle' ||
					w.queue.length ||
					w.pendingMessages?.length ||
					busy(w.id) ||
					childrenOf(w.id).length
				)
					error(409, 'Finish outstanding work and unlock this agent before removal.');
			}
			store.append(
				sessions.map((w) => ({
					type: 'workspace.archived' as const,
					stream: `workspace:${w.id}` as const,
					data: { id: w.id }
				})),
				{ actor: null }
			);
			fillSlots(id);
		},
		postToTeam: (
			id: string,
			text: string,
			mentions: string[],
			options?: {
				recruit?: Recruitment;
				queue?: boolean;
				images?: string[];
				pills?: Pill[];
				reference?: TeamReference;
				worktree?: string;
				target?: ActionTarget;
				action?: ActionId;
			}
		) => post(id, null, text, mentions, options),
		changeTodo,
		linkIssue,
		unlinkIssue,
		issueRepos,
		isRegistered,
		/** The issues linked to each workspace in use, but for those of removed repositories. */
		issueLinks: () => {
			const registered = new Set(repos.list().map(({ id }) => id));
			return [...projection.get().values()].flatMap(({ id, archivedAt, linkedIssues }) =>
				!archivedAt && linkedIssues?.length
					? [
							{
								team: id,
								urls: linkedIssues
									.filter(({ repoId }) => registered.has(repoId))
									.map(({ url }) => url)
							}
						]
					: []
			);
		},
		teamRoot: (id: string) => projection.get().get(id)?.team?.root,
		worktreeHints: projection.worktreeHints,
		isLegacyOwner,
		teamChat: (id: string) => chatView(id, () => [], false),
		workspaceChat: (
			id: string,
			backgroundOf: (sessionId: string) => Pick<BackgroundTask, 'type'>[] = () => []
		) => chatView(id, backgroundOf, true),
		/** The pull requests agents of each active team reported creating, the latest last. */
		pullReports() {
			const all = [...projection.get().values()];
			return all.flatMap((root) => {
				if (root.archivedAt || (root.team?.root !== root.id && !isLegacyOwner(root.id))) return [];
				const urls = (root.posts ?? []).flatMap((p) => (p.author && p.createdPulls) || []);
				if (!urls.length) return [];
				return [{ team: root.id, repoIds: reposOf(root), urls: [...new Set(urls)] }];
			});
		},
		parentOf: (id: string) => projection.get().get(id)?.parentId,
		forwardedQuestions: (id: string) =>
			childrenOf(id)
				.filter((child) => child.asking)
				.flatMap((child) =>
					routedQuestions(child, 'forwarded').map((question) => ({
						...question,
						workspaceId: child.id,
						title: child.title
					}))
				),

		async turnBlobs(id: string, turn: number, path: string) {
			const workspace = find(id);
			if (review?.id !== id || review.turn !== turn) {
				const diff = workspace.transcript.filter((item) => item.kind === 'turn')[turn - 1]?.diff;
				if (!diff) return;
				review = { id, turn, files: turnBlobIndex(diff) };
			}
			return (await review.files).get(path);
		},
		followTranscript,
		measure,
		suggest,
		/** Told which workspace's usage changed between events. */
		followUsage(listener: (id: string) => void) {
			usageListeners.add(listener);
			return () => usageListeners.delete(listener);
		},

		/** All workspaces in use (not archived), newest first, without their transcripts. */
		all: (): WorkspaceSummary[] =>
			[...projection.get().values()]
				.filter((workspace) => !workspace.archivedAt)
				.reverse()
				.map(summarise),
		sidebarPositions: projection.sidebarPositions,

		workspaceTokenUsage(id: string) {
			const workspace = find(id);
			if (usageOwner(workspace) !== id) return workspace.tokenUsage;
			return sumTokenUsage(
				[...projection.get().values()].filter((member) => usageOwner(member) === id)
			);
		},

		archived: () => {
			const all = [...projection.get().values()];
			const members = Map.groupBy(all, usageOwner);
			return all
				.flatMap((workspace) => {
					const { id, title, repoId, archivedAt, tokenUsage } = workspace;
					if (!archivedAt) return [];
					const usage = id === usageOwner(workspace) ? sumTokenUsage(members.get(id)!) : tokenUsage;
					return [{ id, title, repoId, archivedAt, ...(usage && { tokenUsage: usage }) }];
				})
				.sort((a, b) => b.archivedAt.localeCompare(a.archivedAt));
		},

		saveScratchpad(id: string, text: string | null) {
			const workspace = find(id);
			if ((workspace.savedScratchpad ?? null) === (text || null)) return;
			store.append({
				type: 'workspace.scratchpadSaved',
				stream: `workspace:${id}`,
				data: { id, text }
			});
		},
		archivedScratchpad(id: string) {
			const workspace = find(id);
			if (!workspace.archivedAt) return;
			const owner = projection.get().get(workspace.team?.root ?? workspace.worktreeId);
			return owner?.archivedAt ? owner.savedScratchpad : undefined;
		},
		restore(id: string) {
			if (find(id).archivedAt)
				store.append({ type: 'workspace.restored', stream: `workspace:${id}`, data: { id } });
		},

		/** A repository's workspaces in use, newest first, without their transcripts. */
		list: (repoId: string, includeArchived = false): WorkspaceSummary[] =>
			[...projection.get().values()]
				.filter(
					(workspace) => workspace.repoId === repoId && (includeArchived || !workspace.archivedAt)
				)
				.reverse()
				.map(summarise),

		get: (id: string): Workspace => view(find(id)),

		/** The workspaces whose agents started this one, directly or not: the nearest first. */
		ancestors(id: string): WorkspaceSummary[] {
			const found: WorkspaceSummary[] = [];
			for (let at = find(id).parentId; at;) {
				const parent = projection.get().get(at);
				if (!parent || found.some((other) => other.id === parent.id)) break;
				found.push(summarise(parent));
				at = parent.parentId;
			}
			return found;
		},

		/** The workspaces in use that this one's agent started itself, oldest first. */
		children: (id: string): WorkspaceSummary[] => childrenOf(id).map(summarise),

		/**
		 * Workspaces to archive with this one, with each owner before its dependents: its
		 * whole subtree, in every repository (FDR-016).
		 */
		descendants(id: string): string[] {
			find(id);
			const dependents = new Map<string, string[]>();
			for (const workspace of projection.get().values()) {
				if (workspace.archivedAt) continue;
				// A reviewer sent to a different worktree stays with that worktree's owner.
				const owners = [workspace.worktreeId];
				if (workspace.parentId) {
					const parent = projection.get().get(workspace.parentId);
					if (workspace.worktreeId === workspace.id || workspace.worktreeId === parent?.worktreeId)
						owners.push(workspace.parentId);
				}
				for (const owner of owners) {
					if (owner === workspace.id) continue;
					const group = dependents.get(owner);
					if (group) group.push(workspace.id);
					else dependents.set(owner, [workspace.id]);
				}
			}

			// Nested agents in one worktree can depend on both their parent and its owner.
			const visited = new Set<string>();
			const ordered: string[] = [];
			function visit(owner: string) {
				if (visited.has(owner)) return;
				visited.add(owner);
				for (const child of dependents.get(owner) ?? []) visit(child);
				if (owner !== id) ordered.push(owner);
			}
			visit(id);
			return ordered.reverse();
		},

		/**
		 * Adds an agent to a workspace, at a person's word: a conversation of its own, working
		 * in the workspace's worktree. With nothing to do yet, it waits to be told. Returns
		 * its ID.
		 */
		join(
			id: string,
			{
				agent,
				settings,
				preset,
				prompt = '',
				pills,
				images = []
			}: Partial<
				Pick<NewWorkspace, 'agent' | 'settings' | 'preset' | 'prompt' | 'images' | 'pills'>
			> = {},
			actor: string | null = null
		): string {
			const workspace = find(id);
			if (workspace.archivedAt) error(409, 'This workspace is archived');
			const owner = find(workspace.worktreeId);
			return create(
				{
					repoId: owner.repoId,
					agent: agent ?? owner.agent,
					settings: settings ?? owner.settings,
					...(preset && { preset }),
					prompt,
					pills,
					images,
					worktreeId: owner.worktreeId,
					...(owner.base && { base: owner.base })
				},
				actor
			);
		},
		hasRunningTurn: () => Array.from(projection.get().values()).some((w) => w.status === 'running'),
		worktreeOf: (id: string) => projection.get().get(id)?.worktreeId,
		summary: (id: string): WorkspaceSummary => summarise(find(id)),
		ref,
		refuseHeld,

		/**
		 * Starts a workspace with a first message to its agent, in a new worktree off `base`
		 * (where work in the repository starts if absent). Returns the workspace's ID.
		 */
		create: (workspace: NewWorkspace & { base?: string }, actor: string | null = null) =>
			create(workspace, actor),

		send,

		replyInThread(
			id: string,
			input: number,
			text: string,
			{
				queue,
				images = [],
				pills = []
			}: {
				queue?: boolean;
				images?: string[];
				pills?: Pill[];
			} = {}
		) {
			const workspace = find(id);
			if (
				workspace.archivedAt ||
				!workspace.team ||
				!projection.threads.read(id).some((t) => t.input === input)
			)
				error(409, 'This thread is no longer available.');
			if (!text.trim() && !images.length) error(400, 'Write something or add an image first.');
			if (queue) return send(id, text, null, images, undefined, pills, { threadInput: input });
			imageStore.resolve(images);
			refuseHeld(id);
			say(workspace, text, null, { images, pills, threadInput: input });
		},

		/**
		 * Says something to the workspace's agent now: if it is working, that steers it, in
		 * the middle of what it is doing (ADR-010). Waiting messages keep waiting.
		 */
		steer(
			id: string,
			text: string,
			actor: string | null = null,
			images: string[] = [],
			pills: Pill[] = []
		) {
			imageStore.resolve(images);
			const workspace = find(id);
			if (workspace.archivedAt) error(409, 'This workspace is archived');
			refuseHeld(id);

			nameAfter(workspace, text);
			say(workspace, text, actor, { images, pills });
		},

		answer,

		/**
		 * Takes back a waiting message, by its place in the queue. `text` is the message that
		 * was meant: the queue may have moved on since it was looked at, and then nothing is
		 * taken back rather than the wrong message.
		 */
		dequeue(
			id: string,
			index: number,
			text: string,
			actor: string | null = null,
			images?: string[]
		) {
			const workspace = find(id);
			if (workspace.queue[index] !== text) return;
			if (images && JSON.stringify(workspace.attachments.queue[index]) !== JSON.stringify(images))
				return;
			store.append(
				{ type: 'workspace.dequeued', stream: `workspace:${id}`, data: { id, index } },
				{ actor }
			);
			if (
				index === 0 &&
				checking.delete(id) &&
				!workspace.archivedAt &&
				workspace.status === 'idle' &&
				!archiving.has(id)
			) {
				if (workspace.queue.length) sendNext(workspace);
				const starter = starterOf(workspace);
				if (starter) fillSlots(starter);
			}
		},

		/**
		 * Keeps workspaces from being given anything to do, and agents from starting in their
		 * worktrees, while something that takes time is done to them (`doing`, as in “being
		 * archived”: what waits for a daemon). Returns a function that ends it. Not in the event
		 * log: it lasts no longer than the request that asked for it.
		 */
		hold(ids: string[], doing: string, archiveIds: string[] = []): () => void {
			ids.forEach(refuseHeld);
			for (const id of ids) held.set(id, doing);
			// A turn ending during teardown must not start queued work or wake its parent.
			for (const id of archiveIds) archiving.add(id);
			return () => {
				for (const id of ids) held.delete(id);
				for (const id of archiveIds) archiving.delete(id);
				for (const report of deferredReports) {
					const { child, parent, text } = report;
					if (archiving.has(child.id) || held.has(parent.id)) continue;
					deferredReports.delete(report);
					if (!child.archivedAt && !parent.archivedAt) deliverReport(child, parent, text);
				}
				for (const id of archiveIds) {
					if (!deferredCompletions.delete(id)) continue;
					const workspace = find(id);
					if (workspace.archivedAt || workspace.lastTurn !== 'completed') continue;
					carryOn(workspace);
					notifyQuestion(workspace);
				}
				// Archived agents left their slots, and those held here can start again.
				const starters = ids.flatMap((id) => {
					const workspace = projection.get().get(id);
					return workspace ? [id, starterOf(workspace)] : [];
				});
				for (const starter of new Set(starters)) if (starter) fillSlots(starter);
			};
		},

		async stopForArchive(ids: string[]) {
			const family = ids.map(find);
			const busy = () => family.find((workspace) => workspace.status === 'running');
			for (const workspace of family) {
				if (
					workspace.status === 'running' &&
					!dispatch({ type: 'agent.stop', workspaceId: workspace.id })
				)
					error(503, 'Connect the daemon to stop busy agents.');
			}
			await waitUntil(() => !busy(), 30_000);
			const stillRunning = busy();
			if (stillRunning)
				error(409, `“${stillRunning.title}” is still running. Try archiving again.`);
		},

		stop,
		record,

		/**
		 * Whether anything but this workspace still works in its worktree: only when nothing
		 * does may the worktree go when the workspace is archived.
		 */
		worktreeInUse(id: string): boolean {
			const { worktreeId } = find(id);
			return [...projection.get().values()].some(
				(other) => other.id !== id && other.worktreeId === worktreeId && !other.archivedAt
			);
		},

		/**
		 * The workspaces in use that work in the same worktree as this one, itself included.
		 */
		sharing(id: string): WorkspaceSummary[] {
			const { worktreeId } = find(id);
			return [...projection.get().values()]
				.filter((other) => other.worktreeId === worktreeId && !other.archivedAt)
				.map(summarise);
		},

		/**
		 * Notes that the workspace's worktree was moved to a new branch, to carry on with new
		 * work. The daemon did the moving; see `continueWorkspace`.
		 */
		continued(id: string, branch: string, actor: string | null = null) {
			const { worktreeId } = find(id);
			store.append(
				{
					type: 'workspace.continued',
					stream: `workspace:${worktreeId}`,
					data: { id: worktreeId, branch }
				},
				{ actor }
			);
		},

		/**
		 * Measures the work in a workspace's worktree against another branch from now on
		 * (FDR-001): `base`, or where work in the repository starts where that is `null`. The
		 * branch stays where it is: this only says where it was forked from.
		 */
		setBase(id: string, base: string | null, actor: string | null = null) {
			const workspace = find(id);
			if (workspace.archivedAt) error(409, 'This workspace is archived');
			if (base !== null) refuseBranch(base);
			const owner = find(workspace.worktreeId);
			// compared with itself, its work would look like none
			if (base !== null && base === owner.worktree?.branch)
				error(400, 'Work can’t be compared with its own branch');
			if (owner.base === base) return;
			store.append(
				{
					type: 'workspace.based',
					stream: `workspace:${owner.id}`,
					data: { id: owner.id, ...(base !== null && { base }) }
				},
				{ actor }
			);
		},

		/**
		 * Notes the branch a daemon says the worktree is on, if that is news: its agent may
		 * have renamed it (as it is asked to) or switched to another. Takes a worktree's ID.
		 */
		onBranch(worktreeId: string, branch: string | null) {
			const known = projection.get().get(worktreeId)?.worktree;
			if (!branch || !known || known.branch === branch) return;
			store.append({
				type: 'workspace.switched',
				stream: `workspace:${worktreeId}`,
				data: { id: worktreeId, branch }
			});
		},

		configure,

		rename,
		retitle,

		brief(id: string) {
			const workspace = projection.get().get(id);
			return (
				workspace && {
					title: workspace.title,
					worktreeId: workspace.worktreeId,
					archivedAt: workspace.archivedAt,
					repoId: workspace.repoId
				}
			);
		},

		/** Set or clear a person's snooze. Waking a descendant wakes its supervisors too. */
		setSnooze(id: string, until: SnoozedUntil, actor: string | null = null) {
			const workspace = find(id);
			if (workspace.archivedAt) error(409, 'This workspace is archived');
			if (
				until === null
					? effectiveSnooze(projection.get(), id) === null
					: workspace.snoozedUntil === until
			)
				return;
			store.append(
				{ type: 'workspace.snoozed', stream: `workspace:${id}`, data: { id, until } },
				{ actor }
			);
		},

		/**
		 * Locks the workspace against archiving, or unlocks it (FDR-015). For people only: the
		 * agent API has no way to do it, so no agent can unlock what it then archives.
		 */
		lock(id: string, locked: boolean, actor: string | null = null) {
			const workspace = find(id);
			if (workspace.archivedAt) error(409, 'This workspace is archived');
			// an agent working alongside goes with the workspace it works in, which is what is locked
			if (workspace.worktreeId !== id) error(409, 'Lock the workspace this agent works in');
			// not while it is busy (being archived, say): its worktree may be on its way out already
			refuseHeld(id);
			if (workspace.locked === locked) return;
			store.append(
				locked
					? { type: 'workspace.locked', stream: `workspace:${id}`, data: { id } }
					: { type: 'workspace.unlocked', stream: `workspace:${id}`, data: { id } },
				{ actor }
			);
		},

		/** Refuses (409) if any of these workspaces is locked against archiving (FDR-015). */
		refuseLocked(ids: string[]) {
			const locked = ids.map(find).find((workspace) => workspace.locked && !workspace.archivedAt);
			if (locked) error(409, `“${locked.title}” is locked. Unlock it to archive it.`);
		},

		/** Dismisses a finished pull request (FDR-029). */
		archiveWork(id: string, pull: string, repoId?: string, actor: string | null = null) {
			const root = find(id);
			if (root.team?.root !== id && !isLegacyOwner(id)) error(409, 'No active team chat');
			if (root.archivedAt) error(409, 'This team is archived');
			if (root.archivedPulls?.includes(teamPullKey(pull, repoId))) return;
			store.append(
				{
					type: 'workspace.workArchived',
					stream: `workspace:${id}`,
					data: { id, pull, ...(repoId && { repoId }) }
				},
				{ actor }
			);
		},

		/** Marks the workspace as done with. Its conversation stays readable. */
		archive(id: string, actor: string | null = null) {
			const workspace = find(id);
			if (workspace.archivedAt) return;
			if (workspace.locked) error(409, `“${workspace.title}” is locked. Unlock it to archive it.`);
			if (workspace.status === 'running') error(409, 'Stop the agent before archiving');
			const requests = childrenOf(id).flatMap((child) =>
				routedQuestions(child, 'parent').map(({ id: question }): GeordiEvent => ({
					type: 'workspace.questionForwarded',
					stream: `workspace:${child.id}`,
					data: { id: child.id, question }
				}))
			);
			store.append(
				[...requests, { type: 'workspace.archived', stream: `workspace:${id}`, data: { id } }],
				{ actor }
			);
		},

		/**
		 * Deletes archived workspaces from the log for good (ADR-012, FDR-014), with everyone
		 * who worked in their worktrees and every agent they started, who must be archived too;
		 * and the images sent to them. Their branches stay. Returns how many
		 * workspaces went, and how many bytes smaller the log got.
		 */
		purge(ids: string[], actor: string | null = null): { purged: number; freed: number } {
			const all = [...projection.get().values()];
			const family = new Map<string, Workspace>();
			const add = (workspace: Workspace) => {
				if (family.has(workspace.id)) return;
				family.set(workspace.id, workspace);
				for (const other of all)
					if (
						(other.worktreeId === workspace.id || starterOf(other) === workspace.id) &&
						other.id !== workspace.id
					)
						add(other);
			};
			ids.forEach((id) => add(find(id)));
			if (!family.size) return { purged: 0, freed: 0 };

			for (const workspace of family.values()) {
				if (!workspace.archivedAt) error(409, `“${workspace.title}” is not archived`);
				refuseHeld(workspace.id);
			}
			// where one of them worked alongside a workspace that stays, it said where that one's worktree is
			const worktrees = [
				...new Set([...family.values()].map((workspace) => workspace.worktreeId))
			].flatMap((id) => {
				const owner = family.has(id) ? undefined : projection.get().get(id);
				return owner?.worktree ? [{ id, ...owner.worktree }] : [];
			});
			// the person's last word to a team that stays may be in what goes
			const teamInputs = [
				...new Set([...family.values()].flatMap(({ team }) => team?.root ?? []))
			].flatMap((root) => {
				const seq = family.has(root) ? undefined : projection.teamInput(root);
				return seq === undefined ? [] : [{ root, seq }];
			});
			const images = imageStore.forget(projection.imagesOnlyIn(new Set(family.keys())));
			const { freed, copy } = store.purge(
				[
					...[...family.keys()].flatMap((id) => projection.streamsOf(id)),
					...[...family.keys()].flatMap(projection.legacyItemStreamsOf),
					...images.streams
				],
				{
					type: 'workspace.purged',
					stream: 'purges',
					data: {
						workspaces: [...family.values()].map(({ id, title, parentId, repoId }) => ({
							repoId,
							...(parentId && { parentId }),
							id,
							title,
							senderTurns: projection.senderTurns(id),
							born: projection.bornAt(id) ?? 0
						})),
						worktrees,
						...(teamInputs.length && { teamInputs })
					}
				},
				{ actor }
			);
			if (review && family.has(review.id)) review = undefined;
			images.release(copy);
			return { purged: family.size, freed };
		},

		/**
		 * Workspaces whose agent has worked in a worktree of their own that we never heard of
		 * (a daemon did not say it made it): idle, so that no turn is making one right now.
		 */
		unplaced() {
			return [...projection.get().values()]
				.filter(
					(workspace) =>
						!workspace.archivedAt &&
						workspace.worktreeId === workspace.id &&
						!workspace.worktree &&
						workspace.resumeId !== null &&
						workspace.status === 'idle' &&
						!workspace.pendingMessages?.length
				)
				.map((workspace) => workspace.id);
		},

		/**
		 * Called when a daemon (re)connects, with the workspaces whose agents are at work as
		 * far as it has told us. Turns we think are running but the daemon doesn't know about
		 * were lost. Turns it runs that we have given up (stopped while it was away, say) are
		 * stopped now: no agent works on unseen. (One that began to work by itself while we
		 * were apart is not among them; it says so next.)
		 */
		reconcile(running: string[]) {
			reconciling = true;
			try {
				catchUp(running);
			} finally {
				reconciling = false;
			}
			// We may have gone away while a slot was free but its agent was held. Those of the
			// turns that were lost are not free.
			const starters = [...projection.get().values()].flatMap((workspace) =>
				!workspace.archivedAt && waitsAt(workspace) ? (starterOf(workspace) ?? []) : []
			);
			for (const starter of new Set(starters)) fillSlots(starter);
		}
	};
}
