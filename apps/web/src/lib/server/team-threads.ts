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
	const asked = new Map<string, Asked>();
	return { active, history, asked };
}

/** What the person asked a session from Team Chat that it has yet to answer. */
type Asked = {
	questions: { input: number; deliveryId?: string }[];
	/** The input of the last one it had read when it last said something. */
	about?: number;
};

/** Whether a message to a busy agent has not reached it yet. It may get a turn of its own (ADR-010). */
const unread = (w: Workspace, deliveryId?: string) =>
	!!w.pendingMessages?.some((m) => !m.settings && m.deliveryId === deliveryId);

const isAnswer = (item: TranscriptItem) =>
	item.kind === 'text' && !!item.text.trim() && !isBrowserCompletion(item.text);

/** What a completed turn ended with, unless it did something else after that. */
function closingText(transcript: TranscriptItem[]) {
	for (let i = transcript.length - 1; i >= 0; i--) {
		const item = transcript[i];
		if (item.kind === 'text') {
			if (isAnswer(item)) return item.text;
		} else if (!['user', 'plan', 'note', 'compaction'].includes(item.kind)) return;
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
		begin(
			w: Workspace,
			at: string,
			post: number,
			input: number,
			sender: string | null,
			deliveryId?: string
		) {
			active.set(w.id, {
				thread: { post, input, session: w.id, tools: 0, subagents: 0, updates: 0 },
				started: Date.parse(at),
				sender
			});
			// A retry goes on with an earlier question. It asks nothing itself.
			if (sender === null && w.team?.root !== w.id && w.activeAction !== 'retry') {
				const waiting = asked.get(w.id) ?? { questions: [] };
				waiting.questions.push({ input, deliveryId });
				asked.set(w.id, waiting);
			}
		},
		/** Another turn begins. It is only about questions the session had not read before. */
		moveOn(w: Workspace) {
			const questions = asked.get(w.id)?.questions.filter((q) => unread(w, q.deliveryId));
			if (questions?.length) asked.set(w.id, { questions });
			else asked.delete(w.id);
		},
		undeliverable(id: string, deliveryId: string) {
			const waiting = asked.get(id);
			if (waiting) waiting.questions = waiting.questions.filter((q) => q.deliveryId !== deliveryId);
		},
		/**
		 * A turn completed: its closing text answers the last message from Team Chat that the
		 * teammate had read when it said it. Call it before the end of the turn joins the transcript.
		 */
		answer(w: Workspace, posts: TeamPost[] | undefined, seq: number, at: string) {
			const input = asked.get(w.id)?.about;
			this.moveOn(w);
			const text = input && closingText(w.transcript);
			if (!text) return;
			const entries = history.get(w.id) ?? [];
			const index = entries.findIndex((t) => t.input === input);
			if (index < 0) return;
			const published = posts?.some(
				(p) => p.seq > input && !p.mentions.length && saysSame(p, w.id, text)
			);
			const thread = { ...entries[index], ...(!published && { answer: { seq, at, text } }) };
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
		append(w: Workspace, item: TranscriptItem) {
			const { id } = w;
			const waiting = asked.get(id);
			if (waiting && isAnswer(item))
				waiting.about = waiting.questions.findLast((q) => !unread(w, q.deliveryId))?.input;
			const entry = active.get(id);
			if (!entry) return;
			if (item.kind === 'tool') entry.thread.tools++;
			if (item.kind === 'subagent') entry.thread.subagents++;
			if (isAnswer(item)) entry.thread.updates++;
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
