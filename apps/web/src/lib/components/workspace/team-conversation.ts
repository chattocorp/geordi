import { copyText, conversationWriter } from '#lib/copy-conversation.ts';
import { handoffPreview, type TeamRoster } from './team-work.ts';
import type { threadExchanges } from '#lib/transcript.ts';
import { toBlocks, type Insertion } from '#lib/transcript.ts';
import type { TranscriptItem } from '#lib/server/workspaces.ts';
import type { Chat } from './team-work.ts';

type Post = Chat['posts'][number];
export type Entry = Post | NonNullable<Chat['questions']>[number];

const normalize = (text: string) => text.trim().replaceAll('\r\n', '\n');

/** Start with the normal conversation. Interleave team events by log sequence,
 * including messages between two other agents that never reach the lead. */
function teamTimeline(id: string, transcript: TranscriptItem[], chat: Chat) {
	const entries = new Map<number, Entry>();
	const reports = new Set<number>();
	const assignments = Map.groupBy(
		chat.threads?.filter((t) => t.session !== id) ?? [],
		(t) => t.post
	);
	for (const threads of assignments.values())
		for (const thread of threads) for (const reply of thread.replies ?? []) reports.add(reply);

	// One that waits for a free agent has no thread yet, but a row to withdraw it in.
	const waiting = new Set(chat.waiting?.map((w) => w.post));

	// Show a plain prompt at delivery. An addressed post, review or assignment
	// already has its own row, so omit the corresponding delivery envelope.
	const deliveries = new Set<number>();
	for (const item of transcript)
		if (item.kind === 'user' && item.teamPost) deliveries.add(item.teamPost);
	const posts: Entry[] = [...chat.posts, ...(chat.handoffs ?? []), ...(chat.questions ?? [])];
	for (const post of posts.sort((a, b) => a.seq - b.seq)) {
		if ('request' in post && post.workspaceId === id) continue;
		if (reports.has(post.seq) && !assignments.has(post.seq) && !waiting.has(post.seq)) continue;
		if (
			'mentions' in post &&
			!post.author &&
			deliveries.has(post.seq) &&
			!post.mentions.length &&
			!post.reference
		)
			continue;
		entries.set(post.seq, post);
	}

	// Older leads sometimes posted their answer explicitly as well. Compare
	// only the same session's public messages within one turn. Repeated answers
	// in different turns, addressed handoffs and other people's words survive.
	const ordered: (TranscriptItem | Insertion)[] = [];
	const published: Post[] = [];
	const spoken = new Set<string>();
	const echoes = new Set<number>();
	function finish() {
		for (const post of published)
			if (spoken.has(normalize(post.text)) && !post.images?.length && !post.reference)
				echoes.add(post.seq);
		published.length = 0;
		spoken.clear();
	}
	const timeline = chat.continuations?.length
		? [...entries.values(), ...chat.continuations].sort((a, b) => a.seq - b.seq)
		: entries;
	const iterator = timeline.values();
	let next = iterator.next();
	function through(seq: number) {
		while (!next.done && next.value.seq <= seq) {
			const item = next.value;
			const post = entries.get(item.seq);
			if (post) {
				if (
					'mentions' in post &&
					(post.senderSession ?? post.author) === id &&
					!post.mentions.length
				)
					published.push(post);
				ordered.push({ kind: 'insert', seq: post.seq });
			} else if (!('author' in item)) ordered.push({ kind: 'note', text: item.text, at: item.at });
			next = iterator.next();
		}
	}
	for (const item of transcript) {
		through(item.teamSeq ?? Infinity);
		if (
			item.kind === 'user' &&
			item.teamPost &&
			(entries.has(item.teamPost) || reports.has(item.teamPost))
		)
			continue;
		ordered.push(item);
		if (item.kind === 'text') spoken.add(normalize(item.text));
		if (item.kind === 'turn') finish();
	}
	through(Infinity);
	finish();
	const timelineItems = ordered.filter((item) => item.kind !== 'insert' || !echoes.has(item.seq));
	return { timelineItems, entries, assignments };
}
export function teamConversation(id: string, transcript: TranscriptItem[], chat: Chat) {
	const { timelineItems, entries, assignments } = teamTimeline(id, transcript, chat);
	return { blocks: toBlocks(timelineItems), entries, assignments };
}

export function copyTeam(
	title: string,
	id: string,
	transcript: TranscriptItem[],
	chat: Chat,
	roster: TeamRoster
) {
	const { timelineItems, entries, assignments } = teamTimeline(id, transcript, chat);
	return copyText({
		title,
		speaker: roster.nameOf(id),
		teamMember: true,
		transcript: timelineItems,
		running: roster.sessions.get(id)?.status === 'running',
		insert(seq, writer) {
			const post = entries.get(seq);
			if (!post) return;
			const who = post.author ? roster.nameOf(post.author) : 'You';
			if ('request' in post) return writer.question(who, post.request);
			if (post.author && post.mentions.length) {
				writer.add(who + ' → ' + post.mentions.map(roster.nameOf).join(', '), handoffPreview(post));
			} else writer.message(who, post.text, post.images?.length);
			for (const { session, answer } of assignments.get(seq) ?? [])
				if (answer) writer.message(roster.sessions.get(session)?.name ?? 'Agent', answer.text);
		}
	});
}

export function copyThread(
	speaker: string,
	roster: TeamRoster,
	request: Post | undefined,
	exchanges: ReturnType<typeof threadExchanges>,
	replies: Post[]
) {
	const writer = conversationWriter('Thread · ' + speaker);
	if (request)
		writer.message(
			request.author ? roster.nameOf(request.author) : 'You',
			request.text,
			request.images?.length
		);
	for (const exchange of exchanges) {
		if (!exchange.root)
			writer.message('You', exchange.request.text, exchange.request.images?.length);
		let reply = '';
		for (const part of exchange.parts) {
			if (part.kind === 'question') {
				writer.question(speaker, part);
				reply = '';
			}
			if (part.kind === 'text') reply = part.text;
			if (part.kind === 'error') reply = '';
		}
		if (exchange.hasFinalReply) writer.add(speaker, reply);
		if (exchange.root)
			for (const post of replies) writer.message(speaker, post.text, post.images?.length);
	}
	return writer.finish();
}
