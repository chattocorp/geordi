import type { AgentEvent } from '@geordi/protocol';

/**
 * What the agent says in a turn, by message ID. A message can go on after it was passed on
 * (Codex starts tools while it writes): it is then said again, whole. Text without an ID is
 * passed on once.
 */
export function agentMessages(emit: (event: AgentEvent) => void) {
	const messages = new Map<string, string>();
	/** The messages with text not passed on yet. */
	const unsaid = new Set<string>();
	function set(id: string, text: string) {
		if (messages.get(id) === text) return;
		// text without an ID ends where a message with one goes on
		if (id && messages.has('')) flush();
		messages.set(id, text);
		unsaid.add(id);
	}
	function flush() {
		for (const id of unsaid) {
			const text = messages.get(id);
			if (text) emit({ kind: 'text', ...(id && { id }), text });
		}
		unsaid.clear();
		messages.delete('');
	}
	return {
		set,
		append(id: string | null | undefined, text: string) {
			const key = id ?? '';
			set(key, (messages.get(key) ?? '') + text);
		},
		flush,
		/** The turn is over: nothing of it goes on in the next. */
		end() {
			flush();
			messages.clear();
		}
	};
}
