import {
	closeSync,
	constants,
	fstatSync,
	ftruncateSync,
	lstatSync,
	openSync,
	readSync,
	realpathSync,
	writeSync
} from 'node:fs';
import { join } from 'node:path';
import { MAX_FILE, readText } from './changes.ts';
import type { WorktreeRef } from '@geordi/protocol';
import { CONTEXT_DIR, ensureContext, worktreePath, type Worktree } from './worktree.ts';

/**
 * The workspace's scratchpad (FDR-021): a Markdown file in the worktree's scratch folder,
 * which the person writes in the app and the agent on disk.
 */
export const SCRATCHPAD_FILE = `${CONTEXT_DIR}/scratchpad.md`;

/** What is in the scratchpad: `null` when there is no readable file. */
export const readScratchpad = (worktree: Pick<Worktree, 'path'>) =>
	readText(worktree, SCRATCHPAD_FILE);

// Unlike a live preview, archiving must distinguish a missing file from an unreadable one.
export function archiveScratchpad(path: string) {
	const stat = lstatSync(path, { throwIfNoEntry: false });
	if (!stat) return null;
	const problem = new Error(
		'Cannot read the scratchpad. Check .context/scratchpad.md before archiving.'
	);
	if (!stat.isDirectory()) throw problem;
	const folder = lstatSync(join(path, CONTEXT_DIR), { throwIfNoEntry: false });
	if (!folder) return { text: null };
	if (!folder.isDirectory()) throw problem;
	if (!lstatSync(join(path, SCRATCHPAD_FILE), { throwIfNoEntry: false })) return { text: null };
	const text = readScratchpad({ path });
	if (text === null) throw problem;
	return { text };
}

/** A retry can find the file it wrote before the reply was lost. */
export function restoreScratchpad(tree: Worktree, text: string) {
	if (writeScratchpad(tree, text, null))
		throw new Error('A different scratchpad exists in the worktree. Move it before restoring.');
}

/**
 * Writes the scratchpad, all of it. The folder and the file are the agent's to change, so
 * neither is trusted: the path must lead to itself, and what was opened must be a file of
 * its own that the path still names.
 */
export function writeScratchpad(worktree: Worktree, text: string, expected: string | null) {
	const problem = new Error('The scratchpad is not a file Geordi can write to.');
	ensureContext(worktree.path);
	const file = join(realpathSync(worktree.path), SCRATCHPAD_FILE);
	if (realpathSync(join(file, '..')) !== join(file, '..')) throw problem;
	// A new file must still be absent. An existing one must not be recreated
	// if an agent removed it while the editor had a draft.
	const create = expected === null ? constants.O_CREAT | constants.O_EXCL : 0;
	let fd: number;
	try {
		fd = openSync(
			file,
			constants.O_RDWR | create | constants.O_NOFOLLOW | constants.O_NONBLOCK,
			0o644
		);
	} catch (cause) {
		const code = (cause as NodeJS.ErrnoException).code;
		if (expected !== null && code === 'ENOENT') return { conflict: null };
		if (expected !== null || code !== 'EEXIST') throw cause;
		const current = readScratchpad(worktree);
		if (current === null) throw problem;
		return current === text ? null : { conflict: current };
	}
	try {
		const opened = fstatSync(fd);
		const named = lstatSync(file);
		if (
			!opened.isFile() ||
			opened.nlink !== 1 ||
			opened.ino !== named.ino ||
			opened.dev !== named.dev ||
			realpathSync(file) !== file
		)
			throw problem;
		// Compare the bytes on the same descriptor we will write, without yielding
		// between the check and the write. A repeated save may already be on disk.
		if (expected !== null) {
			if (opened.size > MAX_FILE) throw problem;
			const bytes = Buffer.alloc(opened.size + 1);
			if (readSync(fd, bytes, 0, bytes.length, 0) !== opened.size) throw problem;
			const current = bytes.subarray(0, opened.size);
			if (current.includes(0)) throw problem;
			if (current.equals(Buffer.from(text))) return null;
			if (!current.equals(Buffer.from(expected))) return { conflict: current.toString('utf8') };
		}
		const content = Buffer.from(text);
		let offset = 0;
		while (offset < content.length)
			offset += writeSync(fd, content, offset, content.length - offset, offset);
		ftruncateSync(fd, content.length);
		return null;
	} finally {
		closeSync(fd);
	}
}

/**
 * Where a session's scratchpad is: its own worktree's, or the one it shares (a team's is its
 * lead's). `extra` is the folder a session elsewhere may also write, when it is a real folder
 * inside that worktree: never one the other worktree's agent pointed somewhere else.
 */
export function scratchpadFor(
	worktreesDir: string,
	own: string,
	shared: WorktreeRef | undefined
): { file: string; extra?: string } {
	const fallback = { file: join(own, SCRATCHPAD_FILE) };
	if (!shared) return fallback;
	const path = worktreePath(worktreesDir, shared);
	if (path === own) return fallback;
	try {
		const root = realpathSync(path);
		ensureContext(root);
		const dir = join(root, CONTEXT_DIR);
		if (!lstatSync(dir).isDirectory() || realpathSync(dir) !== dir) return fallback;
		return { file: join(root, SCRATCHPAD_FILE), extra: dir };
	} catch {
		// Its worktree is gone, or not made yet.
		return fallback;
	}
}
