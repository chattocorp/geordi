import { agentName } from '@geordi/ui/agents';
import { conversationMarkdown } from '@geordi/ui/pills';
import { isBrowserCompletion } from './agent-directives.ts';
import { childReport } from './transcript.ts';
import type { SubagentItem, TranscriptItem } from './server/workspace-projection.ts';

export type ConversationSource = {
	title: string;
	speaker: string;
	transcript: TranscriptItem[] | SubagentItem['items'];
	senders?: Record<string, string>;
	parent?: string;
	running?: boolean;
};

/** Read the full tab, including messages outside the virtualised viewport. */
export function copyText({
	title,
	speaker,
	transcript,
	senders,
	parent,
	running
}: ConversationSource) {
	const messages: string[] = [];
	function add(who: string, body: string) {
		if (body) messages.push('## ' + who.replace(/[\r\n]+/g, ' ') + '\n\n' + body);
	}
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
				const images = item.images?.length ?? 0;
				const parts = [report?.text ?? item.text];
				if (images)
					parts.push(images === 1 ? '*[Image attached]*' : `*[${images} images attached]*`);
				add(who, parts.filter(Boolean).join('\n\n'));
				break;
			}
			case 'question':
				reply = '';
				item.questions.forEach((question, index) => {
					add(speaker, question.question);
					const answer = item.answers?.[index];
					if (answer) add(item.route === 'parent' ? 'Parent agent' : 'You', answer);
				});
				break;
			case 'text':
				if (!isBrowserCompletion(item.text)) reply = item.text;
				break;
			case 'error':
				reply = '';
				break;
			case 'turn':
				add(item.agent ? agentName[item.agent] : speaker, reply);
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
	return messages.length ? conversationMarkdown(title, messages) : null;
}
