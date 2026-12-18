import { toBlocks, type Insertion } from '#lib/transcript.ts';
import type { TranscriptItem } from '#lib/server/workspaces.ts';
import type { Chat } from './team-work.ts';

type Post = Chat['posts'][number];
export type Entry = Post | NonNullable<Chat['questions']>[number];

const normalize = (text: string) => text.trim().replaceAll('\r\n', '\n');

/** Start with the normal conversation. Interleave team events by log sequence,
 * including messages between two other agents that never reach the lead. */
export function teamConversation(id: string, transcript: TranscriptItem[], chat: Chat) {
	const entries = new Map<number, Entry>();
	const reports = new Set<number>();
	const assignments = Map.groupBy(
		chat.threads?.filter((t) => t.session !== id) ?? [],
		(t) => t.post
	);
	for (const threads of assignments.values())
		for (const thread of threads) for (const reply of thread.replies ?? []) reports.add(reply);

	// Show a plain prompt at delivery. An addressed post, review or assignment
	// already has its own row, so omit the corresponding delivery envelope.
	const deliveries = new Set<number>();
	for (const item of transcript)
		if (item.kind === 'user' && item.teamPost) deliveries.add(item.teamPost);
	const posts: Entry[] = [...chat.posts, ...(chat.handoffs ?? []), ...(chat.questions ?? [])];
	for (const post of posts.sort((a, b) => a.seq - b.seq)) {
		if ('request' in post && post.workspaceId === id) continue;
		if (reports.has(post.seq) && !assignments.has(post.seq)) continue;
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
	const iterator = entries.values();
	let next = iterator.next();
	function through(seq: number) {
		while (!next.done && next.value.seq <= seq) {
			const post = next.value;
			if ('mentions' in post && (post.senderSession ?? post.author) === id && !post.mentions.length)
				published.push(post);
			ordered.push({ kind: 'insert', seq: post.seq });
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
	const blocks = toBlocks(
		ordered.filter((item) => item.kind !== 'insert' || !echoes.has(item.seq))
	);
	return { blocks, entries, assignments };
}
