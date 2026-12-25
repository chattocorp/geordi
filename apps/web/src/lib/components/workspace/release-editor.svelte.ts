import type { ReleaseNote, ReleasePackage } from '@geordi/protocol';
import { problemOf } from '#lib/problem.ts';
import { touchedNotes } from '#lib/release-notes.ts';

export type NoteDraft = {
	pkg: string;
	path: string;
	original: string;
	body: string;
	problem?: string;
};

// Keep the draft with the checkout when its Work section closes or moves to a PR.
export class ReleaseEditor {
	draft = $state<NoteDraft>();
	saving = $state(false);

	/** Whether the draft shows in its note's row: the note can go while someone writes. */
	inRow(packages: ReleasePackage[]) {
		const draft = this.draft;
		return packages.some(
			(pkg) => pkg.path === draft?.pkg && touchedNotes(pkg).some((note) => note.path === draft.path)
		);
	}

	write(body: string) {
		if (this.draft) this.draft.body = body;
	}

	edit(pkg: string, note: ReleaseNote) {
		this.draft = { pkg, path: note.path, original: note.body, body: note.body };
	}

	async save(write: (path: string, original: string, body: string) => Promise<unknown>) {
		const draft = this.draft;
		if (!draft || this.saving) return;
		this.saving = true;
		draft.problem = undefined;
		try {
			await write(draft.path, draft.original, draft.body);
			this.draft = undefined;
		} catch (error) {
			draft.problem = problemOf(error, 'Could not save the note.');
		} finally {
			this.saving = false;
		}
	}
}
