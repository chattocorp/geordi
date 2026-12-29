import { error } from '@sveltejs/kit';
import {
	memberId,
	type createWorkspaceProjection,
	type Workspace
} from './workspace-projection.ts';
import type { WorkspaceSummary } from './workspace-views.ts';

/** Work includes supervised agents in other repositories. They keep the ordinary agent API. */
export function chatMember(w: Workspace | undefined) {
	return w?.team?.delegated ? undefined : w?.team;
}

/**
 * Who may supervise a workspace: its parent (FDR-016), or the external client that
 * started it, while no person has moved it.
 */
export const starterOf = (workspace: Workspace) => workspace.parentId ?? workspace.startedBy;

export function createWorkspaceFamily(
	projection: ReturnType<typeof createWorkspaceProjection>,
	find: (id: string) => Workspace,
	summarise: (workspace: Workspace) => WorkspaceSummary
) {
	/** How many agents started agents to get to this workspace; 0 if a person started it. */
	function depthOf(workspace: Workspace): number {
		const parent = workspace.parentId && projection.get().get(workspace.parentId);
		return parent ? depthOf(parent) + 1 : 0;
	}

	/** The workspaces a workspace's agent (or an external client) started that are still in use. */
	const childrenOf = (id: string) =>
		[...projection.get().values()].filter(
			(workspace) => starterOf(workspace) === id && !workspace.archivedAt
		);

	/** Every workspace the caller started, directly or through the agents it started. */
	const supervisedBy = (id: string): Workspace[] =>
		childrenOf(id).flatMap((child) => [child, ...supervisedBy(child.id)]);

	function teamOf(id: string, includeDelegates = false) {
		const member = find(id);
		const team = chatMember(member);
		if (!team || member.archivedAt) error(409, 'No active team chat');
		const root = find(team.root);
		if (root.archivedAt) error(409, 'This team is archived');
		const members = [...projection.get().values()].filter(
			(w) => w.team?.root === root.id && !w.archivedAt && (includeDelegates || !w.team.delegated)
		);
		return { reader: member, root, members: Map.groupBy(members, memberId) };
	}

	return {
		depthOf,
		childrenOf,
		supervisedBy,
		teamOf,
		/** Purging includes archived sessions linked by either supervision or worktree ownership. */
		purgeFamily(ids: string[]) {
			const all = [...projection.get().values()];
			const family = new Map<string, Workspace>();
			const add = (workspace: Workspace) => {
				if (family.has(workspace.id)) return;
				family.set(workspace.id, workspace);
				for (const other of all)
					if (
						(other.worktreeId === workspace.id || starterOf(other) === workspace.id) &&
						other.id !== workspace.id
					)
						add(other);
			};
			ids.forEach((id) => add(find(id)));
			return family;
		},
		queries: {
			teamRoot: (id: string) => projection.get().get(id)?.team?.root,
			parentOf: (id: string) => projection.get().get(id)?.parentId,
			worktreeOf: (id: string) => projection.get().get(id)?.worktreeId,
			/** The workspaces whose agents started this one, directly or not: the nearest first. */
			ancestors(id: string): WorkspaceSummary[] {
				const found: WorkspaceSummary[] = [];
				for (let at = find(id).parentId; at;) {
					const parent = projection.get().get(at);
					if (!parent || found.some((other) => other.id === parent.id)) break;
					found.push(summarise(parent));
					at = parent.parentId;
				}
				return found;
			},

			/** The workspaces in use that this one's agent started itself, oldest first. */
			children: (id: string): WorkspaceSummary[] => childrenOf(id).map(summarise),

			/**
			 * Workspaces to archive with this one, with each owner before its dependents: its
			 * whole subtree, in every repository (FDR-016).
			 */
			descendants(id: string): string[] {
				find(id);
				const dependents = new Map<string, string[]>();
				for (const workspace of projection.get().values()) {
					if (workspace.archivedAt) continue;
					// A reviewer sent to a different worktree stays with that worktree's owner.
					const owners = [workspace.worktreeId];
					if (workspace.parentId) {
						const parent = projection.get().get(workspace.parentId);
						if (
							workspace.worktreeId === workspace.id ||
							workspace.worktreeId === parent?.worktreeId
						)
							owners.push(workspace.parentId);
					}
					for (const owner of owners) {
						if (owner === workspace.id) continue;
						const group = dependents.get(owner);
						if (group) group.push(workspace.id);
						else dependents.set(owner, [workspace.id]);
					}
				}

				// Nested agents in one worktree can depend on both their parent and its owner.
				const visited = new Set<string>();
				const ordered: string[] = [];
				function visit(owner: string) {
					if (visited.has(owner)) return;
					visited.add(owner);
					for (const child of dependents.get(owner) ?? []) visit(child);
					if (owner !== id) ordered.push(owner);
				}
				visit(id);
				return ordered.reverse();
			},

			/**
			 * Whether anything but this workspace still works in its worktree: only when nothing
			 * does may the worktree go when the workspace is archived.
			 */
			worktreeInUse(id: string): boolean {
				const { worktreeId } = find(id);
				return [...projection.get().values()].some(
					(other) => other.id !== id && other.worktreeId === worktreeId && !other.archivedAt
				);
			},

			/**
			 * The workspaces in use that work in the same worktree as this one, itself included.
			 */
			sharing(id: string): WorkspaceSummary[] {
				const { worktreeId } = find(id);
				return [...projection.get().values()]
					.filter((other) => other.worktreeId === worktreeId && !other.archivedAt)
					.map(summarise);
			}
		}
	};
}
