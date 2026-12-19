import { describe, expect, it } from 'vitest';
import type { Preset } from '@geordi/protocol';
import { repositoryInstructions, withRepository } from './presets.ts';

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

describe('repositoryInstructions', () => {
	it('gives the agent its role', () => {
		expect(repositoryInstructions(presets, { preset: 'reviewer' })).toBe(
			'# Your role: Reviewer\n\nChange nothing.'
		);
		// a role without instructions, or one no longer in the file, adds nothing
		expect(repositoryInstructions(presets, { preset: 'docs' })).toBe('');
		expect(repositoryInstructions(presets, { preset: 'gone' })).toBe('');
	});

	it('tells an agent that may delegate which agents there are', () => {
		const text = repositoryInstructions(presets, { offer: true });
		expect(text).toContain('`preset`');
		expect(text).toContain('- `reviewer` (Reviewer): Reviews a branch.');
		expect(text).toContain('- `docs` (Docs writer): Writes docs.');
		expect(repositoryInstructions([], { offer: true })).toBe('');
	});

	it('tells Team Chat’s lead how the team works, after the agents', () => {
		expect(repositoryInstructions([], { workflow: 'Plan, build, review.' })).toBe(
			'# This repository’s workflow\n\nPlan, build, review.'
		);
		expect(repositoryInstructions(presets, { preset: 'reviewer', workflow: 'Plan.' })).toBe(
			'# Your role: Reviewer\n\nChange nothing.\n\n# This repository’s workflow\n\nPlan.'
		);
		expect(repositoryInstructions(presets, { workflow: null })).toBe('');
	});

	it('adds to Geordi’s instructions', () => {
		expect(withRepository('Geordi.', 'Role.')).toBe('Geordi.\n\nRole.');
		expect(withRepository('Geordi.', '')).toBe('Geordi.');
		expect(withRepository(undefined, '')).toBeUndefined();
	});
});
