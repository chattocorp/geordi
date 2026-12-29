import { stoppedUnexpectedly, type Agent, type AgentEvent } from '@geordi/protocol';
import type { LegacyItemEvent } from './legacy-outline.ts';
import type { WorkspacesEvent } from './workspace-projection.ts';

/**
 * Events as they were written before a workspace had exactly one conversation: sessions
 * were things of their own, first one per worktree, then several inside a workspace.
 */
export type LegacyEvent =
	| {
			type: 'session.created';
			stream: `session:${string}`;
			data: {
				id: string;
				agent: Agent;
				title: string;
				/** Present on the very first sessions, which had no workspace. */
				repoId?: string;
				workspaceId?: string;
				parentSessionId?: string;
			};
	  }
	| { type: 'session.message'; stream: `session:${string}`; data: { id: string; text: string } }
	| {
			type: 'session.output';
			stream: `session:${string}`;
			data: { id: string; event: AgentEvent };
	  };

/**
 * For a while, the instructions of a skill an agent read were recorded as if the agent had
 * said them. They are told apart by how Claude Code introduces them.
 */
function isSkillText(event: { data: unknown }): boolean {
	const output = (event.data as { event?: AgentEvent }).event;
	return output?.kind === 'text' && output.text.startsWith('Base directory for this skill: ');
}

type Created = Extract<WorkspacesEvent, { type: 'workspace.created' }>['data'];
/** A workspace as it used to be created: without an agent, which came with its first session. */
type LegacyCreated = Omit<Created, 'agent'> & {
	agent?: Agent;
	parentSessionId?: string;
	/** A repository's own workspace, in its checkout: there are none any more. */
	home?: true;
};

type Current<E> = E extends { type: infer T; data: infer D } ? { type: T; data: D } : never;
/** What the projection understands: today's events, without the envelope. */
export type CurrentEvent = Current<WorkspacesEvent>;
export type CurrentItemEvent = Current<LegacyItemEvent>;

/** Whether an event is one of the outline's items' own. */
export const isItemEvent = (event: CurrentEvent | CurrentItemEvent): event is CurrentItemEvent =>
	event.type.startsWith('item.');

/**
 * What the Inbox was (FDR-019): a place at the top that new workspaces landed in, recorded
 * as a parent. It is gone, and what was put there is at the top.
 */
const INBOX = 'inbox';

/**
 * How failures used to be recorded: by the name of the CLI's wrapper, everything in one text.
 * In today's words, and never as an interruption: what failed back then stays failed.
 */
export function plainFailure<T extends AgentEvent>(event: T): T {
	if (event.kind !== 'turn.failed' || event.detail) return event;
	const match =
		/^(claude|codex|opencode)(?:-agent)?(?:-acp)? (?:ended unexpectedly|exited with code (\d+))(?:: ([\s\S]*))?$/.exec(
			event.error
		);
	if (!match) return event;
	const [, agent, code, said] = match;
	const detail = [code && `Exit code ${code}`, said].filter(Boolean).join('\n');
	return { ...event, error: stoppedUnexpectedly(agent as Agent), ...(detail && { detail }) };
}

/**
 * Translates old events into today's, so the projection only has to know one shape. Feed it
 * every workspace and session event in order; it returns what each amounts to now.
 *
 * - A session of old becomes the conversation of its workspace: the first session of a
 *   workspace *is* that workspace, any further one a workspace of its own that shares the
 *   first one's worktree.
 * - For a while, each repository had a workspace of its own that worked in its checkout
 *   ("Home"). They are gone, with the agents that worked alongside them; what they started
 *   in worktrees of their own stays, without a parent.
 * - Projects (FDR-012) were workspaces in no repository, for orchestrating. They are gone
 *   the same way, archived or not; their folders on disk are left alone.
 * - For a while there was an Inbox (FDR-019), which new workspaces landed in: what was put
 *   there is at the top.
 * - Items had notes, and a workspace todos that were ticked off: neither says anything now.
 */
export function legacyState() {
	/** Which workspace an old session's messages and output belong to now. */
	const workspaceOf = new Map<string, string>();
	/** Old workspaces still waiting for their first session, to learn their agent. */
	const waiting = new Map<string, LegacyCreated>();
	/** What later sessions of an old workspace need to know about it. */
	const known = new Map<string, { repoId: string; base?: string }>();
	/**
	 * Workspaces that are no more: Home workspaces, projects, and the agents working in them. Their
	 * other events need no filtering: the projection ignores events of unknown workspaces.
	 */
	const gone = new Set<string>();
	return { workspaceOf, waiting, known, gone };
}

export function createUpcaster(state: ReturnType<typeof legacyState>) {
	const { workspaceOf, waiting, known, gone } = state;
	/** Types of events no version of this code wrote (a branch's build, say): said once each. */
	const unknown = new Set<string>();

	const created = (data: Created): CurrentEvent[] => {
		known.set(data.id, { repoId: data.repoId, base: data.base });
		return [{ type: 'workspace.created', data }];
	};
	const parentOf = (sessionId?: string) => (sessionId ? workspaceOf.get(sessionId) : undefined);

	return (event: { type: string; data: unknown }): (CurrentEvent | CurrentItemEvent)[] => {
		// Old workspace streams can still contain records from the removed workflow feature.
		if (event.type.startsWith('workflow.')) return [];
		switch (event.type) {
			case 'workspace.created': {
				// a project (FDR-012, withdrawn) was one in no repository
				const {
					home,
					inbox: _inbox,
					...data
				} = event.data as Omit<LegacyCreated, 'repoId'> & {
					repoId?: string;
					/** Once: started by the person, on no item, it landed in the Inbox. */
					inbox?: true;
				};
				if (data.parentId === INBOX) delete data.parentId;
				if (home || !data.repoId || (data.worktreeId && gone.has(data.worktreeId))) {
					gone.add(data.id);
					return [];
				}
				if (data.parentId && gone.has(data.parentId)) delete data.parentId;
				const workspace = { ...data, repoId: data.repoId };
				if (workspace.agent) return created(workspace as Created);
				waiting.set(workspace.id, workspace);
				return [];
			}

			case 'session.created': {
				const { id, agent, title, repoId, workspaceId, parentSessionId } = (
					event as Extract<LegacyEvent, { type: 'session.created' }>
				).data;

				// before workspaces: the session is the workspace
				if (repoId) {
					workspaceOf.set(id, id);
					return created({ id, repoId, title, agent });
				}

				// the first session of a workspace gives it its agent
				const pending = workspaceId && waiting.get(workspaceId);
				if (pending) {
					waiting.delete(pending.id);
					workspaceOf.set(id, pending.id);
					const { parentSessionId: startedBy, ...workspace } = pending;
					return created({ ...workspace, agent, parentId: parentOf(startedBy) });
				}

				// any further session works in that workspace's worktree
				const host = workspaceId && known.get(workspaceId);
				if (!host || !workspaceId) return [];
				workspaceOf.set(id, id);
				return created({
					id,
					repoId: host.repoId,
					title,
					agent,
					parentId: parentOf(parentSessionId),
					worktreeId: workspaceId,
					base: host.base
				});
			}

			case 'session.message':
			case 'session.output': {
				if (isSkillText(event)) return [];
				const { id, ...rest } = (event as Extract<LegacyEvent, { data: { id: string } }>).data;
				const workspaceId = workspaceOf.get(id);
				if (!workspaceId) return [];
				const type = event.type === 'session.message' ? 'workspace.message' : 'workspace.output';
				return [{ type, data: { id: workspaceId, ...rest } } as CurrentEvent];
			}

			case 'workspace.output':
				return isSkillText(event) ? [] : [event as CurrentEvent];

			// what was put under a workspace that is gone is at the top
			case 'workspace.moved': {
				const moved = event as Extract<CurrentEvent, { type: 'workspace.moved' }>;
				const { parentId } = moved.data;
				return parentId && (parentId === INBOX || gone.has(parentId))
					? [{ ...moved, data: { ...moved.data, parentId: null } }]
					: [moved];
			}

			case 'item.created':
			case 'item.moved': {
				const placed = event as Extract<CurrentItemEvent, { type: 'item.created' | 'item.moved' }>;
				return placed.data.parentId === INBOX
					? [{ ...placed, data: { ...placed.data, parentId: null } } as CurrentItemEvent]
					: [placed];
			}

			case 'item.deleted':
				return [event as CurrentItemEvent];

			case 'item.edited':
			case 'item.completed':
			case 'item.reopened':
				return [];

			case 'workspace.message':
			case 'workspace.undeliverable':
			case 'workspace.posted':
			case 'workspace.queued':
			case 'workspace.dequeued':
			case 'workspace.todo':
			case 'workspace.titled':
			case 'workspace.configured':
			case 'workspace.continued':
			case 'workspace.switched':
			case 'workspace.based':
			case 'workspace.left':
			case 'workspace.steered':
			case 'workspace.questionNotified':
			case 'workspace.questionForwarded':
			case 'workspace.answered':
			case 'workspace.restored':
			case 'workspace.workArchived':
			case 'workspace.issueLinked':
			case 'workspace.issueUnlinked':
			case 'workspace.scratchpadSaved':
			case 'workspace.archived':
			case 'workspace.snoozed':
			case 'workspace.locked':
			case 'workspace.unlocked':
			case 'workspace.usage':
			case 'workspace.suggested':
			case 'workspace.purged':
				return [event as CurrentEvent];

			// "Remove from Today", before the Today list became the inactive workspaces
			case 'workspace.setAside':
			case 'workspace.deactivated':
				return [
					{
						type: 'workspace.snoozed',
						data: { ...(event.data as { id: string }), until: 'indefinitely' }
					}
				];

			case 'workspace.activated':
				return [
					{ type: 'workspace.snoozed', data: { ...(event.data as { id: string }), until: null } }
				];

			default:
				if (!unknown.has(event.type)) {
					unknown.add(event.type);
					console.warn(`[workspaces] ignoring events of an unknown type: ${event.type}`);
				}
				return [];
		}
	};
}
