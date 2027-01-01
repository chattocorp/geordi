import { readdir, realpath } from 'node:fs/promises';
import { join } from 'node:path';
import type { Artifacts } from '@geordi/protocol';
import { leavesWorktree } from './folders.ts';
import { SCRATCHPAD_FILE } from './scratchpad.ts';
import { CONTEXT_DIR, type Worktree } from './worktree.ts';

/**
 * How much of one folder is listed: more than anyone scrolls through, in some 100 kB. It is
 * taken from the top of the sorted names, so that what is shown stays as it is.
 */
export const ARTIFACT_LIMIT = 5000;

/** Geordi's own two files, at the top. */
const OWN = new Set([`${CONTEXT_DIR}/.gitignore`, SCRATCHPAD_FILE]);
const { compare } = new Intl.Collator();

/**
 * What lies directly in a folder of the worktree's scratch folder (`''` for that folder
 * itself). Nothing, if there is no such folder.
 *
 * `folder` comes from a browser, and what it names is the agent's to write: it must not lead
 * out, and no link is followed. So the folder must lead to itself before and after it is
 * read. Links in it are left out, and `.git`, which nothing would open.
 */
export async function listArtifacts(
	worktree: Pick<Worktree, 'path'>,
	folder: string,
	limit = ARTIFACT_LIMIT
): Promise<Artifacts> {
	const nothing = { folders: [], files: [], cut: false };
	// one name for each folder: `.` would be the top by another
	if (leavesWorktree(folder) || (folder && /(^|\/)\.?(\/|$)/.test(folder))) return nothing;
	const path = folder ? `${CONTEXT_DIR}/${folder}` : CONTEXT_DIR;
	try {
		const at = join(await realpath(worktree.path), path);
		if ((await realpath(at)) !== at) return nothing;
		const entries = await readdir(at, { withFileTypes: true });
		if ((await realpath(at)) !== at) return nothing;
		const folders: string[] = [];
		const files: string[] = [];
		for (const entry of entries) {
			if (entry.name.toLowerCase() === '.git') continue;
			if (entry.isDirectory()) folders.push(entry.name);
			else if (entry.isFile() && !OWN.has(`${path}/${entry.name}`)) files.push(entry.name);
		}
		folders.sort(compare);
		files.sort(compare);
		return {
			folders: folders.slice(0, limit),
			files: files.slice(0, Math.max(0, limit - folders.length)),
			cut: folders.length + files.length > limit
		};
	} catch (cause) {
		// too many files open just now: no answer, rather than that nothing is there
		if (['EMFILE', 'ENFILE'].includes((cause as NodeJS.ErrnoException).code ?? '')) throw cause;
		return nothing; // not there, or not ours to read
	}
}
