import { error } from '@sveltejs/kit';
import type { AgentEvent } from '@geordi/protocol';
import { starterOf } from './workspace-family.ts';
import {
	waitsSince,
	type Workspace,
	type createWorkspaceProjection
} from './workspace-projection.ts';
import { goesOn, isRunning } from './workspace-lifecycle.ts';
import type { Limits } from './workspaces.ts';

export function createWorkspaceScheduler(
	projection: ReturnType<typeof createWorkspaceProjection>,
	{
		limits,
		childrenOf,
		held,
		archiving,
		checking,
		questionSeq,
		startWaiting,
		askParent,
		catchUp
	}: {
		limits: Limits;
		childrenOf: (id: string) => Workspace[];
		held: ReadonlyMap<string, string>;
		archiving: ReadonlySet<string>;
		checking: ReadonlyMap<string, symbol>;
		questionSeq: (workspace: Workspace) => number | undefined;
		startWaiting: (workspace: Workspace) => void;
		askParent: (workspace: Workspace) => void;
		catchUp: (running: string[]) => void;
	}
) {
	/** Until a daemon that connected is caught up with, which turns still run is not known. */
	let reconciling = false;

	/**
	 * Starts agents whose messages wait for a slot, the longest waiting first, while there is
	 * one. Called whenever one may have become free, so that while a message waits, there is none.
	 */
	function fillSlots(starterId: string) {
		if (reconciling) return;
		const starter = projection.get().get(starterId);
		if (starter?.archivedAt || held.has(starterId)) return;
		for (;;) {
			const [next] = childrenOf(starterId)
				.filter(
					(child) =>
						!checking.has(child.id) &&
						waitsAt(child) &&
						hasSlot(child, starterId) &&
						!archiving.has(child.id) &&
						![child.id, child.worktreeId, `repo:${child.repoId}`].some((id) => held.has(id))
				)
				.sort((a, b) => waitsAt(a)! - waitsAt(b)!);
			if (!next) return;
			// Whichever of the two has waited longest is what it is started for. But a turn that
			// was cut off is taken up again before anything else is said.
			if (next.queuedActions?.[0]?.id === 'retry' || waitsAt(next) === waitsSince(next))
				startWaiting(next);
			else askParent(next);
		}
	}

	/** Since when an idle agent waits to start: for its messages, or for what an agent of its asks. */
	function waitsAt(workspace: Workspace) {
		const since = [waitsSince(workspace), workspace.team && questionSeq(workspace)].filter(
			(seq) => seq !== undefined
		);
		return since.length ? Math.min(...since) : undefined;
	}

	/**
	 * Whether there is a slot for an agent among those its starter has. An interrupted one
	 * keeps its own until it is resumed or its starter has new input: nothing starts because
	 * of an interruption (ADR-010).
	 */
	function hasSlot(workspace: Workspace, starterId: string) {
		const lastInput = projection.get().get(starterId)?.turnSeq ?? 0;
		const taken = childrenOf(starterId).filter(
			(child) =>
				child !== workspace &&
				(isRunning(child) ||
					checking.has(child.id) ||
					goesOn(child) ||
					(child.interrupted && (child.failedSeq ?? 0) > lastInput))
		);
		return taken.length < limits.children;
	}

	function slotFreed(workspace: Workspace, event: AgentEvent) {
		const starter = starterOf(workspace);
		if (!starter) return;
		if (event.kind === 'turn.completed' || (event.kind === 'turn.failed' && !event.interrupted))
			fillSlots(starter);
	}

	/** Whether a message to an agent has to wait for a slot. Those that waited longer go first. */
	function mustWait(workspace: Workspace, starterId: string | null) {
		if (isRunning(workspace) || !starterId) return false;
		fillSlots(starterId);
		return !isRunning(workspace) && !hasSlot(workspace, starterId);
	}

	/** Refuses to set another of a workspace's agents to work while too many already are. */
	function ensureCapacity(parentId: string) {
		const children = childrenOf(parentId);
		if (children.filter((w) => isRunning(w) || goesOn(w)).length >= limits.children)
			error(429, `${limits.children} agents are already running; wait for one to finish`);
		// Whoever waits has every slot that is not in use: a new agent must not overtake them.
		if (children.some(waitsAt))
			error(429, 'Other agents are already waiting for a free slot; wait for one to finish');
	}

	/**
	 * Called when a daemon (re)connects, with the workspaces whose agents are at work as
	 * far as it has told us. Turns we think are running but the daemon doesn't know about
	 * were lost. Turns it runs that we have given up (stopped while it was away, say) are
	 * stopped now: no agent works on unseen. (One that began to work by itself while we
	 * were apart is not among them; it says so next.)
	 */
	function reconcile(running: string[]) {
		reconciling = true;
		try {
			catchUp(running);
		} finally {
			reconciling = false;
		}
		// We may have gone away while a slot was free but its agent was held. Those of the
		// turns that were lost are not free.
		const starters = [...projection.get().values()].flatMap((workspace) =>
			!workspace.archivedAt && waitsAt(workspace) ? (starterOf(workspace) ?? []) : []
		);
		for (const starter of new Set(starters)) fillSlots(starter);
	}

	return { fillSlots, slotFreed, mustWait, ensureCapacity, reconcile };
}
