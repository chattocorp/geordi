import { addUsage } from '#lib/tokens.ts';
import type { ContextUsage, TurnUsage } from '@geordi/protocol';
import type { EventStore, GeordiEvent } from './events/index.ts';
import type { Workspace, createWorkspaceProjection } from './workspace-projection.ts';

// Count each session once, including archived sessions on other branches.
export function usageOwner(w: Workspace) {
	return w.team?.root ?? w.worktreeId;
}

export function sumTokenUsage(members: Iterable<Workspace>) {
	let usage: TurnUsage | undefined;
	for (const member of members) if (member.tokenUsage) usage = addUsage(usage, member.tokenUsage);
	return usage;
}

export function createWorkspaceUsage(
	store: EventStore<GeordiEvent>,
	projection: ReturnType<typeof createWorkspaceProjection>
) {
	/**
	 * How full each working agent's context is, as it said since its turn began: it says so
	 * after every step, too often for the event log. Recorded when the turn ends (`keepUsage`);
	 * after a restart, the daemon says it again.
	 */
	const usages = new Map<string, ContextUsage>();
	const usageListeners = new Set<(id: string) => void>();
	const sameUsage = (a: ContextUsage | null, b: ContextUsage) =>
		a?.used === b.used &&
		a.size === b.size &&
		a.cost?.amount === b.cost?.amount &&
		a.cost?.currency === b.cost?.currency;
	function keepUsage(workspace: Workspace, usage: ContextUsage) {
		usages.delete(workspace.id);
		if (sameUsage(workspace.usage, usage)) return;
		const { id } = workspace;
		store.append({ type: 'workspace.usage', stream: `workspace:${id}`, data: { id, usage } });
	}

	/**
	 * How full a workspace agent's context is, as its daemon says (ACP `usage_update`): kept
	 * in memory while it works, recorded at once while it does not.
	 */
	function measure(id: string, usage: ContextUsage) {
		const workspace = projection.get().get(id);
		if (!workspace || workspace.archivedAt) return;
		if (workspace.status !== 'running') return keepUsage(workspace, usage);
		if (sameUsage(usages.get(id) ?? workspace.usage, usage)) return;
		usages.set(id, usage);
		for (const listener of usageListeners) listener(id);
	}

	return {
		measure,
		current: (workspace: Workspace) => usages.get(workspace.id) ?? workspace.usage,
		flush(workspace: Workspace) {
			const measured = usages.get(workspace.id);
			if (measured) keepUsage(workspace, measured);
		},
		/** Told which workspace's usage changed between events. */
		followUsage(listener: (id: string) => void) {
			usageListeners.add(listener);
			return () => usageListeners.delete(listener);
		}
	};
}
