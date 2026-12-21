import type { Harness, Preset } from '@geordi/protocol';

/** Keep branch order. The first role with an installed provider leads by default. */
export function availablePresets(presets: Preset[], harnesses: Pick<Harness, 'agent'>[]) {
	return presets.filter((role) => harnesses.some((h) => h.agent === role.agent));
}
