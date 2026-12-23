import { stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { realpathSync, statSync } from 'node:fs';
import { basename, dirname, isAbsolute, join } from 'node:path';
import type { Worktree } from './worktree.ts';

/** How many paths one `paths` request may ask about. */
export const MAX_PATHS = 100;

/**
 * What a worktree-relative path names (`.` for the worktree itself): a file or a directory,
 * with where it is, or `null` if neither, or not really inside the worktree: no `..`, no
 * `.git`, no symlink.
 */
export function entryIn(
	worktree: Worktree,
	path: string
): { kind: 'file' | 'folder'; at: string } | null {
	const parts = path.split('/');
	if (isAbsolute(path) || parts.some((part) => part === '..' || part.toLowerCase() === '.git'))
		return null;
	try {
		const root = realpathSync(worktree.path);
		const at = join(root, path);
		if (realpathSync(at) !== at) return null;
		const stats = statSync(at);
		return stats.isDirectory()
			? { kind: 'folder', at }
			: stats.isFile()
				? { kind: 'file', at }
				: null;
	} catch {
		return null;
	}
}

/** The directory a worktree-relative path names, as `entryIn` finds it, or `null`. */
export function folderIn(worktree: Worktree, path: string): string | null {
	const entry = entryIn(worktree, path);
	return entry?.kind === 'folder' ? entry.at : null;
}

/** Which of these worktree-relative paths are files in the worktree, and which directories. */
export function sortPaths(worktree: Worktree, paths: string[]) {
	const found = { files: [] as string[], folders: [] as string[] };
	for (const path of paths.slice(0, MAX_PATHS)) {
		const kind = entryIn(worktree, path)?.kind;
		if (kind) found[kind === 'file' ? 'files' : 'folders'].push(path);
	}
	return found;
}

/**
 * Opens a directory in the file manager of the daemon's machine. On macOS a directory with
 * an extension may be a bundle (an app, say), which opening would launch: it is shown in
 * its folder instead.
 */
export function openFolder(folder: string) {
	const bundle = /.\.[^.]+$/.test(basename(folder));
	if (bundle) return revealFile(folder);
	launch(
		process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'explorer' : 'xdg-open',
		[folder]
	);
}

/** Shows a file in its folder, in the file manager of the daemon's machine, selected where it can be. */
export function revealFile(file: string) {
	if (process.platform === 'darwin') launch('open', ['-R', file]);
	else if (process.platform === 'win32') launch('explorer', [`/select,${file}`]);
	else launch('xdg-open', [dirname(file)]);
}

/** Opens a web address in the browser of the daemon's machine. Rejects if it says it can't. */
export function openInBrowser(url: string): Promise<void> {
	const [command, ...args] =
		process.platform === 'darwin'
			? ['open']
			: process.platform === 'win32'
				? ['rundll32', 'url.dll,FileProtocolHandler']
				: ['xdg-open'];
	return new Promise((resolve, reject) => {
		const child = spawn(command, [...args, url], { detached: true, stdio: 'ignore' });
		child.on('error', reject);
		child.on('exit', (code) => (code ? reject(new Error(`${command} failed`)) : resolve()));
		child.unref();
	});
}

function launch(command: string, args: string[]) {
	spawn(command, args, { detached: true, stdio: 'ignore' })
		.on('error', (error) => console.warn(`could not open ${args.at(-1)}: ${error.message}`))
		.unref();
}

/** Only for a person's paste. Never resolve paths from agent output outside the worktree. */
export function composerPaths(root: string, paths: string[]) {
	return Promise.all(
		paths.slice(0, MAX_PATHS).map(async (path) => {
			const at = path.startsWith('~/') ? resolve(homedir(), path.slice(2)) : resolve(root, path);
			const info = await stat(at).catch(() => null);
			return info?.isFile() ? ('file' as const) : info?.isDirectory() ? ('folder' as const) : null;
		})
	);
}
