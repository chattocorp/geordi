import { createHmac, timingSafeEqual } from 'node:crypto';
import { error } from '@sveltejs/kit';
import { isExternal, type createAgentAccess } from './agent-access.ts';
import { chatMember, starterOf } from './workspace-family.ts';
import type { createWorkspaceProjection, Workspace } from './workspace-projection.ts';

// Check before looking up a preset and again at creation. A workspace target
// would override the repository and could put a new agent back in the team.
export function checkTeamStart(caller: Workspace | null, repository?: string, workspace?: string) {
	if (
		caller &&
		chatMember(caller) &&
		(!repository || repository === caller.repoId || workspace !== undefined)
	)
		error(
			400,
			'In Team Chat, start_agent requires another repository from list_repositories and its own worktree. For this repository, use post_message with member IDs from read_chat. The lead can set worktree to "own" for a separate branch.'
		);
}

export function createWorkspaceAccess(
	projection: ReturnType<typeof createWorkspaceProjection>,
	access: ReturnType<typeof createAgentAccess>,
	secret: string,
	supervisedBy: (id: string) => Workspace[]
) {
	/**
	 * The agent API token of a workspace. Tokens are derived, not stored: one is valid while
	 * the workspace's agent is at work, which the event log knows. So agents keep their
	 * access across a restart of the forge. It is the same for as long as the workspace
	 * lives: its agent's CLI runs across turns, and is handed it once, when it starts.
	 */
	function tokenFor(workspace: Workspace): string {
		return `${workspace.id}.${createHmac('sha256', secret).update(workspace.id).digest('base64url')}`;
	}

	/** The workspace a valid agent API token belongs to, or `null`. */
	function authenticate(token: string): string | null {
		if (isExternal(token)) return access.authenticate(token);
		const workspace = projection.get().get(token.split('.')[0]);
		if (workspace?.status !== 'running') return null;
		const expected = Buffer.from(tokenFor(workspace));
		const given = Buffer.from(token);
		return given.length === expected.length && timingSafeEqual(given, expected)
			? workspace.id
			: null;
	}

	/**
	 * Whether the caller may see a repository's workspaces: an external client, those it was
	 * granted, and so may the agents it started (directly or not), or they would be its way
	 * around that.
	 */
	function reaches(callerId: string, repoId: string): boolean {
		const workspace = projection.get().get(callerId);
		const starter = workspace && starterOf(workspace);
		if (starter) return reaches(starter, repoId);
		return !isExternal(callerId) || access.reaches(callerId, repoId);
	}

	/** Whether the caller may see a workspace: one in a repository it reaches. */
	const sees = (callerId: string, workspace: Workspace) => reaches(callerId, workspace.repoId);

	/** A workspace the caller may see. Any other doesn't exist for it. */
	function findFor(callerId: string, id: string): Workspace {
		const workspace = projection.get().get(id);
		if (!workspace || !sees(callerId, workspace)) error(404, `Workspace ${id} not found`);
		return workspace;
	}

	/** A workspace the caller started (directly or not). Anything else doesn't exist for it. */
	function findControlled(callerId: string, id: string): Workspace {
		const workspace = supervisedBy(callerId).find((candidate) => candidate.id === id);
		if (!workspace) error(404, `Agent ${id} is not one of yours to supervise`);
		return workspace;
	}

	return { tokenFor, authenticate, reaches, sees, findFor, findControlled };
}
