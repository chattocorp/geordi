import { existsSync } from 'node:fs';
import { NO_WORKTREE, type DaemonMessage } from '@geordi/protocol';
import type { Meta } from './host.ts';
import type { Said, Session } from './session.ts';
import type { turnStarts } from './turn-starts.ts';
import { inWorktree } from './worktree-queue.ts';
import { verifyLinks } from './worktree.ts';

/**
 * Forgets a session once it is over. What was said to it too late (its CLI had just been
 * ended, for having nothing to do) is said to a new one, which carries on where it left off.
 */
export function attendant({
	sessions,
	retired,
	starts,
	begin,
	sendLive
}: {
	sessions: Map<string, Session>;
	/** Sessions that were ended for good: nothing follows them. */
	retired: { has(session: Session): boolean };
	starts(): Pick<ReturnType<typeof turnStarts>, 'beginning' | 'start'>;
	begin(id: string, meta: Meta, heard: Said[]): void;
	sendLive(message: Extract<DaemonMessage, { type: 'workspace.live' }>): void;
}) {
	return function attend(workspaceId: string, session: Session) {
		void session.done.then((unheard) => {
			if (sessions.get(workspaceId) === session && session.live().background?.length)
				sendLive({ type: 'workspace.live', workspaceId, live: { background: [] } });
			if (sessions.get(workspaceId) === session) sessions.delete(workspaceId);
			if (unheard.length === 0 || retired.has(session)) return;
			// Handed over at once, so that Stop finds it: with a start under way, or as one.
			const { beginning, start } = starts();
			const underWay = beginning.get(workspaceId);
			if (underWay) return void underWay.heard.unshift(...unheard);
			const { agent, options, apiToken } = session;
			void start(
				workspaceId,
				options.cwd,
				unheard,
				({ checkStop, unlessStopped, replaced }) =>
					unlessStopped(
						inWorktree(options.cwd, async () => {
							checkStop();
							if (replaced()) return;
							if (!existsSync(options.cwd)) throw new Error(NO_WORKTREE);
							if (options.worktree) verifyLinks(options.worktree);
							begin(
								workspaceId,
								{ agent, apiToken, options: { ...options, resumeId: session.resumeId() } },
								unheard
							);
						})
					),
				true
			);
		});
	};
}
