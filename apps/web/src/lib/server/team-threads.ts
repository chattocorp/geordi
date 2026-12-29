import { isBrowserCompletion } from '#lib/agent-directives.ts';
import type { TeamPost, TranscriptItem, Workspace } from './workspace-projection.ts';

/** The summary and the answer to the person travel with the chat. The transcript owns the details. */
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
	/** What the teammate answered to a message the person sent it from Team Chat. */
	answer?: { seq: number; at: string; text: string };
};

type Active = {
	thread: TeamThread;
	started: number;
	sender: string | null;
};

/** Whether a session already posted this text itself. */
export const saysSame = (post: TeamPost, session: string, text: string) =>
	(post.senderSession ?? post.author) === session && post.text.trim() === text.trim();

/** One stretch of work per delivery, bounded by the next input or turn end.
 * A private message also closes a stretch, even if it steers the same turn. */
export function threadState() {
	const active = new Map<string, Active>();
	const history = new Map<string, TeamThread[]>();
	// The person's messages from Team Chat (their inputs) that a session has yet to answer.
	const asked = new Map<string, number[]>();
	return { active, history, asked };
}

/**
 * What a completed turn ended with, unless it did something else after that, and the inputs
 * that only came once it was said.
 */
function closingText(transcript: TranscriptItem[]) {
	const later = new Set<number>();
	for (let i = transcript.length - 1; i >= 0; i--) {
		const item = transcript[i];
		if (item.kind === 'user') {
			if (item.teamInput) later.add(item.teamInput);
		} else if (item.kind === 'text') {
			if (item.text.trim() && !isBrowserCompletion(item.text)) return { text: item.text, later };
		} else if (item.kind !== 'plan' && item.kind !== 'note' && item.kind !== 'compaction') return;
	}
}

export function createTeamThreads(state: ReturnType<typeof threadState>) {
	const { active, history, asked } = state;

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
			if (sender === null && w.team?.root !== w.id)
				asked.set(w.id, [...(asked.get(w.id) ?? []), input]);
		},
		/** Another turn begins, which is not about what the person asked before. */
		moveOn(id: string) {
			asked.delete(id);
		},
		/**
		 * A turn completed: its closing text answers the last message from Team Chat that the
		 * teammate had when it said it. Call it before the end of the turn joins the transcript.
		 */
		answer(w: Workspace, posts: TeamPost[] | undefined, seq: number, at: string) {
			const inputs = asked.get(w.id);
			if (!inputs) return;
			asked.delete(w.id);
			const closing = closingText(w.transcript);
			const input = closing && inputs.findLast((each) => !closing.later.has(each));
			if (!input) return;
			const { text } = closing;
			const published = posts?.some(
				(p) => p.seq > input && !p.mentions.length && saysSame(p, w.id, text)
			);
			const entries = history.get(w.id) ?? [];
			const index = entries.findIndex((t) => t.input === input);
			if (published || index < 0) return;
			const thread = { ...entries[index], answer: { seq, at, text } };
			// It was resumed after all.
			delete thread.outcome;
			history.set(w.id, entries.with(index, thread));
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
			asked.delete(id);
		}
	};
}
