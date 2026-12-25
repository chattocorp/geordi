import { existsSync } from 'node:fs';
import { NO_WORKTREE, type AgentEvent, type DaemonMessage } from '@geordi/protocol';
import type { Meta } from './host.ts';
import type { Said, Session } from './session.ts';
import type { turnStarts } from './turn-starts.ts';
import { inWorktree } from './worktree-queue.ts';

/**
 * Forgets a session once it is over. What was said to it too late (its CLI had just been
 * ended, for having nothing to do) is said to a new one, which carries on where it left off.
 */
export function attendant({
	sessions,
	retired,
	beginning,
	begin,
	emitFor,
	sendLive
}: {
	sessions: Map<string, Session>;
	/** Sessions that were ended for good: nothing follows them. */
	retired: { has(session: Session): boolean };
	/** Workspaces whose session is about to start. */
	beginning(): ReturnType<typeof turnStarts>['beginning'];
	begin(id: string, meta: Meta, heard: Said[]): void;
	emitFor(id: string): (event: AgentEvent) => void;
	sendLive(message: Extract<DaemonMessage, { type: 'workspace.live' }>): void;
}) {
	return function attend(workspaceId: string, session: Session) {
		void session.done.then((unheard) => {
			if (sessions.get(workspaceId) === session && session.live().background?.length)
				sendLive({ type: 'workspace.live', workspaceId, live: { background: [] } });
			// Handed over at once to a start under way: Stop then drops it with the rest of that start.
			const start = retired.has(session) ? undefined : beginning().get(workspaceId);
			start?.heard.unshift(...unheard);
			if (start || unheard.length === 0 || retired.has(session)) {
				if (sessions.get(workspaceId) === session) sessions.delete(workspaceId);
				return;
			}
			const { agent, options, apiToken } = session;
			void inWorktree(options.cwd, async () => {
				if (sessions.get(workspaceId) === session) sessions.delete(workspaceId);
				if (retired.has(session)) return;
				const starting = beginning().get(workspaceId);
				if (starting) {
					starting.heard.unshift(...unheard);
					return;
				}
				const successor = sessions.get(workspaceId);
				if (successor && !successor.over()) {
					unheard.forEach(successor.say);
					return;
				}
				if (!existsSync(options.cwd)) throw new Error(NO_WORKTREE);
				begin(
					workspaceId,
					{ agent, apiToken, options: { ...options, resumeId: session.resumeId() } },
					unheard
				);
			}).catch((error) => {
				emitFor(workspaceId)({
					kind: 'turn.failed',
					error: error instanceof Error ? error.message : String(error)
				});
			});
		});
	};
}
