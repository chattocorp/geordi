import { diffWords } from 'diff';

type Part = { kind: 'same' | 'removed' | 'added'; text: string };
/** `rewritten`: too little is left for one text, so the earlier one comes whole, then the new one. */
export type WordDiff = { rewritten: boolean; parts: Part[] };

const words = (text: string) => text.match(/[\p{L}\p{N}]+/gu)?.length ?? 0;

/** Beyond this many changed words it is a rewrite anyway, and comparing takes too long to wait for. */
const LIMIT = 500;

function rewrite(before: string, after: string): WordDiff {
	return {
		rewritten: true,
		parts: [
			{ kind: 'removed' as const, text: before },
			{ kind: 'added' as const, text: after }
		].filter((part) => part.text)
	};
}

/**
 * What changed between two texts, word by word, to be read as one text. A single word left
 * between two changes joins them: three words replaced read better than two with one between.
 * `null` if they differ in nothing but whitespace.
 */
export function wordDiff(before: string, after: string): WordDiff | null {
	const changes = diffWords(before, after, { maxEditLength: LIMIT });
	if (!changes) return rewrite(before, after);
	if (!changes.some((change) => change.added || change.removed)) return null;

	const parts: Part[] = [];
	let removed = '';
	let added = '';
	function flush() {
		if (removed) parts.push({ kind: 'removed', text: removed });
		// A word and the one in its place would run together
		if (removed && added && !/\s$/.test(removed)) parts.push({ kind: 'same', text: ' ' });
		if (added) parts.push({ kind: 'added', text: added });
		removed = added = '';
	}
	changes.forEach(({ value, added: isNew, removed: isOld }, index) => {
		if (isOld) removed += value;
		else if (isNew) added += value;
		else if (index > 0 && index < changes.length - 1 && words(value) < 2) {
			removed += value;
			added += value;
		} else {
			flush();
			parts.push({ kind: 'same', text: value });
		}
	});
	flush();

	const kept = parts.reduce((sum, part) => sum + (part.kind === 'same' ? words(part.text) : 0), 0);
	return kept < Math.max(words(before), words(after)) / 3
		? rewrite(before, after)
		: { rewritten: false, parts };
}
