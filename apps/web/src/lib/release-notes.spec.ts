import type { ReleaseNote, ReleasePackage } from '@geordi/protocol';
import { expect, it } from 'vitest';
import { touchedNoteCount, touchedNotes } from './release-notes.ts';

const note = (path: string, change: ReleaseNote['change']): ReleaseNote => ({
	path,
	type: 'fix',
	breaking: false,
	body: 'Now',
	change
});
const pkg = (path: string, ...notes: ReleaseNote[]): ReleasePackage => ({
	path,
	name: path,
	version: '1.0.0',
	bump: 'patch',
	nextVersion: '1.0.1',
	problems: [],
	notes
});
const edited = { kind: 'edited', type: 'fix', breaking: false, body: 'Before' } as const;

it('takes the notes this workspace adds or edits', () => {
	const notes = [note('old', null), note('new', { kind: 'added' }), note('reworded', edited)];
	expect(touchedNotes(pkg('api', ...notes)).map((note) => note.path)).toEqual(['new', 'reworded']);
	expect(touchedNoteCount([pkg('api', ...notes)])).toBe(2);
	expect(touchedNoteCount([pkg('api', note('old', null))])).toBe(0);
});

it('counts a note that names several packages once', () => {
	const packages = [pkg('api', note('shared', edited)), pkg('client', note('shared', edited))];
	expect(touchedNoteCount(packages)).toBe(1);
});
