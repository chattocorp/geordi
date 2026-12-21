import { expect, it } from 'vitest';
import type { Preset } from '@geordi/protocol';
import { rosterFor } from './available-presets.ts';

const role = (name: string, agent: Preset['agent']): Preset => ({
	name,
	agent,
	label: name,
	description: name
});
const available = [role('lead', 'claude'), role('review', 'codex')];

it('starts the whole team when one of its roles leads', () => {
	expect(rosterFor(available, { name: 'review', agent: 'codex' })).toBe(available);
});

it('starts nobody else when a model was picked instead', () => {
	expect(rosterFor(available, { name: '', agent: 'claude' })).toEqual([]);
	expect(rosterFor([], { name: '', agent: 'claude' })).toEqual([]);
});

it('refuses a role that is gone or runs on another provider now', () => {
	expect(rosterFor(available, { name: 'docs', agent: 'claude' })).toBeNull();
	expect(rosterFor(available, { name: 'review', agent: 'claude' })).toBeNull();
	expect(rosterFor([], { name: 'lead', agent: 'claude' })).toBeNull();
});
