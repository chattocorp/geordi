import type { PullRequest } from '@geordi/protocol';
import type { FileDiffMetadata } from '@pierre/diffs';
import * as v from 'valibot';

// A bare number belongs to the chat's repository, including saved comparisons.
export function teamPullKey(number: string, repoId?: string) {
	return repoId ? repoId + '#' + number : number;
}

export function teamPullRef(key: string) {
	const separator = key.indexOf('#');
	return separator < 0
		? { pull: key }
		: { repoId: key.slice(0, separator), pull: key.slice(separator + 1) };
}

// The upstream comparison can change at either end of the pull request.
export function pullRevision(pull?: PullRequest) {
	return JSON.stringify([pull?.state, pull?.base, pull?.baseSha, pull?.headSha]);
}

// Keep comparison snapshots small, whether the PR came from branch history or a thread.
export function teamPullSummary(pull: PullRequest) {
	if (pull.state === 'unknown') return;
	const { state } = pull;
	return {
		number: pull.number,
		title: pull.title,
		stats: pull.stats,
		state,
		revision: pullRevision(pull),
		...(pull.state === 'open' && {
			draft: pull.draft,
			checks: pull.checks?.state,
			review: pull.review,
			conflicts: pull.conflicts
		})
	};
}

/**
 * Comments on a workspace's changes (FDR-023): written on lines of a diff, kept as a draft,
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
	/** The upstream PR whose diff this came from. Workspace comments have no PR number. */
	pull: v.optional(v.pipe(v.string(), v.regex(/^\d{1,10}$/))),
	/** The PR's source branch at the time of review, when known. */
	pullBranch: v.optional(v.pipe(v.string(), v.minLength(1), v.maxLength(4096))),
	range: lineRange,
	/** The lines commented on, as they were when the comment was written: a unified diff. */
	quote: v.pipe(v.string(), v.maxLength(20_000)),
	body: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(20_000))
});

/** At most this many comments go out in one message. */
export const MAX_COMMENTS = 100;
export type ReviewComment = v.InferOutput<typeof reviewComment>;

/** A line of the unified diff: its number before the change, after it, or both. */
type Row = { old?: number; new?: number; text: string };

/** Every line of the diff in the order it shows them, unchanged ones included. */
export function rowsOf(diff: FileDiffMetadata): Row[] {
	const rows: Row[] = [];
	const { deletionLines: was, additionLines: is } = diff;
	let o = 0;
	let n = 0;
	let oldOffset = 1;
	let newOffset = 1;
	const text = (line: string | undefined) => (line ?? '').replace(/\r?\n$/, '');
	const unchanged = (until: number) => {
		for (; n < until; o++, n++)
			rows.push({ old: o + oldOffset, new: n + newOffset, text: text(is[n]) });
	};
	for (const hunk of diff.hunks) {
		if (diff.isPartial) {
			// A patch packs the lines of each hunk together, but the viewer uses file line numbers.
			o = hunk.deletionLineIndex;
			n = hunk.additionLineIndex;
			oldOffset = hunk.deletionStart - o;
			newOffset = hunk.additionStart - n;
		}
		for (const block of hunk.hunkContent) {
			unchanged(block.additionLineIndex);
			if (block.type === 'context') unchanged(block.additionLineIndex + block.lines);
			else {
				for (o = block.deletionLineIndex; o < block.deletionLineIndex + block.deletions; o++)
					rows.push({ old: o + oldOffset, text: text(was[o]) });
				for (n = block.additionLineIndex; n < block.additionLineIndex + block.additions; n++)
					rows.push({ new: n + newOffset, text: text(is[n]) });
			}
		}
	}
	if (!diff.isPartial) unchanged(is.length);
	return rows;
}

const MAX_QUOTED = 40;

/** The lines a range covers, from the first shown to the last: undefined if there are none. */
function span(rows: Row[], range: LineRange) {
	const at = (line: number, side: Side = 'additions') =>
		rows.findIndex((row) => (side === 'deletions' ? row.old : row.new) === line);
	const from = at(range.start, range.side);
	const to = at(range.end, range.endSide ?? range.side);
	if (from === -1 || to === -1) return;
	return { from: Math.min(from, to), to: Math.max(from, to), backwards: from > to };
}

/** The lines a range covers, as a unified diff; undefined if the diff has no such lines. */
export function quote(diff: FileDiffMetadata, range: LineRange): string | undefined {
	const rows = rowsOf(diff);
	const lines = span(rows, range);
	if (!lines) return;
	const quoted = rows
		.slice(lines.from, lines.to + 1)
		.map((row) => (row.old && row.new ? ' ' : row.old ? '-' : '+') + row.text);
	if (quoted.length <= MAX_QUOTED) return quoted.join('\n');
	const more = quoted.length - MAX_QUOTED;
	return [...quoted.slice(0, MAX_QUOTED), `… ${more} more line${more === 1 ? '' : 's'}`].join('\n');
}

/**
 * The range in the order the diff shows it, whichever way it was picked: its `end` is the
 * line a comment goes under. Undefined if the diff has no such lines.
 */
export function inOrder(diff: FileDiffMetadata, range: LineRange): LineRange | undefined {
	const lines = span(rowsOf(diff), range);
	if (!lines) return;
	if (!lines.backwards) return range;
	const { start, side, end, endSide } = range;
	return { start: end, side: endSide ?? side, end: start, endSide: side };
}

/** Where a comment is, for people: "line 12", "lines 12–15", "removed line 3". */
export function whereIs({ start, end, side, endSide }: LineRange) {
	const [from, to] = [start, end].sort((a, b) => a - b);
	const removed = side === 'deletions' && (endSide ?? side) === 'deletions' ? 'removed ' : '';
	return from === to ? `${removed}line ${from}` : `${removed}lines ${from}–${to}`;
}

/** A fence that the quoted text can't close. */
export function fence(text: string, minimum = 3) {
	const longest = Math.max(minimum - 1, ...(text.match(/`+/g) ?? []).map((run) => run.length));
	return '`'.repeat(longest + 1);
}

/** Identify the PR and its source branch in the message to the agent. */
function pullLocation({ pull, pullBranch }: ReviewComment) {
	if (!pull) return '';
	if (!pullBranch) return `PR #${pull}, `;
	const marks = fence(pullBranch, 1);
	const branch = marks.length > 1 ? ` ${pullBranch} ` : pullBranch;
	return `PR #${pull} (${marks}${branch}${marks}), `;
}

/** The review as the agent receives it: each comment with its file, lines and the lines quoted. */
export function reviewMessage(comments: ReviewComment[], text = '') {
	if (!comments.length) return text;
	const parts = comments.map((comment) => {
		const marks = fence(comment.quote);
		return [
			`**${pullLocation(comment)}\`${comment.path}\`, ${whereIs(comment.range)}**`,
			`${marks}diff\n${comment.quote}\n${marks}`,
			comment.body
		].join('\n\n');
	});
	const intro = comments.length === 1 ? 'A comment on your changes:' : 'Comments on your changes:';
	return [intro, ...parts, text].filter(Boolean).join('\n\n');
}
