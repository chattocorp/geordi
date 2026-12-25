import type { ReleasePackage, ReleasePlan } from '@geordi/protocol';

/** The notes that this work adds to a package's next release. */
export const addedNotes = (pkg: ReleasePackage) => pkg.notes.filter((note) => note.added);

/** What a worktree adds to the next releases (FDR-007), if there is anything to say about it. */
export function addedRelease(plan: ReleasePlan | null | undefined) {
	// Not what was pending without it.
	const packages = plan?.packages.filter((pkg) => addedNotes(pkg).length) ?? [];
	if (!plan || !(plan.ask || plan.problem || packages.length)) return;
	const notes = packages.flatMap(addedNotes);
	// A single Changesets note can name several packages.
	const count = new Set(notes.map((note) => note.path)).size;
	const breaking = notes.some((note) => note.breaking);
	const problems = packages.flatMap((pkg) =>
		pkg.problems.map((problem) => `${pkg.name ?? pkg.path}: ${problem}`)
	);
	const brief = plan.ask
		? 'Not allowed yet'
		: plan.problem
			? "Couldn't be read"
			: [
					`${count} ${count === 1 ? 'note' : 'notes'}`,
					packages.length > 1 ? `${packages.length} packages` : packages[0].nextVersion,
					breaking && 'breaking'
				]
					.filter(Boolean)
					.join(' · ');
	return {
		plan,
		packages,
		problems,
		brief,
		alarming: breaking || !!plan.problem || !!problems.length
	};
}
export type AddedRelease = NonNullable<ReturnType<typeof addedRelease>>;
