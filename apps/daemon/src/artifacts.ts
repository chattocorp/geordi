import { lstat, opendir, realpath } from 'node:fs/promises';
import { join } from 'node:path';
import type { Artifact, Artifacts } from '@geordi/protocol';
import { SCRATCHPAD_FILE } from './scratchpad.ts';
import { CONTEXT_DIR, type Worktree } from './worktree.ts';

/**
 * How much of `.context` is listed. Agents keep caches, builds and clones there: tens of
 * thousands of files in some, a few hundred in most. The listing is made again whenever the
 * worktree changes, and sent to every window that shows it.
 */
export const ARTIFACT_LIMITS = {
	/** Files listed: more than anyone looks through, in some 100 kB. */
	files: 1000,
	/** Entries looked at, files and folders: what bounds the work on disk. */
	entries: 5000,
	/** Folders below each other, `.context` itself being the first. */
	depth: 8
};

/** Left out: neither holds anything an agent made for someone to look at. */
const SKIPPED_FOLDERS = new Set(['.git', 'node_modules']);
/** A linked worktree or submodule has a file by this name, which nothing would open either. */
const isGit = (name: string) => name.toLowerCase() === '.git';
const SKIPPED_FILES = new Set([`${CONTEXT_DIR}/.gitignore`, SCRATCHPAD_FILE]);

const newestFirst = (a: Artifact, b: Artifact) =>
	b.modified - a.modified || (a.path < b.path ? -1 : 1);

/**
 * The files in the worktree's scratch folder. Where there are too many, those nearest to its
 * top are kept, and of the level that no longer fits the newest: what an agent made to be
 * seen lies there, caches and clones lie deeper.
 *
 * The folder is the agent's to write, so no link is followed: each folder must lead to
 * itself before and after it is read, or nothing in it counts.
 */
export async function listArtifacts(
	worktree: Pick<Worktree, 'path'>,
	limits = ARTIFACT_LIMITS
): Promise<Artifacts> {
	const root = await realpath(worktree.path);
	const files: Artifact[] = [];
	let left = limits.entries;
	let cut = false;

	async function read(folder: string) {
		const at = join(root, folder);
		const found = { files: [] as string[], folders: [] as string[] };
		const nothing = { files: [], folders: [] };
		try {
			if ((await realpath(at)) !== at) return nothing;
			for await (const entry of await opendir(at)) {
				if (left === 0) {
					cut = true;
					break;
				}
				left--;
				const path = `${folder}/${entry.name}`;
				if (entry.isDirectory()) {
					if (!SKIPPED_FOLDERS.has(entry.name.toLowerCase())) found.folders.push(path);
				} else if (entry.isFile() && !isGit(entry.name) && !SKIPPED_FILES.has(path))
					found.files.push(path);
			}
			const artifacts = await Promise.all(
				found.files.map(async (path): Promise<Artifact | null> => {
					// gone since, or another thing by now
					const stats = await lstat(join(root, path)).catch(() => null);
					return stats?.isFile()
						? { path, size: stats.size, modified: Math.round(stats.mtimeMs) }
						: null;
				})
			);
			if ((await realpath(at)) !== at) return nothing;
			return { files: artifacts.filter((file) => file !== null), folders: found.folders };
		} catch {
			return nothing; // not there, or not ours to read
		}
	}

	let level = [CONTEXT_DIR];
	for (let depth = 1; level.length && !cut; depth++) {
		if (depth > limits.depth) {
			cut = true;
			break;
		}
		const below: string[] = [];
		const found: Artifact[] = [];
		for (const folder of level) {
			const inside = await read(folder);
			found.push(...inside.files);
			below.push(...inside.folders);
			if (cut) break;
		}
		const room = limits.files - files.length;
		if (found.length > room) cut = true;
		files.push(...found.sort(newestFirst).slice(0, room));
		level = below;
	}
	return { files: files.sort(newestFirst), cut };
}
