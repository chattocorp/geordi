import type { ReleaseNote, ReleasePackage, ReleasePlan } from '@geordi/protocol';

/** The notes this workspace adds or edits, not what was pending without it. */
export function touchedNotes(pkg: ReleasePackage): ReleaseNote[] {
	return pkg.notes.filter((note) => note.change);
}

/** A single Changesets note can name several packages. */
export function touchedNoteCount(packages: ReleasePackage[]) {
	return new Set(packages.flatMap((pkg) => touchedNotes(pkg).map((note) => note.path))).size;
}

/** A note's kind in words, with whether it is breaking. */
export function noteKind({ type, breaking }: Pick<ReleaseNote, 'type' | 'breaking'>) {
	return breaking && type !== 'breaking' ? `${type}, breaking` : type;
}

/**
 * What this workspace does to the notes, in a line. Rewording a note changes no version, and
 * a note that was breaking already is no news: only what this work causes is named.
 */
export function noteSummary(packages: ReleasePackage[]) {
	const touched = packages.filter((pkg) => touchedNotes(pkg).length > 0);
	const notes = touched.flatMap(touchedNotes);
	// A Changesets note can be edited for one package and new to another: the note was there
	const edited = new Set(
		notes.filter((note) => note.change?.kind === 'edited').map((note) => note.path)
	).size;
	const added = touchedNoteCount(touched) - edited;
	const count = !edited
		? `${added} ${added === 1 ? 'note' : 'notes'}`
		: added
			? `${added} new, ${edited} edited`
			: `${edited} edited ${edited === 1 ? 'note' : 'notes'}`;
	const breaking = notes.some(
		({ breaking, change }) => breaking && !(change?.kind === 'edited' && change.breaking)
	);
	const releases = notes.some(
		(note) => note.change?.kind !== 'edited' || noteKind(note) !== noteKind(note.change)
	);
	const where =
		touched.length > 1 ? `${touched.length} packages` : releases && touched[0]?.nextVersion;
	return {
		breaking,
		text: [count, where, breaking && 'breaking'].filter(Boolean).join(' · ')
	};
}

/**
 * What a worktree does to the notes of the next releases (FDR-007), if there is anything to
 * show. An unsaved draft always is: its note can leave the plan, or the plan fail, while
 * someone writes.
 */
export function touchedRelease(plan: ReleasePlan | null | undefined, editor?: { draft?: unknown }) {
	// Not what was pending without it.
	const packages = plan?.packages.filter((pkg) => touchedNotes(pkg).length > 0) ?? [];
	if (!(plan?.ask || plan?.problem || packages.length || editor?.draft)) return;
	const summary = noteSummary(packages);
	const problems = packages.flatMap((pkg) =>
		pkg.problems.map((problem) => `${pkg.name ?? pkg.path}: ${problem}`)
	);
	const brief = plan?.ask
		? 'Not allowed yet'
		: plan?.problem
			? "Couldn't be read"
			: packages.length
				? summary.text
				: 'Unsaved note';
	return {
		plan,
		packages,
		problems,
		brief,
		alarming: summary.breaking || !!plan?.problem || !!problems.length
	};
}
export type TouchedRelease = NonNullable<ReturnType<typeof touchedRelease>>;
