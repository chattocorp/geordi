import * as v from 'valibot';
import { reviewComment, type ReviewComment } from './review.ts';

/**
 * Comments on each workspace's changes that are not sent yet (FDR-023). They are this
 * browser's, like the arrangement of a window: kept in localStorage, and shared by its windows.
 */

const prefix = 'geordi:review:';
const comments = v.array(reviewComment);

function load(key: string): ReviewComment[] {
	try {
		const parsed = v.safeParse(comments, JSON.parse(localStorage.getItem(key) ?? '[]'));
		return parsed.success ? parsed.output : [];
	} catch {
		return [];
	}
}

const drafts = $state<Record<string, ReviewComment[]>>({});

if (typeof window !== 'undefined') {
	try {
		for (let i = 0; i < localStorage.length; i++) {
			const key = localStorage.key(i);
			if (key?.startsWith(prefix)) drafts[key.slice(prefix.length)] = load(key);
		}
	} catch {
		// storage unavailable: drafts last as long as the page
	}
	// what another window adds shows here too
	window.addEventListener('storage', ({ key }) => {
		if (key?.startsWith(prefix)) drafts[key.slice(prefix.length)] = load(key);
	});
}

function save(workspaceId: string, list: ReviewComment[]) {
	drafts[workspaceId] = list;
	try {
		if (list.length) localStorage.setItem(prefix + workspaceId, JSON.stringify(list));
		else localStorage.removeItem(prefix + workspaceId);
	} catch {
		// storage unavailable: kept for this page only
	}
}

/** The comment to bring into view, once its diff shows it: one picked from the composer's list. */
export const commentToShow = $state<{ id?: string }>({});

/** The workspace's comments not sent yet, in the order they were written. */
export function draftComments(workspaceId: string): ReviewComment[] {
	return drafts[workspaceId] ?? [];
}

export function addComment(workspaceId: string, comment: Omit<ReviewComment, 'id'>) {
	save(workspaceId, [...draftComments(workspaceId), { ...comment, id: crypto.randomUUID() }]);
}

export function editComment(workspaceId: string, id: string, body: string) {
	save(
		workspaceId,
		draftComments(workspaceId).map((comment) =>
			comment.id === id ? { ...comment, body } : comment
		)
	);
}

/** Takes comments away: removed, or sent. */
export function dropComments(workspaceId: string, ids: string[]) {
	save(
		workspaceId,
		draftComments(workspaceId).filter((comment) => !ids.includes(comment.id))
	);
}
