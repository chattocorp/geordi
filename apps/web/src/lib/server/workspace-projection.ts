import { workspaceTranscripts } from './workspace-transcripts.ts';
import { applyTodo, emptyTodos, type TodoEvent, type TodoList } from '#lib/todo.ts';
import { childReport } from '#lib/transcript.ts';
import { teamPullKey } from '#lib/review.ts';
import { createTeamThreads, threadState } from './team-threads.ts';
import type { Pill } from '@geordi/ui/pills';
import type { SnoozedUntil } from '#lib/snooze.ts';
import type { WorkspaceAction } from '@geordi/ui/actions';
import { lineOf } from '#lib/family.ts';
import { addUsage } from '#lib/tokens.ts';
import { promptTitle } from '#lib/prompt-title.ts';
import { isExternal } from './agent-access.ts';
import { worktreeHints } from './worktree-hints.ts';
import { finished, outline as turnOutline } from './details.ts';
import type { Source } from '@geordi/ui/tools';
import { codexLoginNeeded, sameAgentSettings } from '@geordi/protocol';
import type {
	PresetRef,
	Agent,
	AgentEvent,
	AgentPlan,
	Compaction,
	AgentSettings,
	ContextUsage,
	SubagentState,
	SubagentUpdate,
	Question,
	ToolDiff,
	ToolInfo,
	WorktreeHint,
	TurnUsage,
	TurnDiff
} from '@geordi/protocol';
import type { TurnEnd } from '../attention.ts';
import type { EventStore, GeordiEvent } from './events/index.ts';
import {
	createUpcaster,
	legacyState,
	isItemEvent,
	plainFailure,
	type CurrentEvent,
	type CurrentItemEvent
} from './legacy.ts';
import { legacyOutline, outlineState } from './legacy-outline.ts';

/*
 * The workspaces as the event log has them (ADR-001): their events, their state, and the
 * reducer that makes one of the other. What is done with workspaces is in `workspaces.ts`.
 */

export type SenderDetails = { agent: Agent } & Pick<AgentSettings, 'model' | 'effort'>;
type SenderTurn = { seq: number; details: SenderDetails };

export type ActionId = WorkspaceAction['id'];
export type ActionTarget = { branch: string; number: string | null };
type WorkspaceStream = `workspace:${string}`;

/** A path anchors an addressed diff comment. A comparison alone is shared discussion. */
export type TeamReference = { path?: string } & (
	| { pull: string; repoId?: string; worktreeId?: string }
	| { worktree: string; branch: string; scope?: 'uncommitted' | 'unpushed' }
);
export type TeamPost = {
	skipped?: true;
	reference?: TeamReference;
	seq: number;
	at: string;
	author: string | null;
	text: string;
	/** One-line description of a handoff for the person following the chat. */
	summary?: string;
	mentions: string[];
	/** Concrete sessions when they differ from the sender or addressees. */
	senderSession?: string;
	recipientSessions?: string[];
	/** Full URLs the posting agent identifies as pull requests it opened. */
	createdPulls?: string[];
	images?: string[];
};
type TeamMember = {
	/** Supervised through start_agent, visible in Work without access to the team's tools. */
	delegated?: true;
	root: string;
	name: string;
	description?: string;
	/** The first workspace is the stable member ID. Older sessions are already primary. */
	memberId?: string;
};
/** An issue a team works on (FDR-031). What it is called and how it stands is asked of its forge. */
export type IssueLink = {
	/** As its forge writes it: what it is known by. */
	url: string;
	number: string;
	repoId: string;
};
export type WorkspacesEvent =
	| {
			type: 'workspace.posted';
			stream: WorkspaceStream;
			data: { id: string; automatic?: true } & Omit<TeamPost, 'seq' | 'at' | 'author'>;
	  }
	| {
			type: 'workspace.created';
			stream: WorkspaceStream;
			data: {
				id: string;
				repoId: string;
				/** Parent directory for this worktree. Older workspaces use the checkout's basename. */
				worktreeParent?: string;
				team?: TeamMember;
				title: string;
				agent: Agent;
				/** The agent settings chosen when the workspace was created. */
				settings?: AgentSettings;
				/** The repository's agent it was started as (FDR-026). */
				preset?: PresetRef;
				/** The workspace whose agent started this one (FDR-002). */
				parentId?: string;
				/** The workspace whose worktree this one works in, if not its own. */
				worktreeId?: string;
				/** The branch its worktree starts from, if not the repository's checked-out one. */
				base?: string;
			};
	  }
	/**
	 * Something the user (or another agent) said to the workspace's agent: it starts a turn,
	 * or steers the one under way (ADR-010).
	 * `queued` marks a message that had been waiting: it is the first one in the queue.
	 * `steered` (from before ADR-010) marks one that had interrupted the agent.
	 */
	| {
			type: 'workspace.message';
			stream: WorkspaceStream;
			data: {
				action?: ActionId;
				id: string;
				text: string;
				images?: string[];
				pills?: Pill[];
				senderName?: string;
				/** A direct handoff, as opposed to a chat ping or an automatic notice. */
				teamDirect?: boolean;
				teamPost?: number;
				threadInput?: number;
				/** The team member whose failed turn this tells the lead of. */
				failureOf?: string;
				queued?: boolean;
				deliveryId?: string;
				/** Historical visibility flags. The conversation now includes every turn. */
				teamSteering?: true;
				teamConversation?: boolean;
				steered?: boolean;
			};
	  }
	/**
	 * From before ADR-010, when steering meant stopping the agent's turn: a message that was
	 * to go out as soon as it had. No longer written; one that steers is a `workspace.message`.
	 */
	| {
			type: 'workspace.steered';
			stream: WorkspaceStream;
			data: { id: string; text: string; images?: string[] };
	  }
	| {
			type: 'workspace.undeliverable';
			stream: WorkspaceStream;
			data: { id: string; deliveryId: string; reason: string };
	  }
	/** A message to send once the agent has finished what it is doing. */
	| {
			type: 'workspace.queued';
			stream: WorkspaceStream;
			data: {
				target?: ActionTarget;
				id: string;
				text: string;
				action?: ActionId;
				images?: string[];
				pills?: Pill[];
				teamDirect?: boolean;
				leadPost?: Pick<TeamPost, 'mentions' | 'reference'>;
				teamPost?: number;
				threadInput?: number;
				failureOf?: string;
				/** Its agent is idle: the message starts it once fewer agents are running (FDR-029). */
				waiting?: true;
				/** It is for a turn of its own: it does not steer the one that a message before it starts. */
				nextTurn?: true;
			};
	  }
	| { type: 'workspace.todo'; stream: WorkspaceStream; data: { id: string; change: TodoEvent } }
	/** The workspace got a better name than the first line of its first message. */
	| { type: 'workspace.titled'; stream: WorkspaceStream; data: { id: string; title: string } }
	/** The complete agent settings for subsequent turns. */
	| {
			type: 'workspace.configured';
			stream: WorkspaceStream;
			data: { id: string; settings: AgentSettings; agent?: Agent };
	  }
	/**
	 * The workspace carries on with new work: its worktree moved to a new branch, off where
	 * work in the repository starts. Its conversation goes on.
	 */
	| { type: 'workspace.continued'; stream: WorkspaceStream; data: { id: string; branch: string } }
	/**
	 * The workspace's worktree turned out to be on another branch than was known: its agent
	 * renamed it, or switched to another. It is what the worktree comes back from.
	 */
	| { type: 'workspace.switched'; stream: WorkspaceStream; data: { id: string; branch: string } }
	/**
	 * Retired: the worktree left a branch whose work was still open upstream, and its agents
	 * were to be told. Geordi shows one branch per workspace now (FDR-024); kept so that
	 * the events replay, and ignored.
	 */
	| {
			type: 'workspace.left';
			stream: WorkspaceStream;
			data: { id: string; from: string; to: string; pull?: string };
	  }
	/**
	 * The worktree's work is to be measured against another branch from now on (FDR-001):
	 * `base`, or where work in the repository starts where that is absent. Its branch stays
	 * where it is. On the stream of the workspace whose worktree it is.
	 */
	| { type: 'workspace.based'; stream: WorkspaceStream; data: { id: string; base?: string } }
	/**
	 * Historical sidebar move. A recorded `parentId` changed the workspace's supervisor
	 * through the old item hierarchy. Reordering alone left supervision as it was.
	 */
	| {
			type: 'workspace.moved';
			stream: WorkspaceStream;
			data: { id: string; before: string | null; parentId?: string | null };
	  }
	| {
			type: 'workspace.scratchpadSaved';
			stream: WorkspaceStream;
			data: { id: string; text: string | null };
	  }
	/** The workspace is done with: out of the lists, its worktree gone, its history kept. */
	| { type: 'workspace.archived'; stream: WorkspaceStream; data: { id: string } }
	/** A person snoozed the workspace, or woke it. */
	| {
			type: 'workspace.snoozed';
			stream: WorkspaceStream;
			data: { id: string; until: SnoozedUntil };
	  }
	/** A person locked the workspace: it can't be archived until they unlock it (FDR-015). */
	| { type: 'workspace.locked'; stream: WorkspaceStream; data: { id: string } }
	| { type: 'workspace.unlocked'; stream: WorkspaceStream; data: { id: string } }
	| { type: 'workspace.restored'; stream: WorkspaceStream; data: { id: string } }
	/** A person dismissed a finished pull request (FDR-029). On the team root. */
	| {
			type: 'workspace.workArchived';
			stream: WorkspaceStream;
			data: { id: string; pull: string; repoId?: string };
	  }
	/** The team works on an issue, or does not after all (FDR-031). On the team root. */
	| { type: 'workspace.issueLinked'; stream: WorkspaceStream; data: { id: string } & IssueLink }
	| {
			type: 'workspace.issueUnlinked';
			stream: WorkspaceStream;
			data: { id: string; url: string };
	  }
	| {
			type: 'workspace.questionForwarded';
			stream: WorkspaceStream;
			data: { id: string; question: string };
	  }
	| {
			type: 'workspace.questionNotified';
			stream: WorkspaceStream;
			data: { id: string; question: string };
	  }
	/** What a person answered to a question the agent asked: one answer per question, in their order. */
	| {
			type: 'workspace.answered';
			stream: WorkspaceStream;
			/** Historical answers have no pending flag and were final when recorded. */
			data: { id: string; question: string; answers: string[]; pending?: true };
	  }
	/**
	 * How full the agent's context was at the end of a turn (or when it said so between
	 * turns). What it says during a turn is only kept in memory: it says it after every step.
	 */
	| { type: 'workspace.usage'; stream: WorkspaceStream; data: { id: string; usage: ContextUsage } }
	/**
	 * What the agent suggests the person say next, now that its turn is over (`null`: it took
	 * it back). Its next turn withdraws it, too.
	 */
	| {
			type: 'workspace.suggested';
			stream: WorkspaceStream;
			data: { id: string; text: string | null };
	  }
	/** A waiting message was taken back; `index` is its place in the queue at the time. */
	| {
			type: 'workspace.dequeued';
			stream: WorkspaceStream;
			data: { id: string; index: number; skipped?: true };
	  }
	/** Whatever the daemon reports, stored verbatim. */
	| {
			type: 'workspace.output';
			stream: WorkspaceStream;
			data: {
				id: string;
				event: AgentEvent;
				cursor?: string;
				/** A question that goes to the parent, or a failure the team's lead is to be told of. */
				toParent?: true;
			};
	  }
	/**
	 * Archived workspaces were deleted from the log for good, their streams with them
	 * (ADR-012). Says what they still mean to the workspaces that stay: that they were
	 * workspaces, from `born` (the `seq` they were created at) on, so what their agents said
	 * elsewhere stays theirs; and the worktree of a workspace that stays, where one of them
	 * worked alongside it and was what said where its worktree is. All in one stream, read
	 * before the replay.
	 */
	| {
			type: 'workspace.purged';
			stream: 'purges';
			data: {
				workspaces: {
					repoId?: string;
					id: string;
					title: string;
					born: number;
					parentId?: string;
					senderTurns?: SenderTurn[];
				}[];
				worktrees: { id: string; path: string; branch: string }[];
				/** The `seq` of the person's last input to each team that stays: it may be deleted. */
				teamInputs?: { root: string; seq: number }[];
			};
	  };

export type SubagentItem = {
	kind: 'subagent';
	id: string;
	at: string;
	title?: string | null;
	description?: string | null;
	state: SubagentState;
	items: (
		| SubagentItem
		| Extract<SubagentUpdate, { kind: 'message' }>
		| Extract<TranscriptItem, { kind: 'tool' }>
	)[];
};

/** Replace only the path to the changed reviewer. Prior edits may still be
 * waiting for delivery to a follower and must keep their original values. */
function subagentEdit(
	items: readonly (TranscriptItem | SubagentItem['items'][number])[],
	[id, ...nested]: string[],
	update: SubagentUpdate,
	at: string,
	seq: number
): [number, number, SubagentItem] {
	const index = items.findIndex((item) => item.kind === 'subagent' && item.id === id);
	const previous = items[index];
	const child: SubagentItem =
		previous?.kind === 'subagent'
			? { ...previous }
			: { kind: 'subagent', id, at, state: 'unknown', items: [] };
	if (nested.length) {
		child.items = child.items.toSpliced(...subagentEdit(child.items, nested, update, at, seq));
	} else if (update.kind === 'info') {
		if (update.title !== undefined) child.title = update.title;
		if (update.description !== undefined) child.description = update.description;
		if (update.state !== undefined) child.state = update.state;
	} else {
		const entryIndex = child.items.findIndex(
			(item) => item.kind === update.kind && item.id === update.id
		);
		const previousEntry = child.items[entryIndex];
		const entry =
			update.kind === 'message'
				? update
				: finished({
						name: 'Tool',
						input: '',
						output: null,
						isError: false,
						at,
						...(previousEntry?.kind === 'tool' && previousEntry),
						...update,
						source: {
							...(previousEntry?.kind === 'tool' && previousEntry.source),
							...(update.input !== undefined && { input: seq }),
							...(update.output !== undefined && { output: seq }),
							...(update.diff && { diff: seq })
						}
					});
		child.items = entryIndex < 0 ? [...child.items, entry] : child.items.with(entryIndex, entry);
	}
	return index < 0 ? [items.length, 0, child] : [index, 1, child];
}

export type TranscriptItem = Item & { teamSeq?: number };
type Item =
	| SubagentItem
	/** `from`: the workspace whose agent said it, where it was not a person. */
	| {
			kind: 'user';
			teamInput?: number;
			teamPost?: number;
			threadInput?: number;
			text: string;
			images?: string[];
			pills?: Pill[];
			at: string;
			from?: string;
			senderDetails?: SenderDetails;
			senderName?: string;
			/** It has the agent resume the turn before, which was cut off from outside. */
			resumes?: true;
	  }
	| { kind: 'text'; id?: string; text: string; at: string }
	| { kind: 'plan'; id: string; plan: AgentPlan; at: string }
	| ({
			kind: 'tool';
			id: string;
			name: string;
			input: string;
			output: string | null;
			isError: boolean;
			diff?: ToolDiff;
			/** Where its input, output and diff are: once it has finished, they are left out here (ADR-022). */
			source?: Source;
			at: string;
	  } & ToolInfo)
	/**
	 * `error` is for the person to read; `detail` is what else is known (an exit code, output).
	 * `interrupted`: the turn was cut off from outside.
	 */
	| { kind: 'error'; error: string; detail?: string; interrupted?: true; at: string }
	/**
	 * A turn ends here (`at`): when it began, where that is known, and what it used, where
	 * its agent said.
	 */
	| {
			kind: 'turn';
			agent?: Agent;
			/** The files and line counts alone; the rest is where `source` says. */
			diff?: TurnDiff;
			source?: Source;
			startedAt?: string;
			usage?: TurnUsage;
			at: string;
	  }
	/**
	 * Something the agent asked the person, which it waits to hear about. `answers` once it
	 * was answered; no longer `open` once it was, or the turn ended without.
	 */
	| {
			kind: 'question';
			id: string;
			questions: Question[];
			blocking?: boolean;
			route?: 'parent' | 'forwarded';
			parentNotified?: true;
			delivery?: 'pending' | 'unconfirmed';
			answers: string[] | null;
			open: boolean;
			/** Its place among all events: what waits for a slot goes in this order. */
			seq?: number;
			at: string;
	  }
	/** The agent compacted its context here (or tried to): a note, said in passing. */
	| ({ kind: 'compaction'; id: string; at: string } & Compaction)
	/** Something that happened to the workspace, said in passing: neither side's words. */
	| { kind: 'note'; text: string; at: string };

export type TranscriptEdit = [index: number, remove: number, ...items: TranscriptItem[]];
export type TranscriptUpdate = TranscriptItem[] | { edits: TranscriptEdit[] };

export type TranscriptFollower = { read(): TranscriptUpdate; close(): void };

type Asked = Extract<TranscriptItem, { kind: 'question' }>;

export function toolById(workspace: Workspace, id: string) {
	return workspace.transcript.findLast(
		(item): item is Extract<TranscriptItem, { kind: 'tool' }> =>
			item.kind === 'tool' && item.id === id
	);
}

/** A message of the current turn, which its agent may still be writing. */
function textById({ transcript }: Workspace, id: string) {
	const item = transcript.findLast(
		(item) => item.kind === 'turn' || (item.kind === 'text' && item.id === id)
	);
	return item?.kind === 'text' ? item : undefined;
}

export function questionById(workspace: Workspace, id: string) {
	return workspace.transcript.findLast(
		(item): item is Asked => item.kind === 'question' && item.id === id
	);
}

function updateAsking(workspace: Workspace) {
	workspace.asking = workspace.transcript.some(
		(item) =>
			item.kind === 'question' && item.open && item.route !== 'parent' && item.blocking !== false
	);
}

export type PendingMessage = {
	threadInput?: number;
	historyEnd?: number;
	deliveryId: string;
	text: string;
	images: string[];
	/** What the turn it begins runs with. A message that steers a turn has none. */
	settings?: AgentSettings;
};

/**
 * What an agent was told in its latest turn. One that was resumed goes on with what it was
 * told before it was cut off. `unacted`: only what it has done nothing about yet.
 */
export function toldIn({ status, transcript }: Workspace, unacted = false) {
	const told: Extract<TranscriptItem, { kind: 'user' }>[] = [];
	let resumed = false;
	let i = status === 'idle' ? transcript.findLastIndex(({ kind }) => kind === 'turn') : -1;
	if (i < 0) i = transcript.length;
	while (i--) {
		const item = transcript[i];
		if (item.kind === 'turn') {
			if (!resumed) break;
			resumed = false;
		} else if (item.kind === 'user') {
			if (item.resumes) resumed = true;
			else told.unshift(item);
		} else if (unacted && item.kind !== 'note' && item.kind !== 'error') break;
	}
	return told;
}

/**
 * Has an agent resume the turn that was cut off (ADR-010), or that Codex refused for want of a
 * login (FDR-030). What it did nothing about yet it
 * is told again, images included: in its session there may be nothing of it. Without a
 * session, it also hears the conversation before that.
 */
function resumption(workspace: Workspace, text: string) {
	const { resumeId, transcript } = workspace;
	const missed = toldIn(workspace, true);
	return {
		text: missed.length
			? `${text}\n\nYou have done nothing yet about what you were told last. It is your current request:\n\n${missed.map((item) => item.text).join('\n\n')}`
			: text,
		images: missed.flatMap((item) => item.images ?? []),
		...(!resumeId && {
			historyEnd: missed.length ? transcript.indexOf(missed[0]) : transcript.length
		})
	};
}

/** `at`: when the turn failed. `hardwareKey`: whether the account asks for one. */
export type NeedsCodexLogin = { at: string; hardwareKey: boolean };

export type Status = 'running' | 'idle';

/**
 * A piece of work: one conversation with one agent, in a worktree on its own branch
 * (FDR-001). A workspace started by another workspace's agent may work in that one's
 * worktree instead of its own.
 */
export type Workspace = {
	team?: TeamMember;
	posts?: TeamPost[];
	todos?: TodoList;
	/** Team pull request keys (`teamPullKey`) that were dismissed. */
	archivedPulls?: string[];
	/** The issues it works on (FDR-031), in the order they were linked. */
	linkedIssues?: IssueLink[];
	activeAction?: ActionId;
	queuedPills?: Pill[][];
	queuedActions?: ({ id: ActionId; seq: number; target?: ActionTarget } | null)[];
	queuedTeam?: {
		leadPost?: Pick<TeamPost, 'mentions' | 'reference'>;
		direct?: boolean;
		post?: number;
		threadInput?: number;
		/** Since when it waits to start its idle agent, for want of a slot. A turn's end clears it. */
		waiting?: { seq: number; at: string };
		nextTurn?: true;
	}[];
	/**
	 * The `seq` of the latest input or start of a turn (for a team's lead, also of a person's
	 * word to a teammate that had to wait), and of the latest end of one that failed or was
	 * stopped.
	 */
	turnSeq?: number;
	failedSeq?: number;
	outputCursor?: string;
	pendingMessages?: PendingMessage[];
	/** When the turn that is running began, for the `turn` item that ends it. */
	turnStartedAt?: string;
	id: string;
	repoId: string;
	worktreeParent?: string;
	title: string;
	/** Whether someone chose a name for this workspace. */
	named: boolean;
	manuallyNamed?: boolean;
	/** Session titles can replace the initial prompt only once. */
	sessionTitleUsed?: boolean;
	agent: Agent;
	/** The agent settings for its next turn. */
	settings: AgentSettings;
	/**
	 * What its CLI was started with, where `settings` has changed since. It holds while a turn
	 * or something in the background runs: a message to an idle agent starts the CLI anew.
	 * A message that steers a turn or waited for its end can reach either CLI: the first output
	 * of a new one settles that.
	 */
	runningSettings?: AgentSettings;
	/** The repository's agent it was started as (FDR-026). */
	preset?: PresetRef;
	status: Status;
	/** Whether its agent has asked the person something, and waits for the answer. */
	asking: boolean;
	/** How its latest turn ended; `null` while one is running, and before the first. */
	lastTurn: TurnEnd | null;
	/** Why its latest turn failed, for the person to read; absent unless `lastTurn` is `failed`. */
	failure?: string;
	/** Whether its latest turn was cut off from outside (ADR-010), a failure the person can resume. */
	interrupted?: true;
	/** That its latest turn failed because Codex needs the person to sign in again (FDR-030). */
	needsCodexLogin?: NeedsCodexLogin;
	/** Whether a turn of its failed, and it has completed none since. */
	recovering?: true;
	/** Whether its team's lead is still to be told that its latest turn failed. */
	failureUntold?: true;
	/** How full its agent's context is, as it last said; `null` before it has. */
	usage: ContextUsage | null;
	/** Token counts reported at the end of turns in this conversation. */
	tokenUsage?: TurnUsage;
	/** What its agent suggests the person say next; `null` if nothing. */
	suggestion: string | null;
	/**
	 * The workspace that supervises this one (FDR-016), or `null` for a root workspace.
	 */
	parentId: string | null;
	/** Whether a workspace agent started this one, including workspaces moved by the former outliner. */
	agentStarted: boolean;
	/**
	 * The external client (its grant) that supervises this workspace.
	 */
	startedBy: string | null;
	/** The workspace whose worktree this one works in: its own ID, unless it shares another's. */
	worktreeId: string;
	/** The branch the worktree started from, if not the repository's checked-out one. */
	base: string | null;
	worktree: { path: string; branch: string } | null;
	/** The agent CLI's session ID, for resuming the conversation. */
	resumeId: string | null;
	/** The next provider needs the conversation until it has a session of its own. */
	needsHistory?: boolean;
	/** Messages waiting for the agent to finish its turn, in the order they will be sent. */
	queue: string[];
	attachments: { queue: string[][] };
	/** The new branch to brief the agent about with its next message. */
	branchToAnnounce: string | null;
	/** Who sent the messages that wait, in step with `queue`: workspace IDs, `null` for people. */
	sentBy: { queue: (string | null)[]; details: (SenderDetails | null)[] };
	/** Children that have sent this workspace a message, including queued messages. */
	childSenders?: Record<string, string>;
	/** When the workspace was archived; `null` while it is in use. */
	archivedAt: string | null;
	/** Saved before removing the worktree, on the owner's stream only. */
	savedScratchpad?: string;
	/** The deadline a person set on this workspace. Supervisors can also snooze it. */
	snoozedUntil: SnoozedUntil;
	/** Whether a person locked it against archiving (FDR-015). */
	locked: boolean;
	createdAt: string;
	updatedAt: string;
	transcript: TranscriptItem[];
};

/** Since when messages wait for its idle agent to get a slot; `undefined` if none does. */
export function waitsSince({ status, queuedTeam }: Workspace): number | undefined {
	const waiting = queuedTeam?.flatMap((queued) => queued.waiting?.seq ?? []);
	return status === 'idle' && waiting?.length ? Math.min(...waiting) : undefined;
}

export const memberId = (session: Workspace) => session.team?.memberId ?? session.id;

// Before deliveries carried their origin, the forge wrapped pings and question
// notices in instructions. Neither is a second message from the sender.
function isDirect(text: string, sender: Workspace, direct?: boolean) {
	// Older automatic completion notices to a lead also carried teamDirect.
	if (sender.team?.delegated && childReport({ text, from: sender.id })) return false;
	if (direct !== undefined) return direct;
	const ping = `Team chat ping from ${sender.team?.name} (${memberId(sender)})`;
	if (text.startsWith(`${ping}:\n`) || text.startsWith(`${ping}, worktree ${sender.worktreeId}:\n`))
		return false;
	return !(
		text.startsWith('Your agent “') &&
		text.includes(`” (${sender.id}) needs your decision on request `)
	);
}

function initialWorkspace(
	created: Extract<CurrentEvent, { type: 'workspace.created' }>['data'],
	at: string,
	actor: string | null = null
): Workspace {
	const { parentId = null, worktreeId = created.id, base = null, settings = {}, ...data } = created;
	return {
		...data,
		named: false,
		settings,
		status: 'idle',
		asking: false,
		lastTurn: null,
		usage: null,
		suggestion: null,
		parentId,
		agentStarted: parentId !== null,
		startedBy: actor && isExternal(actor) ? actor : null,
		worktreeId,
		base,
		worktree: null,
		resumeId: null,
		queue: [],
		attachments: { queue: [] },
		sentBy: { queue: [], details: [] },
		branchToAnnounce: null,
		archivedAt: null,
		snoozedUntil: null,
		locked: false,
		createdAt: at,
		updatedAt: at,
		transcript: []
	};
}

/** What an agent is told, with its next message, after its workspace was continued. */
const continuedBriefing = (branch: string) =>
	`(A note from Geordi, not from the person: since your last turn, this workspace was continued. Its working directory is now on a new branch, \`${branch}\`, which starts from the latest state of the repository's main branch. What you did before is not on it unless it was merged; your earlier branch still exists. Look at the files as they are now before you rely on what you remember of them.)`;

type TeamQuestion = { seq: number; request: Asked };

// Bump the checkpoint version when a replay would produce different state (ADR-021).
function workspaceState() {
	return {
		workspaces: new Map<string, Workspace>(),
		// In-flight turns resume directly, including partial tool calls and questions.
		running: new Map<string, TranscriptItem[]>(),
		// A base change can name someone whose own stream is unavailable on a single read.
		baseAuthors: new Map<string, Map<number, string>>(),
		legacy: legacyState(),
		outline: outlineState(),
		threads: threadState(),
		/**
		 * Who steered a workspace's agent in the way of before ADR-010 (`workspace.steered`), until
		 * the message that came of it: only ever set while old events are replayed.
		 */
		steerers: new Map<string, string | null>(),
		// The first session of an old workspace could have a different ID.
		sessionStreams: new Map<string, string>(),
		// All sessions sharing a checkout contribute to its history, including
		// checkouts created and removed in a single turn. Rebuilt on replay.
		checkouts: new Map<string, WorktreeHint[]>(),
		// Only questions addressed to the person belong in the chat. Index them as
		// they change so a live update need not scan every session's transcript.
		teamQuestions: new Map<string, Map<string, TeamQuestion>>(),
		// Deliveries per pair of sessions, in either direction, by team: the person's input
		// resets the whole team. Replaying a single archived transcript must not change them.
		teamDeliveries: new Map<string, Map<string, number>>(),
		// The person's last input to each team. Known before replay where a purge deleted it.
		teamInputs: new Map<string, number>(),
		// Keep direct deliveries with the receiving session, separate from published
		// posts. Only the person's timeline includes them, never read_chat.
		handoffs: new Map<string, TeamPost[]>(),
		// Branch notices from other checkouts belong in the person's timeline only.
		continuations: new Map<string, { seq: number; at: string; text: string }[]>(),
		// Keep link discovery off the full transcript on every live update.
		replyCandidates: new Map<string, string[]>(),
		// A team post and its recipients' messages can reference the same image.
		// Also count messages withdrawn or still queued at archive.
		attachedImages: new Map<string, Set<string>>(),
		// Sender attribution on a later replay must reflect who existed at the time.
		born: new Map<
			string,
			{ seq: number; parentId?: string; agent?: Agent; purgedTitle?: string }
		>(),
		// Where people moved workspaces (FDR-016), for whose child a sender was at the time.
		parents: new Map<string, { seq: number; parentId: string | null }[]>(),
		// Archived transcripts replay one stream. Keep the settings used by each sender's
		// turns so a message can still resolve them at its original event sequence.
		senderTurns: new Map<string, SenderTurn[]>()
	};
}

/**
 * The workspaces projection. Mutates in place (O(1) per event during replay); whoever hands
 * a workspace out gives a copy. Also tells followers of a transcript each edit made to it.
 */
export function createWorkspaceProjection(store: EventStore<GeordiEvent>) {
	const cache = store.checkpoint('workspaces', 5, workspaceState);
	const {
		running,
		baseAuthors,
		steerers,
		sessionStreams,
		checkouts,
		teamQuestions,
		teamDeliveries,
		teamInputs,
		handoffs,
		continuations,
		replyCandidates,
		attachedImages,
		born,
		parents,
		senderTurns
	} = cache.state;
	const listeners = new Map<string, Set<(edit: TranscriptEdit) => void>>();
	// During replay or a batched append SQLite already contains the current event
	// and possibly later ones. Restore only the prefix the reducer has seen.
	let through = cache.after;
	const transcripts = workspaceTranscripts(
		(workspace) => rebuild(workspace, through + 1),
		(id) => listeners.has(id)
	);
	for (const workspace of cache.state.workspaces.values())
		transcripts.attach(workspace, running.get(workspace.id));
	function resetDeliveries(root: string, seq: number) {
		teamDeliveries.delete(root);
		teamInputs.set(root, Math.max(seq, teamInputs.get(root) ?? 0));
	}
	const pairOf = (a: string, b: string) => [a, b].sort().join(' ');
	const deliveriesBetween = (root: string, a: string, b: string) =>
		teamDeliveries.get(root)?.get(pairOf(a, b)) ?? 0;
	function countDelivery(root: string, from: string, to: string, seq: number) {
		if (seq < (teamInputs.get(root) ?? 0)) return;
		const pairs = teamDeliveries.get(root) ?? new Map<string, number>();
		teamDeliveries.set(root, pairs.set(pairOf(from, to), deliveriesBetween(root, from, to) + 1));
	}
	const threads = createTeamThreads(cache.state.threads);
	function indexQuestion(id: string, seq: number, item: Asked) {
		if (!item.open && !item.answers) {
			teamQuestions.get(id)?.delete(item.id);
			return;
		}
		const questions = teamQuestions.get(id) ?? new Map<string, TeamQuestion>();
		// Once answered, omit the unused choices from subsequent live updates.
		const request = item.open
			? item
			: {
					...item,
					questions: item.questions.map((q) => ({ ...q, options: [] }))
				};
		// Keep the position of the question (or its forwarding) when it is answered.
		questions.set(item.id, { seq: questions.get(item.id)?.seq ?? seq, request });
		teamQuestions.set(id, questions);
	}
	function parentAt(id: string, seq: number) {
		const moved = parents.get(id)?.findLast((each) => each.seq <= seq);
		return moved ? moved.parentId : born.get(id)?.parentId;
	}

	function beginTurn(workspace: Workspace, at: string, seq: number, restoring: boolean) {
		if (!restoring && workspace.status !== 'running') {
			running.set(workspace.id, workspace.transcript);
			const history = senderTurns.get(workspace.id) ?? [];
			const previous = history.at(-1)?.details;
			const { model, effort } = workspace.settings;
			if (
				!previous ||
				previous.agent !== workspace.agent ||
				previous.model !== model ||
				previous.effort !== effort
			) {
				history.push({ seq, details: { agent: workspace.agent, model, effort } });
				senderTurns.set(workspace.id, history);
			}
		}
		if (workspace.status !== 'running') {
			workspace.turnStartedAt = at;
			// A retry goes on with what the turn that failed was asked.
			if (!restoring && workspace.activeAction !== 'retry') threads.moveOn(workspace);
		}
		workspace.turnSeq = seq;
		workspace.status = 'running';
		workspace.lastTurn = null;
		delete workspace.failure;
		delete workspace.interrupted;
		delete workspace.needsCodexLogin;
		delete workspace.failureUntold;
		// what it suggested was for the turn that ended, not for this one
		workspace.suggestion = null;
	}
	const detailsAt = (sender: string | null, seq: number) =>
		sender ? senderTurns.get(sender)?.findLast((turn) => turn.seq <= seq)?.details : undefined;

	function apply(
		workspaces: Map<string, Workspace>,
		event: CurrentEvent,
		at: string,
		actor: string | null,
		seq: number,
		steering = steerers,
		restoring = false
	) {
		/** Wakes a workspace and those that started it. */
		const wake = (id: string) => {
			for (const each of lineOf(workspaces, id)) each.snoozedUntil = null;
		};
		if (event.type === 'workspace.created') {
			const workspace = initialWorkspace(
				{ ...event.data, title: promptTitle(event.data.title) },
				at,
				actor
			);
			// A delegation across repositories owns a separate checkout. Derive its
			// place in Work from the parent so old conversations replay the same way.
			const parent = workspace.parentId && workspaces.get(workspace.parentId);
			if (
				!workspace.team &&
				parent &&
				parent.team &&
				(parent.repoId !== workspace.repoId || parent.team.delegated)
			) {
				const root = parent.team.root;
				const used = new Set(
					[...workspaces.values()].filter((w) => w.team?.root === root).map((w) => w.team?.name)
				);
				const label = workspace.preset?.label ?? workspace.repoId;
				let name = label;
				for (let n = 2; used.has(name); n++) name = label + '-' + n;
				workspace.team = { root, name, delegated: true };
			}
			transcripts.attach(workspace);
			workspaces.set(workspace.id, workspace);
			return;
		}

		if (event.type === 'workspace.purged') {
			for (const { id } of event.data.workspaces) {
				workspaces.delete(id);
				sessionStreams.delete(id);
				checkouts.delete(id);
				teamQuestions.delete(id);
				teamDeliveries.delete(id);
				teamInputs.delete(id);
				handoffs.delete(id);
				continuations.delete(id);
				threads.remove(id);
				replyCandidates.delete(id);
				attachedImages.delete(id);
				listeners.delete(id);
				running.delete(id);
				baseAuthors.delete(id);
				transcripts.drop(id);
			}
			for (const { id, path, branch } of event.data.worktrees) {
				const owner = workspaces.get(id);
				if (owner) owner.worktree = { path, branch };
			}
			return;
		}

		if (event.type === 'workspace.moved') return; // consumed by legacy replay
		// not something that happened in it: it leaves its place in the lists alone
		if (event.type === 'workspace.usage') {
			const measured = workspaces.get(event.data.id);
			if (measured) measured.usage = event.data.usage;
			return;
		}
		if (event.type === 'workspace.suggested') {
			const suggesting = workspaces.get(event.data.id);
			if (suggesting) suggesting.suggestion = event.data.text;
			return;
		}
		if (event.type === 'workspace.locked' || event.type === 'workspace.unlocked') {
			const locking = workspaces.get(event.data.id);
			if (locking) locking.locked = event.type === 'workspace.locked';
			return;
		}
		if (event.type === 'workspace.snoozed') {
			const { id, until } = event.data;
			if (until === null) wake(id);
			else {
				const marked = workspaces.get(id);
				if (marked) marked.snoozedUntil = until;
			}
			return;
		}

		const workspace = workspaces.get(event.data.id);
		if (!workspace) return;
		workspace.updatedAt = at;
		if (event.type === 'workspace.posted') {
			const {
				text,
				summary,
				mentions,
				senderSession,
				recipientSessions,
				images,
				createdPulls,
				reference
			} = event.data;
			if (!restoring) {
				if (actor === null) resetDeliveries(workspace.id, seq);
				else if (mentions.length)
					for (const to of recipientSessions ?? mentions)
						countDelivery(workspace.id, senderSession ?? actor, to, seq);
			}
			(workspace.posts ??= []).push({
				seq,
				at,
				author: actor,
				text,
				...(summary && { summary }),
				mentions,
				...(senderSession && { senderSession }),
				...(recipientSessions && { recipientSessions }),
				...(createdPulls?.length && { createdPulls }),
				...(reference && { reference }),
				...(images?.length && { images })
			});
			if (!restoring && actor)
				threads.posted(senderSession ?? actor, workspace.posts.at(-1)!, workspace.id);
			return;
		}
		const { id } = workspace;
		const edit = (index: number, remove: number, ...items: TranscriptItem[]) => {
			const { transcript } = workspace;
			// Merge the lead's normal transcript with team events in log order, even
			// when timestamps tie. Replacing a tool result keeps its original place.
			if (workspace.team?.root === id)
				for (const item of items)
					item.teamSeq ??= (remove ? transcript[index]?.teamSeq : undefined) ?? seq;
			transcript.splice(index, remove, ...items);
			if (restoring) return;
			if (workspace.team && !remove && items.length === 1) threads.append(workspace, items[0]);
			if (workspace.team)
				for (const item of items)
					if (item.kind === 'question' && item.route !== 'parent') indexQuestion(id, seq, item);
			for (const listener of listeners.get(id) ?? []) listener([index, remove, ...items]);
		};
		const append = (item: TranscriptItem) => edit(workspace.transcript.length, 0, item);
		/** Whether `sender` is an agent (a workspace, or an external client) rather than a person. */
		const byAgent = (sender: string | null): sender is string =>
			!!sender && (isExternal(sender) || (born.get(sender)?.seq ?? Infinity) <= seq);
		const rememberChild = (sender: string | null, name?: string) => {
			if (sender && parentAt(sender, seq) === id) {
				(workspace.childSenders ??= {})[sender] =
					name ??
					workspaces.get(sender)?.title ??
					workspace.childSenders[sender] ??
					born.get(sender)?.purgedTitle ??
					'Child agent';
			}
		};

		/** A person prompted it: wake it, with the workspace whose worktree it works in. */
		const prompted = () => {
			wake(workspace.id);
			wake(workspace.worktreeId);
		};
		const replace = (item: TranscriptItem, next: TranscriptItem) =>
			edit(workspace.transcript.indexOf(item), 1, next);
		function closeQuestion(question: Asked) {
			if (question.open || question.delivery === 'pending')
				replace(question, {
					...question,
					open: false,
					...(question.delivery === 'pending' && { delivery: 'unconfirmed' })
				});
		}

		if (event.type === 'workspace.todo') {
			workspace.todos = applyTodo(workspace.todos ?? emptyTodos, event.data.change);
			return;
		}
		if (event.type === 'workspace.titled') {
			workspace.title = event.data.title;
			// a title someone chose, as opposed to one its agent's session goes by
			if (actor) workspace.named = true;
			// A prompt title for an empty workspace arrives before its first message.
			else if (workspace.transcript.length) workspace.sessionTitleUsed = true;
			if (actor === 'person') workspace.manuallyNamed = true;
			return;
		}
		if (event.type === 'workspace.configured') {
			if (event.data.agent && event.data.agent !== workspace.agent) {
				workspace.agent = event.data.agent;
				workspace.resumeId = null;
				workspace.needsHistory = true;
				workspace.usage = null;
				workspace.suggestion = null;
				delete workspace.needsCodexLogin;
				delete workspace.runningSettings;
			} else {
				const running = workspace.runningSettings ?? workspace.settings;
				if (sameAgentSettings(running, event.data.settings)) delete workspace.runningSettings;
				else workspace.runningSettings = running;
			}
			workspace.settings = event.data.settings;
			return;
		}
		if (event.type === 'workspace.continued') {
			const { branch } = event.data;
			// everyone who works in that worktree is on the new branch, measured against where it starts
			for (const other of workspaces.values()) {
				if (other.worktreeId !== workspace.worktreeId) continue;
				other.base = null;
				// A new branch must not replace the original session title.
				other.sessionTitleUsed = true;
				other.branchToAnnounce = other.id === actor ? null : branch;
			}
			const owner = workspaces.get(workspace.worktreeId);
			if (owner?.worktree) owner.worktree = { ...owner.worktree, branch };
			if (!restoring && workspace.team && workspace.team.root !== id) {
				const notes = continuations.get(id) ?? [];
				notes.push({
					seq,
					at,
					text: `${workspace.team.name} continued on a new branch, ${branch}`
				});
				continuations.set(id, notes);
			}
			append({ kind: 'note', text: `Continued on a new branch, ${branch}`, at });
			return;
		}
		if (event.type === 'workspace.based') {
			for (const other of workspaces.values())
				if (other.worktreeId === workspace.worktreeId) other.base = event.data.base ?? null;
			// what the changes are shown against is what is reviewed: nobody changes it unseen
			const author = byAgent(actor) ? workspaces.get(actor) : undefined;
			const name = byAgent(actor)
				? (baseAuthors.get(id)?.get(seq) ?? author?.team?.name ?? author?.title ?? 'an agent')
				: null;
			if (!restoring && name) {
				const authors = baseAuthors.get(id) ?? new Map<number, string>();
				baseAuthors.set(id, authors.set(seq, name));
			}
			const base = event.data.base;
			append({
				kind: 'note',
				text: workspace.team
					? `${name ?? 'You'} changed the base branch to ${base ?? 'the default branch'}`
					: `Base branch is now ${base ?? 'the main branch'}${name ? ', as ' + name + ' said' : ''}`,
				at
			});
			return;
		}
		if (event.type === 'workspace.left') return;
		if (event.type === 'workspace.switched') {
			if (workspace.worktree)
				workspace.worktree = { ...workspace.worktree, branch: event.data.branch };
			return;
		}
		if (event.type === 'workspace.workArchived') {
			(workspace.archivedPulls ??= []).push(teamPullKey(event.data.pull, event.data.repoId));
			return;
		}
		if (event.type === 'workspace.issueLinked') {
			const { url, number, repoId } = event.data;
			(workspace.linkedIssues ??= []).push({ url, number, repoId });
			return;
		}
		if (event.type === 'workspace.issueUnlinked') {
			const { url } = event.data;
			workspace.linkedIssues = workspace.linkedIssues?.filter((issue) => issue.url !== url);
			return;
		}
		if (event.type === 'workspace.scratchpadSaved') {
			if (event.data.text) workspace.savedScratchpad = event.data.text;
			else delete workspace.savedScratchpad;
			return;
		}
		if (event.type === 'workspace.restored') {
			delete workspace.savedScratchpad;

			workspace.archivedAt = null;
			return;
		}
		if (event.type === 'workspace.archived') {
			workspace.archivedAt = at;
			if (!restoring) transcripts.drop(id);
			workspace.queue = [];
			delete workspace.queuedActions;
			delete workspace.queuedTeam;
			delete workspace.queuedPills;
			workspace.attachments.queue = [];
			workspace.sentBy.queue = [];
			workspace.sentBy.details = [];
			return;
		}
		// Count direct messages and thread replies at submission. A post already
		// accounted for all its recipients, and draining a queue is not new input.
		if (
			!restoring &&
			workspace.team &&
			(event.type === 'workspace.queued' ||
				(event.type === 'workspace.message' && !event.data.queued && !event.data.steered)) &&
			!event.data.teamPost
		) {
			const { root } = workspace.team;
			if (actor === null) resetDeliveries(root, seq);
			else {
				const source = workspaces.get(actor);
				if (source?.team?.root === root && isDirect(event.data.text, source, event.data.teamDirect))
					countDelivery(root, actor, workspace.id, seq);
			}
		}
		if (
			(event.type === 'workspace.message' || event.type === 'workspace.queued') &&
			event.data.failureOf
		)
			delete workspaces.get(event.data.failureOf)?.failureUntold;
		if (event.type === 'workspace.queued') {
			const { action, pills, waiting } = event.data;
			// Whoever gives out new work carries on without those that were interrupted.
			const lead = waiting && actor === null && workspaces.get(workspace.parentId ?? '');
			if (lead) lead.turnSeq = seq;
			// What failed is taken up again before anything that waited for its end.
			const place = waiting && action === 'retry' ? 0 : workspace.queue.length;
			if (workspace.team)
				(workspace.queuedTeam ??= []).splice(place, 0, {
					...(event.data.leadPost && { leadPost: event.data.leadPost }),
					direct: event.data.teamDirect,
					post: event.data.teamPost,
					threadInput: event.data.threadInput,
					...(waiting && { waiting: { seq, at } }),
					...(event.data.nextTurn && { nextTurn: true as const })
				});
			if (action || workspace.queuedActions)
				(workspace.queuedActions ??= Array(workspace.queue.length).fill(null)).splice(
					place,
					0,
					action ? { id: action, seq, target: event.data.target } : null
				);
			if (pills || workspace.queuedPills)
				(workspace.queuedPills ??= Array.from({ length: workspace.queue.length }, () => [])).splice(
					place,
					0,
					pills ?? []
				);
			workspace.queue.splice(place, 0, event.data.text);
			workspace.attachments.queue.splice(place, 0, event.data.images ?? []);
			workspace.sentBy.queue.splice(place, 0, actor);
			workspace.sentBy.details.splice(place, 0, detailsAt(actor, seq) ?? null);
			rememberChild(actor);
			if (!byAgent(actor)) prompted();
			return;
		}
		if (event.type === 'workspace.dequeued') {
			const queued = workspace.queuedTeam?.splice(event.data.index, 1)[0];
			if (event.data.skipped && queued?.post && workspace.team) {
				const post = workspaces.get(workspace.team.root)?.posts?.find((p) => p.seq === queued.post);
				if (post) post.skipped = true;
			}
			workspace.queuedActions?.splice(event.data.index, 1);
			workspace.queuedPills?.splice(event.data.index, 1);
			workspace.queue.splice(event.data.index, 1);
			workspace.attachments.queue.splice(event.data.index, 1);
			workspace.sentBy.queue.splice(event.data.index, 1);
			workspace.sentBy.details.splice(event.data.index, 1);
			return;
		}
		if (event.type === 'workspace.steered') {
			steering.set(workspace.id, actor);
			return;
		}
		if (
			event.type === 'workspace.questionForwarded' ||
			event.type === 'workspace.questionNotified'
		) {
			const asked = questionById(workspace, event.data.question);
			if (asked?.open && asked.route === 'parent') {
				replace(
					asked,
					event.type === 'workspace.questionForwarded'
						? { ...asked, route: 'forwarded' }
						: { ...asked, parentNotified: true }
				);
				updateAsking(workspace);
			}
			return;
		}
		if (event.type === 'workspace.answered') {
			const question = questionById(workspace, event.data.question);
			if (question && (question.open || !event.data.pending)) {
				if (!restoring && workspace.team && actor === null)
					resetDeliveries(workspace.team.root, seq);
				replace(question, {
					...question,
					answers: event.data.answers,
					open: false,
					...(event.data.pending && { delivery: 'pending' })
				});
				updateAsking(workspace);
			}
			return;
		}
		if (event.type === 'workspace.undeliverable') {
			workspace.pendingMessages = workspace.pendingMessages?.filter(
				(m) => m.deliveryId !== event.data.deliveryId
			);
			if (!restoring) threads.undeliverable(id, event.data.deliveryId);
			append({ kind: 'error', error: event.data.reason, at });
			return;
		}
		if (event.type === 'workspace.message') {
			const threadInput = event.data.queued
				? workspace.queuedTeam?.[0]?.threadInput
				: event.data.threadInput;
			// Codex may never have heard what it was told when it had no login to open a session with.
			const resumes =
				event.data.action === 'retry' && !!(workspace.interrupted || workspace.needsCodexLogin);
			// Only a message to an idle agent is sure to start the CLI anew. One that steers a turn,
			// or waited for its end, can still reach the old CLI: the first output of a new one
			// settles that. A turn that an agent starts unasked runs in the old one too.
			if (
				workspace.status !== 'running' &&
				!event.data.queued &&
				!workspace.pendingMessages?.length
			)
				delete workspace.runningSettings;
			if (event.data.deliveryId)
				(workspace.pendingMessages ??= []).push({
					deliveryId: event.data.deliveryId,
					...(threadInput && { threadInput }),
					...(workspace.needsHistory &&
						workspace.status === 'idle' && { historyEnd: workspace.transcript.length }),
					text: workspace.branchToAnnounce
						? continuedBriefing(workspace.branchToAnnounce) + '\n\n' + event.data.text
						: event.data.text,
					images: event.data.images ?? [],
					...(workspace.status !== 'running' && { settings: workspace.settings }),
					...(resumes && resumption(workspace, event.data.text))
				});
			// said by whoever queued it, or steered with it, or says it now
			let sender = actor;
			let direct = event.data.teamDirect;
			let post = event.data.teamPost;
			const queuedDetails = event.data.queued ? workspace.sentBy.details.shift() : undefined;
			workspace.activeAction = event.data.action;
			if (event.data.queued) {
				const queued = workspace.queuedTeam?.shift();
				direct = queued?.direct;
				post = queued?.post;
				if (queued?.leadPost) {
					post = seq;
					(workspace.posts ??= []).push({
						seq,
						at,
						author: null,
						text: event.data.text,
						...queued.leadPost,
						...(event.data.images?.length && { images: event.data.images })
					});
				}
				workspace.activeAction = workspace.queuedActions?.shift()?.id;
				workspace.queuedPills?.shift();
				workspace.queue.shift();
				workspace.attachments.queue.shift();
				sender = workspace.sentBy.queue.shift() ?? null;
			}
			if (event.data.steered) {
				sender = steering.get(workspace.id) ?? null;
				steering.delete(workspace.id);
			}
			beginTurn(workspace, at, seq, restoring);
			workspace.branchToAnnounce = null; // it went out with this message
			// an agent's word is marked as such; a person's is the rule
			const from = byAgent(sender) ? sender : undefined;
			if (!restoring && workspace.team && from && from !== id) {
				const source = workspaces.get(from);
				if (
					source?.team?.root === workspace.team.root &&
					isDirect(event.data.text, source, direct)
				) {
					const messages = handoffs.get(id) ?? [];
					messages.push({
						seq,
						at,
						text: event.data.text,
						author: memberId(source),
						mentions: [memberId(workspace)],
						...(source.team.memberId && { senderSession: from }),
						...(workspace.team.memberId && { recipientSessions: [id] })
					});
					handoffs.set(id, messages);
					threads.posted(from, messages.at(-1)!, workspace.team.root);
					post = seq;
				}
			}
			if (workspace.team) {
				if (!restoring) threads.finish(workspace, at, threadInput);
				// A restored transcript has only its own stream. Direct handoffs
				// were indexed during the original, multi-workspace replay.
				if (restoring && from && !post && handoffs.get(id)?.some((h) => h.seq === seq)) post = seq;
				const root = workspace.team.root;
				// Old posts went straight to their recipients in order. Never guess from
				// a name, timestamp or matching text elsewhere in the history.
				if (!post && !threadInput && !event.data.queued) {
					const previous = workspaces.get(root)?.posts?.at(-1);
					if (previous && (previous.senderSession ?? previous.author) === sender) {
						const recipients =
							previous.recipientSessions ??
							(previous.mentions.length ? previous.mentions : sender ? [] : [root]);
						if (
							recipients[seq - previous.seq - 1] === id &&
							(sender
								? direct !== true && event.data.text.endsWith('\n' + previous.text)
								: event.data.text === previous.text)
						)
							post = previous.seq;
					}
				}
				if (!restoring) {
					if (threadInput) threads.resume(id, threadInput, at);
					else if (post) threads.begin(workspace, at, post, seq, sender, event.data.deliveryId);
				}
			}
			const senderDetails = event.data.queued ? queuedDetails : detailsAt(sender, seq);
			if (!from) prompted();
			else rememberChild(from, event.data.senderName);
			append({
				kind: 'user',
				...(workspace.team && { teamInput: seq }),
				...(workspace.team?.root === id && post && { teamPost: post }),
				...(threadInput && { threadInput }),
				...(resumes && { resumes: true as const }),
				text: event.data.text,
				...(event.data.pills?.length && { pills: event.data.pills }),
				...(event.data.images?.length && { images: event.data.images }),
				at,
				...(from && { from }),
				...(senderDetails && { senderDetails }),
				...(event.data.senderName && { senderName: event.data.senderName })
			});
			return;
		}

		if (event.data.cursor) {
			// Each CLI has an ID of its own, which its cursors start with.
			const cliOf = (cursor?: string) => cursor?.split('/')[0];
			if (cliOf(event.data.cursor) !== cliOf(workspace.outputCursor)) {
				// The oldest message it has not confirmed is the one it was started for.
				const started = workspace.pendingMessages?.[0]?.settings ?? workspace.settings;
				if (sameAgentSettings(started, workspace.settings)) delete workspace.runningSettings;
				else workspace.runningSettings = started;
			}
			workspace.outputCursor = event.data.cursor;
		}
		const output = plainFailure(event.data.event);
		switch (output.kind) {
			case 'subagent':
				if (output.path.length)
					edit(...subagentEdit(workspace.transcript, output.path, output.update, at, seq));
				break;
			case 'message.received':
				workspace.pendingMessages = workspace.pendingMessages?.filter(
					(s) => s.deliveryId !== output.id
				);
				break;
			case 'worktree': {
				// the worktree belongs to whoever owns it, which may be another workspace
				const owner = workspaces.get(workspace.worktreeId);
				if (owner) owner.worktree = { path: output.path, branch: output.branch };
				break;
			}
			case 'resume':
				workspace.resumeId = output.id;
				delete workspace.needsHistory;
				break;
			case 'text': {
				const previous = output.id ? textById(workspace, output.id) : undefined;
				if (!restoring && workspace.team?.root === id) {
					// a link can have been cut off in what was said of the message before
					const candidates = replyCandidates.get(id) ?? [];
					const known = previous ? candidates.lastIndexOf(previous.text) : -1;
					if (known >= 0) candidates.splice(known, 1);
					if (/https?:/.test(output.text)) candidates.push(output.text);
					replyCandidates.set(id, candidates);
				}
				// it stays where it began
				if (previous) replace(previous, { ...previous, text: output.text });
				else append({ ...output, at });
				break;
			}
			case 'plan': {
				const { transcript } = workspace;
				const index = transcript.findIndex((item) => item.kind === 'plan' && item.id === output.id);
				// Wrappers can reuse a session-wide checklist in the next exchange.
				// Bring it into that reply so live updates stay visible.
				const previous = transcript[index];
				const exchange = transcript.findLastIndex(
					(item) => item.kind === 'user' || item.kind === 'note'
				);
				if (output.plan && previous?.kind === 'plan' && index > exchange) {
					edit(index, 1, { ...previous, plan: output.plan });
				} else {
					if (index >= 0) edit(index, 1);
					if (output.plan) append({ ...output, plan: output.plan, at });
				}
				break;
			}
			case 'compaction': {
				const { kind, id, ...compaction } = output;
				const previous = workspace.transcript.findLast(
					(item) => item.kind === 'compaction' && item.id === id
				);
				// it stays where it began
				if (previous) replace(previous, { kind, id, ...compaction, at: previous.at });
				else append({ kind, id, ...compaction, at });
				break;
			}
			case 'tool':
				append({ ...output, output: null, isError: false, source: { input: seq }, at });
				break;
			case 'tool.update': {
				const tool = toolById(workspace, output.id);
				if (tool)
					replace(
						tool,
						finished({
							...tool,
							...output,
							kind: 'tool',
							source: { ...tool.source, ...(output.input !== undefined && { input: seq }) }
						})
					);
				break;
			}
			case 'tool.result': {
				const tool = toolById(workspace, output.id);
				if (tool && !restoring && workspace.team && !output.isError) {
					const hints = worktreeHints(tool);
					if (hints.length) {
						const key = workspace.worktreeId;
						checkouts.set(key, [...hints, ...(checkouts.get(key) ?? [])].slice(0, 20));
					}
				}
				if (tool)
					replace(
						tool,
						finished({
							...tool,
							output: output.output,
							isError: output.isError,
							source: { ...tool.source, output: seq, ...(output.diff && { diff: seq }) }
						})
					);
				break;
			}
			case 'answer.received': {
				const question = questionById(workspace, output.id);
				if (question?.answers && question.delivery) {
					const next = { ...question };
					delete next.delivery;
					replace(question, next);
				}
				break;
			}
			case 'question.closed': {
				const question = questionById(workspace, output.id);
				if (question) closeQuestion(question);
				updateAsking(workspace);
				break;
			}
			case 'question':
				if (questionById(workspace, output.id)) break;
				append({
					...output,
					...(event.data.toParent && { route: 'parent' }),
					answers: null,
					open: true,
					seq,
					at
				});
				if (!event.data.toParent && output.blocking !== false) workspace.asking = true;
				break;
			case 'turn.started':
				beginTurn(workspace, at, seq, restoring);
				break;
			case 'turn.completed':
			case 'turn.failed':
				if (output.usage) workspace.tokenUsage = addUsage(workspace.tokenUsage, output.usage);
				delete workspace.activeAction;
				workspace.status = 'idle';
				if (!restoring) running.delete(id);
				// a turn that is over waits for no answer
				workspace.asking = false;
				// What is left in the queue goes by how this turn ended, not by slots.
				for (const queued of workspace.queuedTeam ?? []) delete queued.waiting;
				for (const item of workspace.transcript) {
					if (item.kind === 'question') closeQuestion(item);
					// one its agent never said the end of ended with the turn
					else if (item.kind === 'compaction' && item.status === 'running')
						replace(item, { ...item, status: 'cancelled' });
				}
				if (output.kind === 'turn.failed') {
					workspace.pendingMessages = [];
					workspace.lastTurn = output.error === 'Stopped' ? 'stopped' : 'failed';
					workspace.failedSeq = seq;
					// (before ADR-010) stopped to make way for a steering message: not a failure worth showing
					if (!(output.error === 'Stopped' && steering.has(workspace.id)))
						append({
							kind: 'error',
							error: output.error,
							...(output.detail && { detail: output.detail }),
							...(output.interrupted && { interrupted: true }),
							at
						});
					if (workspace.lastTurn === 'failed') {
						workspace.failure = output.error;
						if (output.interrupted) workspace.interrupted = true;
						const login = codexLoginNeeded(workspace.agent, output.error);
						if (login) {
							workspace.needsCodexLogin = { at, hardwareKey: login === 'hardware-key' };
							// without a session, whatever it is told next comes with the conversation so far
							if (!workspace.resumeId) workspace.needsHistory = true;
						}
						workspace.recovering = true;
						if (event.data.toParent) workspace.failureUntold = true;
					}
				} else {
					workspace.lastTurn = 'completed';
					delete workspace.recovering;
				}
				if (!restoring && workspace.team) {
					threads.finish(workspace, at);
					if (output.kind === 'turn.completed')
						threads.answer(workspace, workspaces.get(workspace.team.root)?.posts, seq, at);
				}
				append({
					kind: 'turn',
					agent: workspace.agent,
					...(workspace.turnStartedAt && { startedAt: workspace.turnStartedAt }),
					...(output.usage && { usage: output.usage }),
					...(output.diff && { diff: turnOutline(output.diff), source: { diff: seq } }),
					at
				});
				delete workspace.turnStartedAt;
				break;
		}
	}

	/**
	 * Replay former item placements to recover workspace supervision and order from old logs.
	 */
	const outline = legacyOutline(cache.state.outline);
	/**
	 * Sets the parent of each of `ids` to what the outline says now; where a person's
	 * move (`moved`) changed it, the external client that started it no longer supervises it.
	 */
	function derive(workspaces: Map<string, Workspace>, ids: string[], seq: number, moved: boolean) {
		for (const id of ids) {
			const workspace = workspaces.get(id);
			if (!workspace) continue;
			const parentId = outline.supervisorOf(id);
			if (parentId === workspace.parentId) continue;
			workspace.parentId = parentId;
			if (!moved) continue;
			workspace.startedBy = null;
			(parents.get(id) ?? parents.set(id, []).get(id)!).push({ seq, parentId });
		}
	}
	/** Resolves historical placements only during projection replay. */
	function place(
		workspaces: Map<string, Workspace>,
		event: CurrentEvent | CurrentItemEvent,
		seq: number
	) {
		if (event.type === 'workspace.created') {
			outline.attach(event.data.id, event.data.parentId ?? null);
			derive(workspaces, [event.data.id], seq, false);
		} else if (event.type === 'workspace.moved') {
			const { id, before, parentId } = event.data;
			if (outline.move(id, before, parentId) && parentId !== undefined)
				derive(workspaces, [id], seq, true);
		} else if (event.type === 'workspace.purged') {
			outline.purge(event.data.workspaces.map(({ id }) => id));
		} else if (isItemEvent(event)) {
			derive(workspaces, outline.apply(event), seq, true);
		}
	}

	// Mutates in place (O(1) per event during replay); readers get copies. Events from
	// before a workspace had exactly one conversation are translated first (see legacy.ts).
	const upcast = createUpcaster(cache.state.legacy);
	// Purged workspaces were workspaces from when they were born, which replay no longer sees.
	if (!cache.after)
		for (const event of store.readStream('purges'))
			if (event.type === 'workspace.purged') {
				for (const { root, seq } of event.data.teamInputs ?? []) teamInputs.set(root, seq);
				for (const { id, born: seq, parentId, title, senderTurns: history } of event.data
					.workspaces) {
					born.set(id, { seq, parentId, purgedTitle: title });
					if (history) senderTurns.set(id, history);
				}
			}
	const projection = store.project(
		'workspaces',
		() => cache.state.workspaces,
		(workspaces, event) => {
			for (const current of upcast(event)) {
				if (isItemEvent(current)) {
					place(workspaces, current, event.seq);
					continue;
				}
				if (current.type === 'workspace.created') {
					born.set(current.data.id, {
						seq: event.seq,
						parentId: current.data.parentId,
						agent: current.data.agent
					});
					if (event.type === 'session.created') sessionStreams.set(current.data.id, event.stream);
				}
				if (
					(current.type === 'workspace.posted' ||
						current.type === 'workspace.queued' ||
						current.type === 'workspace.message' ||
						current.type === 'workspace.steered') &&
					current.data.images?.length
				) {
					const { id, images } = current.data;
					const attached = attachedImages.get(id) ?? new Set<string>();
					for (const image of images) attached.add(image);
					attachedImages.set(id, attached);
				}
				apply(workspaces, current, event.at, event.actor, event.seq);
				place(workspaces, current, event.seq);
			}
			through = event.seq;
			return workspaces;
		},
		['workspace', 'session', 'item'],
		cache
	);

	transcripts.finishReplay(projection.get());

	// Reuse the normal reducer for a private reconstruction. Session mappings were learned
	// during replay. Never feed creation events back into that stateful upcaster.
	function rebuild(workspace: Workspace, before: number): TranscriptItem[] {
		const { id, repoId, agent, title } = workspace;
		const restored = initialWorkspace(
			{ id, repoId, team: workspace.team, agent: born.get(id)?.agent ?? agent, title },
			workspace.createdAt
		);
		const copy = new Map([[id, restored]]);
		const steering = new Map<string, string | null>();
		const createdAtSeq = born.get(id)!.seq;
		const events = store.readStream(`workspace:${id}`, before);
		const session = sessionStreams.get(id);
		if (session) {
			for (const event of store.readStream(session, before)) events.push(event);
			events.sort((a, b) => a.seq - b.seq);
		}
		for (const event of events) {
			if (event.seq <= createdAtSeq) continue;
			if (event.type === 'workspace.created' || event.type === 'session.created') continue;
			for (const current of upcast(event))
				if (!isItemEvent(current))
					apply(copy, current, event.at, event.actor, event.seq, steering, true);
		}
		return restored.transcript;
	}

	return {
		get: projection.get,
		worktreeHints: (id: string) => checkouts.get(id),
		replyCandidates: (id: string) => replyCandidates.get(id) ?? [],
		teamQuestions: (id: string) => teamQuestions.get(id)?.values(),
		deliveriesBetween,
		/** The `seq` of the person's last input to a team. */
		teamInput: (root: string) => teamInputs.get(root),
		threads,
		continuations: (id: string) => continuations.get(id),
		teamHandoffs: (id: string) => handoffs.get(id),
		legacyItemStreamsOf: outline.streamsOf,
		sidebarPositions: outline.sidebarPositions,

		/** Only release image IDs when every workspace that used them goes. */
		imagesOnlyIn(ids: Set<string>): string[] {
			const images = new Set<string>();
			for (const id of ids) for (const image of attachedImages.get(id) ?? []) images.add(image);
			for (const [id, attached] of attachedImages) {
				if (!images.size) break;
				if (!ids.has(id)) for (const image of attached) images.delete(image);
			}
			return [...images];
		},
		/** The streams a workspace's events are in: its own, and that of the session it began as. */
		streamsOf(id: string): string[] {
			const session = sessionStreams.get(id);
			return [`workspace:${id}`, ...(session ? [session] : [])];
		},
		senderTurns: (id: string) => senderTurns.get(id),
		/** The `seq` a workspace was created at. */
		bornAt: (id: string) => born.get(id)?.seq,
		/** Tells `listener` each edit of a workspace's transcript, until the returned function is called. */
		followEdits(id: string, listener: (edit: TranscriptEdit) => void): () => void {
			const followers = listeners.get(id) ?? new Set<(edit: TranscriptEdit) => void>();
			listeners.set(id, followers);
			followers.add(listener);
			return () => {
				followers.delete(listener);
				if (!followers.size) {
					listeners.delete(id);
					const workspace = projection.get().get(id);
					if (workspace) transcripts.touch(workspace);
				}
			};
		}
	};
}
