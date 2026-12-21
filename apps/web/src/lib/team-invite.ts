import type { Agent, AgentSettings } from '@geordi/protocol';
export type Invitation = AgentSettings & { agent: Agent; preset?: string; name: string };
export const INVITEE = 'new:agent';
export function nextName(taken: Iterable<string | undefined>) {
	const used = new Set(taken);
	const names = [
		'Ada',
		'Linus',
		'Grace',
		'Alan',
		'Margaret',
		'Edsger',
		'Barbara',
		'Dennis',
		'Frances',
		'Ken'
	];

	for (const name of names) if (!used.has(name)) return name;
	let n = 1;
	while (used.has('Agent-' + n)) n++;
	return 'Agent-' + n;
}
