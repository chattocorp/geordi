import type { Agent, TurnDiff, TurnUsage } from '@geordi/protocol';
import type { SubagentItem, TranscriptItem } from '#lib/server/workspaces.ts';

import { isBrowserCompletion } from './agent-directives.ts';
import { tokens } from './tokens.ts';

export type TurnChanges = { number: number; diff: TurnDiff };

type Tool = Extract<TranscriptItem, { kind: 'tool' }>;

export type Part =
	| Extract<TranscriptItem, { kind: 'subagent' }>
	| { kind: 'text'; text: string }
	| { kind: 'tools'; tools: Tool[] }
	| Omit<Extract<TranscriptItem, { kind: 'question' }>, 'at'>
	| Omit<Extract<TranscriptItem, { kind: 'plan' }>, 'at'>
	| { kind: 'error'; error: string; detail?: string };

/** Where a turn was cut off from outside and carried on, with what it had changed by then. */
type Interruption = { kind: 'interruption'; changes?: TurnChanges };

/** What a turn that was cut off and carried on says in passing. */
export const CARRIED_ON = 'Interrupted, carried on';

export type Insertion = { kind: 'insert'; seq: number };

/** A user message, everything the agent did in reply to one, or something said in passing. */
export type Block =
	| Insertion
	| (Pick<
			Extract<TranscriptItem, { kind: 'user' }>,
			'kind' | 'teamInput' | 'text' | 'from' | 'pills' | 'images' | 'senderName' | 'senderDetails'
	  > & {
			delegated?: boolean;
			report?: 'finished' | 'stopped';
	  })
	/**
	 * At most one turn, though a message or note within the turn splits it into several. The
	 * one it ended with (`endedAt`) has what the turn used, where its agent said, and how long
	 * it `took` (ms), where it said when it began.
	 */
	| {
			kind: 'agent';
			provider?: Agent;
			parts: Part[];
			changes?: TurnChanges;
			usage?: TurnUsage;
			took?: number;
			endedAt?: string;
	  }
	/** `working`: what it says is still going on. */
	| { kind: 'note'; text: string; working?: boolean };

/** What a compaction says in passing. */
export function compactionNote(item: Extract<TranscriptItem, { kind: 'compaction' }>) {
	const { status, tokensBefore: before, tokensAfter: after } = item;
	if (status === 'running') return 'Compacting the conversation';
	if (status === 'failed') return 'Could not compact the conversation';
	if (status === 'cancelled') return 'Stopped compacting the conversation';
	const counts =
		before !== undefined && after !== undefined
			? `, ${tokens(before)} → ${tokens(after)} tokens`
			: '';
	return `Compacted the conversation${counts}`;
}

/** Read the envelope stored with a child report, including reports in older conversations. */
export function childReport(item: { text: string; from?: string | null }) {
	if (!item.from || item.from.startsWith('external:')) return;
	const match =
		/^Your agent “(?<name>[^\n]*)” \((?<id>[^)\n]+)\) (?<status>finished its turn\.(?:\n\n|$)|stopped: )/.exec(
			item.text
		);
	const notice = match?.groups;
	if (!match || !notice || notice.id !== item.from) return;
	const report: 'finished' | 'stopped' = notice.status.startsWith('finished')
		? 'finished'
		: 'stopped';
	const text = item.text
		.slice(match[0].length)
		.replace(/^\(Its reply begins earlier; see read_workspace\.\)\n\n(?=…)/, '');
	return { report, senderName: notice.name, text };
}

/** Groups a flat transcript into replies, one per turn (its end is what ends a reply, since what
 * started the next one may not be shown), merging consecutive tool calls into one part. */
export function toBlocks(
	transcript: (TranscriptItem | Insertion)[] | SubagentItem['items']
): Block[] {
	const blocks: Block[] = [];
	let turnNumber = 0;

	for (const item of transcript) {
		if (item.kind === 'insert') {
			blocks.push(item);
			continue;
		}
		if (item.kind === 'message') {
			if (!item.text) continue;
			if (item.incoming) {
				blocks.push({ kind: 'user', text: item.text, delegated: true });
				continue;
			}
		}
		if ((item.kind === 'text' || item.kind === 'message') && isBrowserCompletion(item.text))
			continue;
		if (item.kind === 'note') {
			blocks.push({ kind: 'note', text: item.text });
			continue;
		}
		if (item.kind === 'compaction') {
			const working = item.status === 'running';
			blocks.push({ kind: 'note', text: compactionNote(item), ...(working && { working }) });
			continue;
		}
		if (item.kind === 'user') {
			blocks.push({
				kind: 'user',
				...(item.teamInput && { teamInput: item.teamInput }),
				text: item.text,
				...(item.pills?.length && { pills: item.pills }),
				...(item.images?.length && { images: item.images }),
				...(item.from && { from: item.from }),
				...(item.senderDetails && { senderDetails: item.senderDetails }),
				...(item.senderName && { senderName: item.senderName }),
				// last: a report names the teammate, where the sender's name is its session's title
				...childReport(item)
			});
			continue;
		}

		if (item.kind === 'turn') {
			turnNumber++;
			// the reply it ends, before anything said in passing since (a compaction)
			let agent = blocks.findLast((block) => block.kind !== 'note' && block.kind !== 'insert');
			if (agent?.kind !== 'agent' || agent.endedAt) {
				// a turn that said nothing leaves no reply, unless there are changes to review
				if (!item.diff) continue;
				blocks.push((agent = { kind: 'agent', parts: [] }));
			}
			if (item.agent) agent.provider = item.agent;
			agent.endedAt = item.at;
			if (item.diff) agent.changes = { number: turnNumber, diff: item.diff };
			if (item.usage) agent.usage = item.usage;
			if (item.startedAt) agent.took = Date.parse(item.at) - Date.parse(item.startedAt);
			continue;
		}

		let agent = blocks.at(-1);
		if (agent?.kind !== 'agent' || agent.endedAt)
			blocks.push((agent = { kind: 'agent', parts: [] }));

		const last = agent.parts.at(-1);
		if (item.kind === 'tool') {
			if (last?.kind === 'tools') last.tools.push(item);
			else agent.parts.push({ kind: 'tools', tools: [item] });
		} else if (item.kind === 'text' || item.kind === 'message') {
			agent.parts.push({ kind: 'text', text: item.text });
		} else if (item.kind === 'subagent') {
			agent.parts.push(item);
		} else if (item.kind === 'plan') {
			agent.parts.push({ kind: 'plan', id: item.id, plan: item.plan });
		} else if (item.kind === 'question') {
			const { at, ...question } = item;
			void at;
			agent.parts.push(question);
		} else {
			agent.parts.push({
				kind: 'error',
				error: item.error,
				...(item.detail && { detail: item.detail })
			});
		}
	}

	return blocks;
}

/** Whether a turn is over here, rather than cut off from outside and carried on. */
export const endsTurn = (item: TranscriptItem) => item.kind === 'turn' && !item.carriedOn;

/** Each delivery owns only the output up to the next input or turn end.
 * Other assignments, direct tab messages and background turns stay out. */
export function threadExchanges(transcript: TranscriptItem[], input: number, reply?: string) {
	const exchanges = [];
	let number = 0;
	for (let i = 0; i < transcript.length; i++) {
		const request = transcript[i];
		if (request.kind === 'turn') number++;
		if (request.kind !== 'user') continue;
		const root = request.teamInput === input;
		if (!root && request.threadInput !== input) continue;
		let end = i + 1;
		while (
			end < transcript.length &&
			transcript[end].kind !== 'user' &&
			!endsTurn(transcript[end])
		) {
			end++;
		}
		const items = transcript.slice(i + 1, end);
		// Some agents repeat the exact handoff in their closing message.
		const last = items.at(-1);
		const echoed = root && reply && last?.kind === 'text' && last.text.trim() === reply.trim();
		if (echoed) items.pop();
		const parts: (Part | Interruption)[] = [];
		let from = 0;
		const say = (to?: number) => {
			for (const block of toBlocks(items.slice(from, to)))
				if (block.kind === 'agent') parts.push(...block.parts);
		};
		for (const [at, item] of items.entries()) {
			if (item.kind !== 'turn') continue;
			say(at);
			number++;
			parts.push({
				kind: 'interruption',
				...(item.diff && { changes: { number, diff: item.diff } })
			});
			from = at + 1;
		}
		say();
		const turn = transcript[end];
		const changes =
			turn?.kind === 'turn' && turn.diff ? { number: number + 1, diff: turn.diff } : undefined;
		exchanges.push({
			request,
			root,
			parts,
			hasFinalReply: turn?.kind === 'turn' && !echoed,
			...(changes && { changes })
		});
		i = end - 1;
	}
	return exchanges;
}

/** Provider IDs identify a child even when its row is several levels deep. */
export function* subagents(
	items: TranscriptItem[] | SubagentItem['items'],
	parent?: SubagentItem
): Generator<{ child: SubagentItem; parent?: SubagentItem }> {
	for (const child of items) {
		if (child.kind !== 'subagent') continue;
		yield { child, parent };
		yield* subagents(child.items, child);
	}
}

export function subagentBlocks(child: SubagentItem): Block[] {
	const blocks = toBlocks(child.items);
	const notices = {
		failed: 'Subagent failed',
		stopped: 'Subagent stopped',
		waiting: 'Waiting for input'
	};
	if (child.state === 'failed' || child.state === 'stopped' || child.state === 'waiting')
		blocks.push({ kind: 'note', text: notices[child.state] });
	else if (!blocks.length)
		blocks.push({ kind: 'note', text: child.description || 'No activity reported yet.' });
	return blocks;
}
