import * as v from 'valibot';
import { perWorkspace } from './per-workspace.svelte.ts';
import { reviewComment } from './review.ts';

/**
 * Comments on each workspace's changes that are not sent yet (FDR-023). They are this
 * browser's, like the arrangement of a window: kept in localStorage, and shared by its windows.
 */

// Only the local draft needs to know which comparison to reopen.
const draftComment = v.object({
	...reviewComment.entries,
	scope: v.optional(v.picklist(['uncommitted', 'unpushed']))
});
type DraftComment = v.InferOutput<typeof draftComment>;

const drafts = perWorkspace(
	'geordi:review:',
	v.array(draftComment),
	(): DraftComment[] => [],
	(list) => !list.length
);
const save = drafts.set;

/** The comment to bring into view, once its diff shows it: one picked from the composer's list. */
export const commentToShow = $state<{ id?: string }>({});

/** The workspace's comments not sent yet, in the order they were written. */
export function draftComments(workspaceId: string): DraftComment[] {
	return drafts.get(workspaceId);
}

export function addComment(workspaceId: string, comment: Omit<DraftComment, 'id'>) {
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
