import { opensInDefaultApp } from '@geordi/protocol';
import { mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { realpathSync, statSync } from 'node:fs';
import nodePath, { basename, dirname, join } from 'node:path';
import type { Worktree } from './worktree.ts';

/** How many paths one `paths` request may ask about. */
export const MAX_PATHS = 100;

/**
 * Whether a worktree-relative path could lead out of the worktree or into `.git`, by what
 * separates its parts on this system: on Windows a backslash does too.
 */
export function leavesWorktree(path: string, { isAbsolute, sep } = nodePath): boolean {
	const parts = path.split(sep === '\\' ? /[/\\]/ : '/');
	return isAbsolute(path) || parts.some((part) => part === '..' || part.toLowerCase() === '.git');
}

/**
 * What a worktree-relative path names (`.` for the worktree itself): a file or a directory,
 * with where it is, or `null` if neither, or not really inside the worktree: no `..`, no
 * `.git`, no symlink.
 */
export function entryIn(
	worktree: Worktree,
	path: string
): { kind: 'file' | 'folder'; at: string } | null {
	if (leavesWorktree(path)) return null;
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

/**
 * Opens a web address in the browser of the daemon's machine, and the address of a file in
 * whatever app the system has for it. No shell sees it. Rejects if the system says it can't.
 */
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

/**
 * Opens an HTML file in the browser of the daemon's machine. Only HTML: opening anything
 * else could run it. The system passes a file on without its fragment, so one is reached
 * through a page of our own that leads there.
 */
export async function openPage(file: string, fragment?: string, open = openInBrowser) {
	if (!/\.html?$/i.test(file)) throw new Error('Only HTML files open in the browser');
	const url = pathToFileURL(file);
	if (!fragment) return open(url.href);
	url.hash = fragment;
	const folder = await mkdtemp(join(tmpdir(), 'geordi-page-'));
	const remove = () => rm(folder, { recursive: true, force: true }).catch(() => {});
	try {
		const page = join(folder, 'open.html');
		const target = url.href.replaceAll('&', '&amp;').replaceAll('"', '&quot;');
		await writeFile(
			page,
			`<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=${target}">`
		);
		await open(pathToFileURL(page).href);
	} catch (error) {
		await remove();
		throw error;
	}
	// the browser reads it in its own time
	setTimeout(remove, 60_000).unref();
}

/**
 * Opens a document or media file in the default app of the daemon's machine. Its name does
 * not settle that nothing runs: one that could still run is shown in its folder instead.
 */
export async function openFile(file: string, open = openInBrowser, reveal = revealFile) {
	if (!opensInDefaultApp(file)) throw new Error('Files of this type do not open in an app');
	if (await mayRun(file)) return reveal(file);
	return open(pathToFileURL(file).href);
}

/**
 * Whether opening a file could run it whatever its name says: it is executable, which some
 * systems go by, or its attributes (macOS) name the app it opens in, such as a terminal, or
 * may make it an alias of another file (`FinderInfo`, which also holds harmless things).
 */
async function mayRun(file: string) {
	if ((await stat(file)).mode & 0o111) return true;
	if (process.platform !== 'darwin') return false;
	const { stdout } = await promisify(execFile)('/usr/bin/xattr', [file]);
	return stdout
		.split('\n')
		.some((name) => ['com.apple.LaunchServices.OpenWith', 'com.apple.FinderInfo'].includes(name));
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
