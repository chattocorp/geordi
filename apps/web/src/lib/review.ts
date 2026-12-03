import type { FileDiffMetadata } from '@pierre/diffs';
import * as v from 'valibot';

/**
 * Comments on a workspace's changes (FDR-022): written on lines of a diff, kept as a draft,
 * and sent to the agent as one message.
 */

const side = v.picklist(['deletions', 'additions']);
export type Side = v.InferOutput<typeof side>;

/** Lines of a diff, as the viewer selects them: from one line to another, either side. */
export const lineRange = v.object({
	start: v.number(),
	side: v.optional(side),
	end: v.number(),
	endSide: v.optional(side)
});
export type LineRange = v.InferOutput<typeof lineRange>;

export const reviewComment = v.object({
	id: v.string(),
	path: v.string(),
	range: lineRange,
	/** The lines commented on, as they were when the comment was written: a unified diff. */
	quote: v.string(),
	body: v.pipe(v.string(), v.trim(), v.minLength(1))
});
export type ReviewComment = v.InferOutput<typeof reviewComment>;

/** A line of the unified diff: its number before the change, after it, or both. */
type Row = { old?: number; new?: number; text: string };

/** Every line of the diff in the order it shows them, unchanged ones included. */
export function rowsOf(diff: FileDiffMetadata): Row[] {
	const rows: Row[] = [];
	const { deletionLines: was, additionLines: is } = diff;
	let o = 0;
	let n = 0;
	const text = (line: string | undefined) => (line ?? '').replace(/\r?\n$/, '');
	const unchanged = (until: number) => {
		for (; n < until; o++, n++) rows.push({ old: o + 1, new: n + 1, text: text(is[n]) });
	};
	for (const hunk of diff.hunks)
		for (const block of hunk.hunkContent) {
			unchanged(block.additionLineIndex);
			if (block.type === 'context') unchanged(block.additionLineIndex + block.lines);
			else {
				for (o = block.deletionLineIndex; o < block.deletionLineIndex + block.deletions; o++)
					rows.push({ old: o + 1, text: text(was[o]) });
				for (n = block.additionLineIndex; n < block.additionLineIndex + block.additions; n++)
					rows.push({ new: n + 1, text: text(is[n]) });
			}
		}
	unchanged(is.length);
	return rows;
}

const MAX_QUOTED = 40;

/** The lines a range covers, as a unified diff; undefined if the diff has no such lines. */
export function quote(diff: FileDiffMetadata, range: LineRange): string | undefined {
	const rows = rowsOf(diff);
	const at = (line: number, side: Side = 'additions') =>
		rows.findIndex((row) => (side === 'deletions' ? row.old : row.new) === line);
	const ends = [at(range.start, range.side), at(range.end, range.endSide ?? range.side)];
	if (ends.includes(-1)) return;
	const [from, to] = ends.sort((a, b) => a - b);
	const lines = rows
		.slice(from, to + 1)
		.map((row) => (row.old && row.new ? ' ' : row.old ? '-' : '+') + row.text);
	if (lines.length <= MAX_QUOTED) return lines.join('\n');
	const more = lines.length - MAX_QUOTED;
	return [...lines.slice(0, MAX_QUOTED), `… ${more} more line${more === 1 ? '' : 's'}`].join('\n');
}

/** Where a comment is, for people: "line 12", "lines 12–15", "removed line 3". */
export function whereIs({ start, end, side, endSide }: LineRange) {
	const [from, to] = [start, end].sort((a, b) => a - b);
	const removed = side === 'deletions' && (endSide ?? side) === 'deletions' ? 'removed ' : '';
	return from === to ? `${removed}line ${from}` : `${removed}lines ${from}–${to}`;
}

/** A fence that the quoted text can't close. */
function fence(text: string) {
	const longest = Math.max(2, ...(text.match(/`+/g) ?? []).map((run) => run.length));
	return '`'.repeat(longest + 1);
}

/** The review as the agent receives it: each comment with its file, lines and the lines quoted. */
export function reviewMessage(comments: ReviewComment[], text = '') {
	if (!comments.length) return text;
	const parts = comments.map((comment) => {
		const marks = fence(comment.quote);
		return [
			`**\`${comment.path}\`, ${whereIs(comment.range)}**`,
			`${marks}diff\n${comment.quote}\n${marks}`,
			comment.body
		].join('\n\n');
	});
	const intro = comments.length === 1 ? 'A comment on your changes:' : 'Comments on your changes:';
	return [intro, ...parts, text].filter(Boolean).join('\n\n');
}
