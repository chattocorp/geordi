import type { Agent, Harness, Preset } from '@geordi/protocol';

/** Keep branch order. The first role with an installed provider leads by default. */
export function availablePresets(presets: Preset[], harnesses: Pick<Harness, 'agent'>[]) {
	return presets.filter((role) => harnesses.some((h) => h.agent === role.agent));
}

/**
 * The team a new workspace starts with: every available role when one of them leads, nobody
 * when a model was picked instead. `null` if the lead is not on offer (any more).
 */
export function rosterFor(available: Preset[], lead: { name: string; agent: Agent }) {
	if (!lead.name) return [];
	return available.some((p) => p.name === lead.name && p.agent === lead.agent) ? available : null;
}
