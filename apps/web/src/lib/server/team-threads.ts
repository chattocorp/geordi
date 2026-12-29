import { isBrowserCompletion } from '#lib/agent-directives.ts';
import type { TeamPost, TranscriptItem, Workspace } from './workspace-projection.ts';

/** Only the summary travels with the chat. The transcript owns the details. */
export type TeamThread = {
	post: number;
	input: number;
	session: string;
	tools: number;
	subagents: number;
	updates: number;
	took?: number;
	outcome?: 'failed' | 'interrupted' | 'stopped';
	replies?: number[];
	followUps?: number;
};

type Active = {
	thread: TeamThread;
	started: number;
	sender: string | null;
};

/** One stretch of work per delivery, bounded by the next input or turn end.
 * A private message also closes a stretch, even if it steers the same turn. */
export function threadState() {
	const active = new Map<string, Active>();
	const history = new Map<string, TeamThread[]>();
	return { active, history };
}

export function createTeamThreads(state: ReturnType<typeof threadState>) {
	const { active, history } = state;

	function finish(w: Workspace, at: string, continuing?: number) {
		const entry = active.get(w.id);
		if (!entry) return;
		active.delete(w.id);
		const { thread } = entry;
		thread.took = Date.parse(at) - entry.started;
		if (w.interrupted) thread.outcome = 'interrupted';
		else if (w.lastTurn === 'failed' || w.lastTurn === 'stopped') thread.outcome = w.lastTurn;
		if (
			thread.tools ||
			thread.subagents ||
			thread.updates ||
			thread.outcome ||
			w.team?.root !== w.id ||
			thread.followUps ||
			continuing === thread.input ||
			w.queuedTeam?.some((q) => q.threadInput === thread.input)
		) {
			const entries = history.get(w.id) ?? [];
			entries.push(thread);
			history.set(w.id, entries);
		}
	}

	return {
		finish,
		begin(w: Workspace, at: string, post: number, input: number, sender: string | null) {
			active.set(w.id, {
				thread: { post, input, session: w.id, tools: 0, subagents: 0, updates: 0 },
				started: Date.parse(at),
				sender
			});
		},
		// Resume only the explicitly addressed delivery. Time between inputs does
		// not count as work, and a direct reply never supplies a public answer.
		resume(id: string, input: number, at: string) {
			const entries = history.get(id);
			const index = entries?.findIndex((t) => t.input === input) ?? -1;
			if (!entries || index < 0) return;
			const previous = entries[index];
			history.set(id, entries.toSpliced(index, 1));
			const thread = { ...previous, followUps: (previous.followUps ?? 0) + 1 };
			delete thread.took;
			delete thread.outcome;
			active.set(id, {
				thread,
				started: Date.parse(at) - (previous.took ?? 0),
				sender: null
			});
		},
		append(id: string, item: TranscriptItem) {
			const entry = active.get(id);
			if (!entry) return;
			if (item.kind === 'tool') entry.thread.tools++;
			if (item.kind === 'subagent') entry.thread.subagents++;
			if (item.kind === 'text' && item.text.trim() && !isBrowserCompletion(item.text))
				entry.thread.updates++;
		},
		posted(id: string, post: TeamPost, root: string) {
			const entry = active.get(id);
			if (!entry) return;
			if (
				id !== root &&
				!entry.thread.followUps &&
				post.mentions.length === 1 &&
				(post.recipientSessions ?? post.mentions)[0] === (entry.sender ?? root)
			) {
				// A user can assign work directly too. Keep the report to the
				// coordinator in that thread, never in another checkout's thread.
				entry.thread.replies = [...(entry.thread.replies ?? []), post.seq];
			}
		},
		read(id: string) {
			const current = active.get(id);
			const previous = history.get(id) ?? [];
			return current ? [...previous, { ...current.thread }] : previous;
		},
		remove(id: string) {
			active.delete(id);
			history.delete(id);
		}
	};
}
