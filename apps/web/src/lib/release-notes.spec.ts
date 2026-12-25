import type { ReleaseNote, ReleasePackage, ReleasePlan } from '@geordi/protocol';
import { expect, it } from 'vitest';
import { noteSummary, touchedNoteCount, touchedNotes, touchedRelease } from './release-notes.ts';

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

it('has something to show for touched notes, what stands in the way of them, and a draft', () => {
	const plan = (over: Partial<ReleasePlan> = {}): ReleasePlan => ({
		tool: 'sweet-release',
		name: 'Sweet Release',
		packages: [pkg('api', note('old', null))],
		problem: null,
		ask: null,
		...over
	});
	expect(touchedRelease(null)).toBeUndefined();
	expect(touchedRelease(plan(), {})).toBeUndefined();
	expect(touchedRelease(plan({ packages: [pkg('api', note('new', edited))] }))?.brief).toBe(
		'1 edited note'
	);
	expect(touchedRelease(plan({ ask: 'sweet status --json' }))?.brief).toBe('Not allowed yet');
	expect(touchedRelease(plan({ problem: 'not installed' }))).toMatchObject({
		brief: "Couldn't be read",
		alarming: true
	});
	const editor = { draft: { path: 'old' } };
	expect(touchedRelease(plan(), editor)).toMatchObject({ brief: 'Unsaved note', packages: [] });
	expect(touchedRelease(null, editor)?.brief).toBe('Unsaved note');
});

it('sums up what the workspace does to the notes', () => {
	const summary = (...notes: ReleaseNote[]) => noteSummary([pkg('api', ...notes)]);
	const added = note('new', { kind: 'added' });
	const reworded = note('reworded', edited);
	expect(summary(added, note('old', null)).text).toBe('1 note · 1.0.1');
	expect(summary(added, reworded).text).toBe('1 new, 1 edited · 1.0.1');
	// Rewording causes no version, another type or breaking flag may
	expect(summary(reworded).text).toBe('1 edited note');
	expect(summary({ ...reworded, type: 'feature' }).text).toBe('1 edited note · 1.0.1');
	expect(summary({ ...reworded, breaking: true })).toEqual({
		text: '1 edited note · 1.0.1 · breaking',
		breaking: true
	});
	const wasBreaking = note('reworded', { ...edited, breaking: true });
	expect(summary(wasBreaking).text).toBe('1 edited note · 1.0.1');
	expect(summary({ ...wasBreaking, breaking: true })).toEqual({
		text: '1 edited note',
		breaking: false
	});
});

it('counts a note edited for one package and new to another as edited', () => {
	const packages = [
		pkg('api', note('shared', edited)),
		pkg('client', note('shared', { kind: 'added' }))
	];
	expect(noteSummary(packages).text).toBe('1 edited note · 2 packages');
});
