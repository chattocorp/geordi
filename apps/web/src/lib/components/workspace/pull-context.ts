import { parsePatchFiles, processFile, type FileDiffMetadata } from '@pierre/diffs';

/** Rebuild the old side of the upstream patch from its exact head blob.
 * Keep the forge's hunks and line anchors, even if a local diff would align
 * repeated lines differently. Never fill gaps in a mismatched patch. */
function beforePatch(diff: FileDiffMetadata, head: string) {
	const lines = head ? head.split(/(?<=\n)/) : [];
	const old: string[] = [];
	let next = 0;
	for (const hunk of diff.hunks) {
		const { additionCount, deletionCount, additionLineIndex, deletionLineIndex } = hunk;
		const start = hunk.additionStart - (additionCount ? 1 : 0);
		const before = hunk.deletionStart - (deletionCount ? 1 : 0);
		if (
			start < next ||
			start + additionCount > lines.length ||
			old.length + start - next !== before
		)
			return;
		for (; next < start; next++) old.push(lines[next]);
		for (let i = 0; i < additionCount; i++, next++) {
			// A forge can omit the newline after the last line of a hunk.
			const patch = diff.additionLines[additionLineIndex + i];
			if (patch?.replace(/\r?\n$/, '') !== lines[next].replace(/\r?\n$/, '')) return;
		}
		for (let i = 0; i < deletionCount; i++) {
			const line = diff.deletionLines[deletionLineIndex + i];
			if (line === undefined) return;
			old.push(line);
		}
	}
	return old.join('') + lines.slice(next).join('');
}

/** Use the supplied hunks immediately. Upgrade to an expandable diff only
 * when the old and new sides agree with the same comparison. */
export function parsePullPatch(name: string, text: string, head?: string | null) {
	// GitHub sends only hunks and can omit the last line break. A fixed
	// header keeps filenames with spaces or special characters out of the parser.
	const header = text.startsWith('@@') ? 'diff --git a/file b/file\n--- a/file\n+++ b/file\n' : '';
	const unified = header + text + (text.endsWith('\n') ? '' : '\n');
	let partial: FileDiffMetadata | null = null;
	try {
		const diff = parsePatchFiles(unified)[0]?.files[0];
		if (!diff?.hunks.length) return null;
		partial = { ...diff, name };
		if (head == null) return partial;
		const old = beforePatch(diff, head);
		if (old === undefined) return partial;
		const full = processFile(unified, {
			oldFile: { name, contents: old },
			newFile: { name, contents: head }
		});
		if (full?.hunks.length) return { ...full, name };
	} catch {
		// Incomplete upstream patches can still be useful without context.
	}
	return partial;
}
