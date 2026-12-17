import { fence, whereIs, type ReviewComment } from '#lib/review.ts';
import type { TeamReference } from '#lib/server/workspace-projection.ts';
import type { DiffScope } from './DiffWindow.svelte';
import { referenceFor, type TeamItem } from './team-work.ts';

export type Feedback = ReviewComment & {
	recipientId: string;
	ref: string;
	item: TeamItem;
	scope?: DiffScope;
	version?: string | number;
	earlier?: boolean;
};

export function recipientIds(items: { recipientId: string }[]) {
	return [...new Set(items.map((item) => item.recipientId))];
}

function format(comment: Feedback) {
	const marks = fence(comment.quote);
	const pathMarks = fence(comment.path, 1);
	return [
		comment.ref +
			(comment.earlier ? ' (earlier version)' : '') +
			', ' +
			pathMarks +
			comment.path +
			pathMarks +
			', ' +
			whereIs(comment.range),
		marks + 'diff\n' + comment.quote + '\n' + marks,
		comment.body
	]
		.filter(Boolean)
		.join('\n\n');
}

type Post = {
	text: string;
	mentions: string[];
	reference?: TeamReference;
	commentIds: string[];
	withDraft: boolean;
};

/** Each review goes to one person and links back to one comparison, even across files. */
export function teamPosts(
	comments: Feedback[],
	targets: string[],
	text: string,
	hasImages: boolean,
	reference?: TeamReference,
	label?: string
): Post[] {
	const reviews = new Map<string, Post>();
	const groupKey = (recipient: string, ref: TeamReference) => JSON.stringify([recipient, ref]);
	for (const comment of comments) {
		const ref = referenceFor(comment.item, comment.scope);
		const key = groupKey(comment.recipientId, ref);
		const review = reviews.get(key);
		if (review) {
			review.text += '\n\n' + format(comment);
			review.commentIds.push(comment.id);
		} else {
			reviews.set(key, {
				text: format(comment),
				mentions: [comment.recipientId],
				reference: { ...ref, path: comment.path },
				commentIds: [comment.id],
				withDraft: false
			});
		}
	}
	const posts = [...reviews.values()];
	if (!text && !hasImages) return posts;
	// Keep a note with a single review when its audience matches. Otherwise send
	// the note once, without attaching any of the reviews to it.
	if (
		posts.length === 1 &&
		targets.length === 1 &&
		targets[0] === posts[0].mentions[0] &&
		(!reference || reviews.has(groupKey(targets[0], reference)))
	) {
		if (text) posts[0].text += '\n\n' + text;
		posts[0].withDraft = true;
	} else {
		posts.unshift({
			text: label ? label + ' · ' + text : text,
			mentions: targets,
			reference,
			commentIds: [],
			withDraft: true
		});
	}
	return posts;
}
