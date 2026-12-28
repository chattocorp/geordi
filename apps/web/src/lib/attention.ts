/**
 * When a workspace needs the person (FDR-008): its agents have stopped working, and nobody
 * else is waiting for them. Pure, so that it can be tested; the browser decides from it
 * what to tell whom (`notifications.svelte.ts`).
 */

/** How a turn ended: stopped is a failure someone asked for. */
export type TurnEnd = 'completed' | 'failed' | 'stopped';

/**
 * How work came to rest: as a turn ended, `interrupted` if it was cut off from outside and
 * waits to be resumed, or `asking`, where an agent waits for the person's answer.
 */
export type Rest = TurnEnd | 'interrupted' | 'asking';

/** What there is to know of one agent's conversation. */
export type Member = {
	status: 'running' | 'idle';
	/** Whether the agent has asked the person something, and waits. */
	asking?: boolean;
	lastTurn: TurnEnd | null;
	/** Whether that turn failed because it was cut off from outside. */
	interrupted?: boolean;
	queue: unknown[];
	/** Whose `waiting` messages start the agent once fewer others are running. */
	queuedTeam?: { waiting?: unknown }[];
	updatedAt: string;
};

/**
 * Whether an agent is at work, or about to be: a turn that ends with messages waiting goes
 * straight on to the next, and must not look like an end for the moment in between. Only a
 * failed turn leaves its waiting messages waiting.
 */
export const busy = (member: Member): boolean =>
	member.status === 'running' ||
	(member.lastTurn === 'completed' && member.queue.length > 0) ||
	waits(member);

const waits = (member: Member) => !!member.queuedTeam?.some((queued) => queued.waiting);

/**
 * How the work of a workspace and the agents working alongside it came to rest: as the turn
 * that ended last did, or with a question for the person, which goes before everything
 * else. `null` while any of them is still busy, or before any turn ended.
 */
export function outcome<T extends Member>(members: T[]): { rest: Rest | null; failed?: T } {
	if (members.some((member) => member.asking)) return { rest: 'asking' };
	// An interrupted agent keeps its slot, so what waits for one waits for the person, too.
	const cutOff = members.some((member) => member.interrupted);
	if (members.some((m) => (cutOff && waits(m) ? m.status === 'running' : busy(m))))
		return { rest: null };
	let last: T | undefined;
	for (const member of members) {
		if (member.lastTurn && (!last || member.updatedAt > last.updatedAt)) last = member;
	}
	const rest = last?.interrupted ? 'interrupted' : (last?.lastTurn ?? null);
	return rest === 'failed' || rest === 'interrupted' ? { rest, failed: last } : { rest };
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
			before.get(workspace.id) === null &&
			workspace.outcome !== null &&
			workspace.outcome !== 'stopped' &&
			// a question is the person's to answer, whoever else waits for the agent
			(workspace.outcome === 'asking' || resting.get(workspace.parentId ?? '') !== false)
	);
}
