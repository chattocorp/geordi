import {
	ARCHIVE_CHANGED,
	type DaemonRequest,
	type KnownPull,
	type WorktreeRef
} from '@geordi/protocol';
import { randomUUID } from 'node:crypto';
import { archiveScratchpad } from './scratchpad.ts';
import { git } from './git.ts';
import { existsSync, lstatSync, mkdirSync, realpathSync, renameSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { discardVersion, uncommittedFiles } from './changes.ts';
import {
	cleanMergedBranch,
	branchBeforeCleanup,
	describe,
	headOf,
	linkedCheckouts,
	linkedWorktree,
	verifyLinks,
	worktreePath,
	type Worktree
} from './worktree.ts';

// In the desktop app, Electron's `fs` takes an `.asar` file for a directory, and fails to delete
// what holds one: any worktree with Electron installed. To the daemon they are files.
if (process.versions.electron) Object.assign(process, { noAsar: true });

/** Inspect directory entries without following a worktree's agent-writable Git links. */
function entryExists(path: string) {
	try {
		lstatSync(path);
		return true;
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
		throw error;
	}
}

/** Registered checkouts have a .git directory or a linked-worktree .git file. */
export const hasCheckout = (repoPath: string) => entryExists(join(repoPath, '.git'));

/** A worktree parent must still be a directory inside the daemon's worktrees. */
function checkParent(path: string) {
	const parent = lstatSync(dirname(path), { throwIfNoEntry: false });
	if (parent && !parent.isDirectory())
		throw new Error(`Invalid worktree directory: ${dirname(path)}`);
}

/**
 * Gets a directory out of the way at once, and deletes it in its own time. A worktree with
 * its dependencies installed is tens of thousands of files: deleting them takes seconds,
 * which whoever archives a workspace shouldn't wait for, and during which a daemon that
 * did it in one go would do nothing else (follow no agent, relay no terminal).
 */
function discard(baseDir: string, path: string) {
	checkParent(path);
	const trash = join(baseDir, '.trash');
	mkdirSync(trash, { recursive: true });
	const doomed = join(trash, `${basename(path)}-${randomUUID()}`);
	renameSync(path, doomed); // the same disk: a matter of a moment
	void destroy(doomed);
}

/** Deletes a directory for good. What can't be deleted is tried again at the next start. */
const destroy = (path: string) =>
	rm(path, { recursive: true, force: true }).catch((error) =>
		console.warn(`could not delete ${path}: ${error}`)
	);

/** Deletes what an earlier daemon had put out of the way and didn't get to delete. */
export const emptyTrash = (baseDir: string) => destroy(join(baseDir, '.trash'));

/**
 * Whether a nested checkout can go with its parent: it has no uncommitted or untracked
 * files, and its commit is on a branch or tag, which outlive the checkout.
 */
async function disposable(repoPath: string, commonDir: string, path: string) {
	const nested = linkedWorktree(commonDir, path);
	if (!nested) return false;
	try {
		if ((await uncommittedFiles(nested)).length > 0) return false;
		const head = headOf(nested);
		if (head.startsWith('refs/heads/')) return true;
		const refs = ['refs/heads', 'refs/remotes', 'refs/tags'];
		const holder = await git(repoPath, ['for-each-ref', '--count=1', '--contains', head, ...refs]);
		return holder.trim() !== '';
	} catch {
		return false; // what we can't read, we can't vouch for
	}
}

type Removal = WorktreeRef &
	Pick<
		Extract<DaemonRequest, { kind: 'removeWorktree' }>,
		'reviewed' | 'removingRepository' | 'savedScratchpad'
	>;

export function snapshotScratchpad(baseDir: string, ref: WorktreeRef) {
	const path = worktreePath(baseDir, ref);
	checkParent(path);
	return archiveScratchpad(path);
}

function checkScratchpad(baseDir: string, ref: Removal) {
	if (ref.savedScratchpad === undefined) return;
	const snapshot = snapshotScratchpad(baseDir, ref);
	if (snapshot && snapshot.text !== ref.savedScratchpad)
		throw new Error('The scratchpad changed. Archive again to keep the latest notes.');
}

export async function archiveState(baseDir: string, ref: WorktreeRef) {
	const tree = await describe(baseDir, ref);
	if (!existsSync(tree.path)) return null;
	verifyLinks(tree);
	return discardVersion(tree);
}

/**
 * The workspace's worktree, if it is there and may be removed: it has no uncommitted or
 * untracked files, or approval covers them. Throws if it may not.
 */
async function removable(baseDir: string, ref: Removal): Promise<Worktree | null> {
	const worktree = await describe(baseDir, ref);
	if (!existsSync(worktree.path)) return null;
	// A nested checkout in the ignored .context directory can look completely
	// clean to its parent. Discarding the parent deletes its files as well: only
	// when that loses nothing (see `disposable`), even during repository removal.
	if (lstatSync(worktree.path).isDirectory()) {
		const root = realpathSync(worktree.path);
		for (const child of await linkedCheckouts(ref.repoPath, root))
			if (!(await disposable(ref.repoPath, worktree.commonDir, join(root, child.path))))
				throw new Error(
					`The nested Git worktree at ${child.path} has work that is not saved elsewhere. Move it before archiving.`
				);
	}
	if (!ref.removingRepository) {
		verifyLinks(worktree);
		if (ref.reviewed) {
			const version = await discardVersion(worktree);
			if (version && version !== ref.reviewed) throw new Error(ARCHIVE_CHANGED);
		} else if ((await uncommittedFiles(worktree)).length) throw new Error(ARCHIVE_CHANGED);
	}
	return worktree;
}

/**
 * Removes a workspace's worktree; its branch stays. Refuses while the worktree has
 * uncommitted or untracked files, unless approved (see `removable`). A
 * worktree that is already gone is fine.
 *
 * Not `git worktree remove`: that runs git inside the worktree, on the worktree's own
 * metadata, which an agent can write. We look for uncommitted work the careful way, delete
 * the directory ourselves, and have git forget it from the repository's side.
 */
export async function removeWorktree(baseDir: string, ref: Removal, signal?: AbortSignal) {
	const worktree = await removable(baseDir, ref);
	signal?.throwIfAborted();
	if (!hasCheckout(ref.repoPath))
		throw new Error('The checkout disappeared. Review the archive again.');
	if (worktree) {
		checkScratchpad(baseDir, ref);
		discard(baseDir, worktree.path);
	}
	await git(ref.repoPath, ['worktree', 'prune']);
}

/** Archive one worktree, including leftover folders from a removed checkout. */
export async function archiveWorktree(
	baseDir: string,
	request: Extract<DaemonRequest, { kind: 'removeWorktree' }>,
	tearDown: (tree: Worktree, ref: WorktreeRef) => Promise<void>,
	stopSessions: (path: string) => Promise<void>,
	signal?: AbortSignal,
	pullFor?: (branch: string | null) => KnownPull | null | undefined
) {
	signal?.throwIfAborted();
	const path = worktreePath(baseDir, request);
	if (request.removingRepository) {
		checkParent(path);
		if (!hasCheckout(request.repoPath)) {
			await stopSessions(path);
			signal?.throwIfAborted();
			checkScratchpad(baseDir, request);
			if (entryExists(path)) discard(baseDir, path);
			return null;
		}
	} else if (!hasCheckout(request.repoPath)) {
		throw new Error('The checkout is missing. Remove the repository in Settings → Repositories.');
	}
	const tree = await removable(baseDir, request);
	signal?.throwIfAborted();
	if (tree && request.teardown) await tearDown(tree, request);
	signal?.throwIfAborted();
	await stopSessions(path);
	signal?.throwIfAborted();
	let previous = null;
	try {
		if (tree) {
			verifyLinks(tree);
			previous = await branchBeforeCleanup(request.repoPath, tree);
		}
	} catch {
		// Forced removal can encounter an unreadable HEAD. Keep the forge's last known branch.
	}
	await removeWorktree(baseDir, request, signal);
	if (previous && !request.removingRepository)
		await cleanMergedBranch(request.repoPath, previous, {
			base: request.base,
			pull: pullFor?.(previous.branch),
			archiveId: request.worktreeId
		});
	return previous?.branch ?? null;
}
