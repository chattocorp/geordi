/**
 * When a workspace needs the person (FDR-008): its agents have stopped working, and nobody
 * else is waiting for them. Pure, so that it can be tested; the browser decides from it
 * what to tell whom (`notifications.svelte.ts`).
 */

/** How a turn ended: stopped is a failure someone asked for. */
export type TurnEnd = 'completed' | 'failed' | 'stopped';

/**
 * How work came to rest: as a turn ended, or `asking`, where an agent waits for the person's
 * answer; in a workflow (FDR-022), at a `gate` that waits for the person's approval, or
 * `finished`.
 */
export type Rest = TurnEnd | 'asking' | 'gate' | 'stuck' | 'finished';

/** Where the workspace's workflow stands, as far as this goes (`flowOf` in `#lib/workflow.ts`). */
export type Flow = {
	going: boolean;
	gate: boolean;
	stuck?: boolean;
	finishedAt: string | null;
};

/** What there is to know of one agent's conversation. */
export type Member = {
	status: 'running' | 'idle';
	/** Whether the agent has asked the person something, and waits. */
	asking?: boolean;
	lastTurn: TurnEnd | null;
	queue: unknown[];
	updatedAt: string;
};

/**
 * Whether an agent is at work, or about to be: a turn that ends with messages waiting goes
 * straight on to the next, and must not look like an end for the moment in between. Only a
 * failed turn leaves its waiting messages waiting.
 */
export const busy = (member: Member): boolean =>
	member.status === 'running' || (member.lastTurn === 'completed' && member.queue.length > 0);

/**
 * How the work of a workspace and the agents working alongside it came to rest: as the turn
 * that ended last did, or with a question for the person, which goes before everything
 * else. `null` while any of them is still busy, or before any turn ended.
 */
export function outcome(members: Member[], flow?: Flow): Rest | null {
	if (members.some((member) => member.asking)) return 'asking';
	if (members.some(busy)) return null;
	const last = members
		.filter((member) => member.lastTurn)
		.toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
	// a workflow auto mode could not get on with by itself, or a step that waits for the
	// person: that is what they are needed for
	if (flow?.stuck) return 'stuck';
	if (flow?.gate) return 'gate';
	// done since the last turn ended (by auto mode, or the person's own Finish)
	if (flow?.finishedAt && (!last || flow.finishedAt >= last.updatedAt)) return 'finished';
	// auto mode goes on by itself after a turn that completed: nobody is needed yet
	if (flow?.going && last?.lastTurn === 'completed') return null;
	return last?.lastTurn ?? null;
}

/** A workspace as the sidebar lists it, with what notifying needs to know of it. */
export type Watched = {
	id: string;
	parentId: string | null;
	/** How its work came to rest; `null` while it is busy. */
	outcome: Rest | null;
};

/**
 * The workspaces that have just come to rest and should say so, given how they were last
 * seen (`before`, by ID) and are now. Only a change counts: what was at rest when first seen
 * has been told already, or never needed to be. Not a turn someone stopped (they know), nor
 * one an agent that started it is waiting for (it gets the reply). Which of these is in view
 * is for the caller to know.
 */
export function cameToRest<T extends Watched>(before: Map<string, Rest | null>, now: T[]): T[] {
	const resting = new Map(now.map((workspace) => [workspace.id, workspace.outcome !== null]));
	return now.filter(
		(workspace) =>
			// at rest from at work; or stuck, from anything else (waiting at an approval, say)
			(before.get(workspace.id) === null ||
				(workspace.outcome === 'stuck' &&
					before.has(workspace.id) &&
					before.get(workspace.id) !== 'stuck')) &&
			workspace.outcome !== null &&
			workspace.outcome !== 'stopped' &&
			// a question is the person's to answer, whoever else waits for the agent
			(workspace.outcome === 'asking' || resting.get(workspace.parentId ?? '') !== false)
	);
}
