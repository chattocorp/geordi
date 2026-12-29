import { stoppedUnexpectedly, type AgentEvent } from '@geordi/protocol';
import {
	toolById,
	waitsSince,
	type Workspace,
	type PendingMessage,
	type createWorkspaceProjection
} from './workspace-projection.ts';
import type { Dispatch } from './workspaces.ts';

export const isRunning = (workspace: Workspace) => workspace.status === 'running';

/** A late event must not end a turn twice. Receipts and session metadata can arrive at any time. */
export function acceptsOutput(workspace: Workspace, event: AgentEvent) {
	switch (event.kind) {
		case 'resume':
			return event.id !== workspace.resumeId;
		case 'turn.started':
			return !isRunning(workspace);
		case 'tool.result':
		case 'tool.update':
			// A background command may finish after its turn. Complete its existing entry once.
			return isRunning(workspace) || toolById(workspace, event.id)?.output === null;
		case 'subagent':
		case 'worktree':
		case 'message.received':
		case 'answer.received':
		case 'title':
			return true;
		default:
			return isRunning(workspace);
	}
}

/** Whether a steering message came too late: one that began a turn has the settings of that turn. */
const missedTurn = (workspace: Workspace) =>
	!!workspace.pendingMessages?.some((message) => !message.settings);

/** Whether an agent that has completed its turn is about to begin the next; see `carryOn`. */
export const goesOn = (workspace: Workspace) =>
	workspace.status === 'idle' &&
	workspace.lastTurn === 'completed' &&
	!waitsSince(workspace) &&
	(workspace.queue.length > 0 || missedTurn(workspace));

export function createTurnLifecycle(
	projection: ReturnType<typeof createWorkspaceProjection>,
	{
		archiving,
		record,
		sendNext,
		resendAnswers,
		deliver,
		notifyQuestion,
		dispatch
	}: {
		archiving: ReadonlySet<string>;
		record: (id: string, event: AgentEvent) => void;
		sendNext: (workspace: Workspace) => void;
		resendAnswers: (workspace: Workspace) => void;
		deliver: (workspace: Workspace, message: PendingMessage, working: boolean) => boolean;
		notifyQuestion: (workspace: Workspace) => void;
		dispatch: Dispatch;
	}
) {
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

	/** Resends what a daemon has not confirmed, and ends the turns it no longer has; see `reconcile`. */
	function catchUp(running: string[]) {
		const reported = new Set(running);
		for (const workspace of projection.get().values()) {
			if (workspace.archivedAt) continue;
			let working = reported.has(workspace.id);
			if (working) resendAnswers(workspace);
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

	return { carryOn, catchUp };
}
