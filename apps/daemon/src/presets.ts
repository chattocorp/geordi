import type { Preset } from '@geordi/protocol';

/**
 * What an agent is told of the repository's agents (FDR-026), after Geordi's instructions:
 * the role it was started as, and the agents it may delegate to. Read when its session
 * begins; a running session keeps what it began with.
 */
export function presetInstructions(
	presets: Preset[],
	{ preset, offer }: { preset?: string; offer?: boolean }
): string {
	const parts: string[] = [];
	const own = preset ? presets.find((one) => one.name === preset) : undefined;
	if (own?.instructions) parts.push(`# Your role: ${own.label}\n\n${own.instructions}`);
	if (offer && presets.length > 0)
		parts.push(
			[
				'# The repository’s agents',
				'',
				'This repository sets up agents for its recurring roles. When you delegate work that one of them fits, start it with `start_agent` and its name as `preset`, rather than choosing a model and describing the role yourself. `list_presets` lists them as they are now, and those of other repositories.',
				'',
				...presets.map((one) => `- \`${one.name}\` (${one.label}): ${one.description}`)
			].join('\n')
		);
	return parts.join('\n\n');
}

/** Geordi's instructions with what the repository's agents add to them. */
export const withPresets = (instructions: string | undefined, added: string) =>
	[instructions, added].filter(Boolean).join('\n\n') || undefined;
