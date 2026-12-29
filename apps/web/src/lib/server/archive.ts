import { error } from '@sveltejs/kit';
import { ARCHIVE_CHANGED, type WorktreeRef } from '@geordi/protocol';
import type { createWorkspaces } from './workspaces.ts';

type Parts = {
	checkTerminals(ids: string[]): Promise<void>;
	archiveState(ref: WorktreeRef): Promise<string | null>;
	workspaces: ReturnType<typeof createWorkspaces>;
	/** Refuse an open PR before anything in this team is stopped or removed. */
	checkTeamWorktree(id: string): Promise<unknown>;
	/** Ends every shell of a workspace. */
	closeTerminals(workspaceId: string): void;
	/**
	 * Has a daemon remove a worktree; rejects if it has work that `discard` doesn't allow
	 * losing. `teardown` runs the repository's teardown script first.
	 */
	removeWorktree(
		ref: WorktreeRef,
		reviewed: string | undefined,
		teardown: boolean
	): Promise<unknown>;
};

// Preview and removal must follow the same worktree owners and delegated work.
export function archiveFamily(workspaces: Parts['workspaces'], id: string) {
	const family = [id, ...workspaces.descendants(id)].map(workspaces.summary);
	const repositories = Map.groupBy(family, (w) => w.repoId);
	return { family, repositories };
}

/**
 * Archives a workspace with its whole subtree, in every repository (FDR-016), and agents
 * sharing their worktrees. Each affected workspace
 * has its shells ended, its worktree removed (unless a workspace that stays still works in
 * it) and is taken out of the lists. Conversations and unmerged branches stay.
 *
 * Nothing is archived while any of them is locked (FDR-015) or still working, and none of them can be given
 * anything to do while it goes on: removing a worktree means waiting for a daemon, and an
 * agent must not start in a directory that is on its way out. A worktree with uncommitted
 * or untracked files stops the archiving there (422), unless the person approved that version; what was
 * archived before stays archived, and trying again carries on. Shells are only ended once
 * the worktree is gone: a refusal costs nobody their terminals.
 */
export function createArchiver({
	checkTerminals,
	archiveState,
	workspaces,
	checkTeamWorktree,
	closeTerminals,
	removeWorktree
}: Parts) {
	return async function archive(
		id: string,
		discard: Record<string, string>,
		actor: string | null = null,
		stopAgents = false,
		confirmedIds: string[] = []
	) {
		// children before their parents, so a shared worktree goes with its last user
		const { family, repositories } = archiveFamily(workspaces, id);
		family.reverse();
		// a locked workspace stays, and so does everything archived with it (FDR-015)
		const ids = family.map((workspace) => workspace.id);
		workspaces.refuseLocked(ids);

		// A delegation can arrive while the person is reading the question.
		if (actor === null && (repositories.size > 1 || confirmedIds.length)) {
			const confirmed = new Set(confirmedIds);
			if (ids.some((id) => !confirmed.has(id)))
				error(428, 'Review the workspaces in other repositories before archiving.');
		}

		const busy = family.find((workspace) => workspace.status === 'running');
		if (busy && (!stopAgents || actor !== null))
			error(409, `Stop the agent in “${busy.title}” before archiving`);

		const release = workspaces.hold(
			family.flatMap((workspace) => [workspace.id, workspace.worktreeId]),
			'being archived',
			ids
		);
		try {
			// A confirmation can be stale, and an agent can archive without a preview.
			const trees = family.filter((w) => !w.archivedAt && w.worktree && w.id === w.worktreeId);
			await Promise.all(trees.filter((w) => w.team).map((tree) => checkTeamWorktree(tree.id)));
			// Catch stale previews before stopping anyone or deleting a sibling. The daemon
			// checks again on removal, since stopping agents and teardown can write files.
			if (actor === null)
				await Promise.all(
					trees.map(async (tree) => {
						const current = await archiveState(workspaces.ref(tree.id));
						if (current && current !== discard[tree.id]) error(412, ARCHIVE_CHANGED);
					})
				);
			// A command can start at an idle prompt while the archive dialog is open.
			await checkTerminals(ids);
			if (busy) await workspaces.stopForArchive(ids);
			for (const member of family) {
				const workspace = workspaces.summary(member.id);
				if (workspace.archivedAt) continue;
				if (workspace.worktree && !workspaces.worktreeInUse(workspace.id)) {
					try {
						// The teardown runs what is in the worktree, as the person: only when they archive.
						// An agent archiving the agents it started leaves it to the person (FDR-006).
						const ref = workspaces.ref(workspace.id);
						await removeWorktree(
							ref,
							actor === null ? discard[ref.worktreeId] : undefined,
							actor === null
						);
					} catch (problem) {
						const reason = problem instanceof Error ? problem.message : String(problem);
						error(
							actor === null && reason === ARCHIVE_CHANGED ? 412 : 422,
							workspace.id === id ? reason : `“${workspace.title}”: ${reason}`
						);
					}
				}
				closeTerminals(workspace.id);
				workspaces.archive(workspace.id, actor);
			}
		} finally {
			release();
		}
	};
}
