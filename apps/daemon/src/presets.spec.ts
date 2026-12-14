import { describe, expect, it } from 'vitest';
import type { Preset } from '@geordi/protocol';
import { presetInstructions, withPresets } from './presets.ts';

const presets: Preset[] = [
	{
		name: 'reviewer',
		label: 'Reviewer',
		description: 'Reviews a branch.',
		agent: 'claude',
		instructions: 'Change nothing.'
	},
	{ name: 'docs', label: 'Docs writer', description: 'Writes docs.', agent: 'codex' }
];

describe('presetInstructions', () => {
	it('gives the agent its role', () => {
		expect(presetInstructions(presets, { preset: 'reviewer' })).toBe(
			'# Your role: Reviewer\n\nChange nothing.'
		);
		// a role without instructions, or one no longer in the file, adds nothing
		expect(presetInstructions(presets, { preset: 'docs' })).toBe('');
		expect(presetInstructions(presets, { preset: 'gone' })).toBe('');
	});

	it('tells an agent that may delegate which agents there are', () => {
		const text = presetInstructions(presets, { offer: true });
		expect(text).toContain('`preset`');
		expect(text).toContain('- `reviewer` (Reviewer): Reviews a branch.');
		expect(text).toContain('- `docs` (Docs writer): Writes docs.');
		expect(presetInstructions([], { offer: true })).toBe('');
	});

	it('adds to Geordi’s instructions', () => {
		expect(withPresets('Geordi.', 'Role.')).toBe('Geordi.\n\nRole.');
		expect(withPresets('Geordi.', '')).toBe('Geordi.');
		expect(withPresets(undefined, '')).toBeUndefined();
	});
});
