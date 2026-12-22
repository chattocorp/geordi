import { agentName } from '@geordi/ui/agents';
import { conversationMarkdown } from '@geordi/ui/pills';
import { isBrowserCompletion } from './agent-directives.ts';
import { childReport, type Insertion, type Part } from './transcript.ts';
import type { SubagentItem, TranscriptItem } from './server/workspace-projection.ts';

export type ConversationSource = {
	title: string;
	speaker: string;
	transcript: (TranscriptItem | SubagentItem['items'][number] | Insertion)[];
	insert?: (seq: number, writer: ReturnType<typeof conversationWriter>) => void;
	/** Team members keep their name even if they switch providers. */
	teamMember?: boolean;
	senders?: Record<string, string>;
	parent?: string;
	running?: boolean;
};

export function conversationWriter(title: string) {
	const messages: string[] = [];
	function add(who: string, body: string) {
		if (body) messages.push('## ' + who.replace(/[\r\n]+/g, ' ') + '\n\n' + body);
	}
	function message(who: string, text: string, images = 0) {
		const parts = [text];
		if (images) parts.push(images === 1 ? '*[Image attached]*' : `*[${images} images attached]*`);
		add(who, parts.filter(Boolean).join('\n\n'));
	}
	function question(speaker: string, item: Extract<Part, { kind: 'question' }>) {
		item.questions.forEach((question, index) => {
			add(speaker, question.question);
			const answer = item.answers?.[index];
			if (answer) add(item.route === 'parent' ? 'Parent agent' : 'You', answer);
		});
	}
	function finish() {
		return messages.length ? conversationMarkdown(title, messages) : null;
	}
	return { add, message, question, finish };
}
/** Read the full tab, including messages outside the virtualised viewport. */
export function copyText({
	title,
	speaker,
	transcript,
	senders,
	parent,
	running,
	insert,
	teamMember
}: ConversationSource) {
	const writer = conversationWriter(title);
	const { add } = writer;
	// Only the last text of a finished turn is a reply. Steering and questions
	// interrupt progress without ending the turn.
	let reply = '';
	for (const item of transcript) {
		switch (item.kind) {
			case 'user': {
				reply = '';
				const report = childReport(item);
				const who = item.from
					? report?.senderName || senders?.[item.from] || item.senderName || 'Another agent'
					: 'You';
				writer.message(who, report?.text ?? item.text, item.images?.length);
				break;
			}
			case 'question':
				reply = '';
				writer.question(speaker, item);
				break;
			case 'insert':
				insert?.(item.seq, writer);
				break;
			case 'text':
				if (!isBrowserCompletion(item.text)) reply = item.text;
				break;
			case 'error':
				reply = '';
				break;
			case 'turn':
				if (item.carriedOn) break;
				add(!teamMember && item.agent ? agentName[item.agent] : speaker, reply);
				reply = '';
				break;
			case 'message':
				// Native subagents report individual messages without turn markers.
				if (item.incoming) add(parent || 'Parent agent', item.text);
				else if (!isBrowserCompletion(item.text)) add(speaker, item.text);
				break;
		}
	}
	if (!running) add(speaker, reply);
	return writer.finish();
}
