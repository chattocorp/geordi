import {
	closeSync,
	constants,
	fstatSync,
	ftruncateSync,
	lstatSync,
	openSync,
	realpathSync,
	writeSync
} from 'node:fs';
import { join } from 'node:path';
import { readText } from './changes.ts';
import { CONTEXT_DIR, ensureContext, type Worktree } from './worktree.ts';

/**
 * The workspace's scratchpad (FDR-021): a Markdown file in the worktree's scratch folder,
 * which the person writes in the app and the agent on disk.
 */
export const SCRATCHPAD_FILE = `${CONTEXT_DIR}/scratchpad.md`;

/** What is in the scratchpad: nothing, where there is no such file, or none that can be read. */
export const readScratchpad = (worktree: Worktree) => readText(worktree, SCRATCHPAD_FILE) ?? '';

/**
 * Writes the scratchpad, all of it. The folder and the file are the agent's to change, so
 * neither is trusted: the path must lead to itself, and what was opened must be a file of
 * its own that the path still names.
 */
export function writeScratchpad(worktree: Worktree, text: string) {
	const problem = new Error('The scratchpad is not a file Geordi can write to.');
	ensureContext(worktree.path);
	const file = join(realpathSync(worktree.path), SCRATCHPAD_FILE);
	if (realpathSync(join(file, '..')) !== join(file, '..')) throw problem;
	const fd = openSync(
		file,
		constants.O_WRONLY | constants.O_CREAT | constants.O_NOFOLLOW | constants.O_NONBLOCK,
		0o644
	);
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
		const content = Buffer.from(text);
		let offset = 0;
		while (offset < content.length)
			offset += writeSync(fd, content, offset, content.length - offset, offset);
		ftruncateSync(fd, content.length);
	} finally {
		closeSync(fd);
	}
}
