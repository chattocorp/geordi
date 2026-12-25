import type { ReleaseNote, ReleasePackage } from '@geordi/protocol';

/** The notes this workspace adds or edits, not what was pending without it. */
export function touchedNotes(pkg: ReleasePackage): ReleaseNote[] {
	return pkg.notes.filter((note) => note.change);
}

/** A single Changesets note can name several packages. */
export function touchedNoteCount(packages: ReleasePackage[]) {
	return new Set(packages.flatMap((pkg) => touchedNotes(pkg).map((note) => note.path))).size;
}
