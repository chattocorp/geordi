/** Offsets in the unabridged message (LF line endings). */
export type Pill = {
	from: number;
	to: number;
} & (
	| { kind: 'file' | 'folder' | 'reference' | 'skill' | 'text' | 'conversation' }
	| { kind: 'recipient'; recipientId: string }
);
export type CheckPaths = (paths: string[]) => PromiseLike<('file' | 'folder' | null)[]>;

export function validPills(value: unknown, length: number, draft = false): value is Pill[] {
	let end = 0;
	return (
		Array.isArray(value) &&
		value.every((p) => {
			if (
				!p ||
				!(p.kind === 'recipient'
					? draft && typeof p.recipientId === 'string' && p.recipientId
					: ['file', 'folder', 'reference', 'skill', 'text', 'conversation'].includes(p.kind)) ||
				!Number.isInteger(p.from) ||
				!Number.isInteger(p.to) ||
				p.from < end ||
				p.to <= p.from ||
				p.to > length
			)
				return false;
			end = p.to;
			return true;
		})
	);
}

/** Insert at the editor's last selection, keeping the edit undoable. */
export function insertInComposer(form: HTMLFormElement, text: string, pills: Pill[] = []) {
	form.dispatchEvent(new CustomEvent('composerinsert', { detail: { text, pills } }));
}

export function offsetPills(pills: Pill[], by: number) {
	return pills.map((p) => ({ ...p, from: p.from + by, to: p.to + by }));
}

export function pathLines(text: string) {
	const lines = text.replace(/\n$/, '').split('\n');
	if (lines.length > 100) return;
	const paths = lines.map((line) => line.replace(/^"([^"]+)"$/, '$1'));
	if (
		paths.some(
			(path) =>
				!path ||
				path.length > 4096 ||
				path.trim() !== path ||
				/\p{Cc}/u.test(path) ||
				path.includes('://') ||
				(!path.includes('/') && !/^[\w.-]+$/.test(path))
		)
	)
		return;
	return paths;
}

// Keep identification in the Markdown itself so it survives plain-text clipboards.
export function conversationMarkdown(title: string, messages: string[]) {
	const heading = title.replace(/[\r\n]+/g, ' ').trim() || 'Conversation';
	const count = messages.length === 1 ? '1 message' : messages.length + ' messages';
	return ['# ' + heading, '*Geordi conversation · ' + count + '*', ...messages].join('\n\n');
}

export function conversationLabel(text: string) {
	const header =
		/^# ([^\n]+)\n\n\*Geordi conversation · ([1-9]\d* messages?)\*\n\n## [^\n]+\n\n/.exec(text);
	if (header) return { title: header[1], count: header[2] };
}

export type ConversationSnapshot = { title: string; count: string; text: string };

// Both the editor and rendered messages mount pills in separate Svelte roots.
// Let the nearest workspace take the preview, if there is one.
const previewEvent = 'geordi:preview-conversation';

export function requestPreview(node: EventTarget, detail: ConversationSnapshot) {
	return !node.dispatchEvent(
		new CustomEvent(previewEvent, { bubbles: true, cancelable: true, detail })
	);
}

export function previewConversations(open: (snapshot: ConversationSnapshot) => void) {
	return (node: HTMLElement) => {
		function preview(event: Event) {
			event.preventDefault();
			open((event as CustomEvent<ConversationSnapshot>).detail);
		}
		node.addEventListener(previewEvent, preview);
		return () => node.removeEventListener(previewEvent, preview);
	};
}
