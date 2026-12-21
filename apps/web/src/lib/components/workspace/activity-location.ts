import type { ThreadTarget } from './TeamThread.svelte';

/** What is open over Team Chat: an assignment's thread, or an agent's whole conversation. */
export type ActivityView = { input: number } | { session: string; target?: ThreadTarget };
export type Activity = ActivityView & { expanded: boolean };

const PARAMS = ['thread', 'agent', 'input', 'child', 'expanded'];

function numberOf(value: string | null) {
	return value && /^\d+$/.test(value) ? Number(value) : undefined;
}

export function readActivity(search: string): Activity | undefined {
	const params = new URLSearchParams(search);
	const expanded = params.get('expanded');
	const thread = numberOf(params.get('thread'));
	if (thread !== undefined) return { input: thread, expanded: expanded === 'true' };
	const session = params.get('agent');
	if (!session) return;
	const input = numberOf(params.get('input'));
	const child = params.get('child') ?? undefined;
	const target = input !== undefined ? { input, child } : child ? { child } : undefined;
	// A plain link to an agent opens its conversation in full.
	return { session, target, expanded: expanded !== 'false' };
}

/** The same address with this activity open, or with none. Leaves the rest of it alone. */
export function withActivity(search: string, activity?: Activity): `?${string}` | '' {
	const params = new URLSearchParams(search);
	for (const name of PARAMS) params.delete(name);
	if (activity && 'input' in activity) {
		params.set('thread', String(activity.input));
		if (activity.expanded) params.set('expanded', 'true');
	} else if (activity) {
		params.set('agent', activity.session);
		if (activity.target?.input !== undefined) params.set('input', String(activity.target.input));
		if (activity.target?.child) params.set('child', activity.target.child);
		if (!activity.expanded) params.set('expanded', 'false');
	}
	return params.size ? `?${params}` : '';
}
