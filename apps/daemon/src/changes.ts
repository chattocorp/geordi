import type { RepositoryScan } from './scan.ts';
import { git } from './git.ts';
import {
	closeSync,
	constants,
	fstatSync,
	lstatSync,
	openSync,
	readlinkSync,
	readSync,
	realpathSync
} from 'node:fs';
import { createHash } from 'node:crypto';
import { lstat, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, isAbsolute, join, sep } from 'node:path';
import {
	BRANCH_NAME,
	MAX_IMAGE_BYTES,
	pictureTypeOf,
	soundTypeOf,
	type FileContent,
	type Changes,
	type SidebarChanges,
	type FileChange,
	type FileVersions,
	type WorktreeHint,
	type TurnBlobs
} from '@geordi/protocol';
import {
	branchOf,
	branchOn,
	branchRef,
	readBlobIn,
	gitIn,
	headOf,
	linkedCheckouts,
	startOf,
	upstreamBranchOf,
	type Worktree
} from './worktree.ts';

/** Files are for reading; beyond this size (in bytes) they are not shown. */
export const MAX_FILE = 1_000_000;
/**
 * Never run code the worktree can supply: no diff drivers, and no looking inside submodules
 * (git would run itself in them, under whatever config the agent put there).
 */
export const SAFE_DIFF_OPTIONS = ['--no-ext-diff', '--no-textconv', '--ignore-submodules=all'];

/** Where a workspace's changes are measured from: its repository, and the branch it started from. */
export type Origin = {
	snapshot?: RepositoryScan;
	repoPath: string;
	base?: string;
	/** The branch its pull request merges into, where it has one: that is what it is measured against. */
	pullBase?: string;
};

/** The one branch a workspace is measured against: its pull request's target, else its base. */
async function comparison(
	worktree: Worktree,
	origin: Origin,
	base = origin.pullBase ? null : baseOf(origin)
) {
	const target = origin.pullBase
		? branchRef(origin.pullBase).replace('refs/heads/', 'refs/remotes/origin/')
		: ((await base) ??
			// a base that is gone (merged and deleted) leaves where work in the repository starts
			(await baseOf({ repoPath: origin.repoPath })) ??
			(await git(origin.repoPath, ['rev-parse', 'HEAD'])).trim());
	const fork = (await gitIn(worktree, 'merge-base', headOf(worktree), target)).trim();
	return { fork, target, name: target.replace(/^refs\/(?:heads\/|remotes\/origin\/)/, '') };
}

/**
 * The base the work is measured against, for what runs in the worktree (its agent, the
 * repository's commands), so that all of it compares with the same thing the person sees:
 * `GEORDI_BASE_REF`, the branch as Git names it (`origin/main`), and `GEORDI_BASE_SHA`, the
 * commit on it the work started from (their merge base). None where there is no telling.
 */
export async function baseEnv(worktree: Worktree, origin: Origin): Promise<Record<string, string>> {
	try {
		const { fork, target } = await comparison(worktree, origin);
		return {
			GEORDI_BASE_REF: target.replace(/^refs\/(?:heads\/|remotes\/)/, ''),
			GEORDI_BASE_SHA: fork
		};
	} catch {
		return {};
	}
}

const untracked = async (worktree: Worktree, ...paths: string[]) =>
	(await gitIn(worktree, 'ls-files', '--others', '--exclude-standard', '-z', '--', ...paths))
		.split('\0')
		.filter(Boolean);

/**
 * The bytes of a file in the worktree, or `null` if it is not a readable, regular file
 * that really is inside the worktree.
 *
 * An agent can swap any part of the path for a symlink at any moment. So the path must
 * resolve to itself both before and after opening, the file is opened without following a
 * link, and what we opened must be what the path names afterwards. Size and type are
 * checked on the open file, not on the path. Opening never waits (a named pipe would block
 * the whole daemon otherwise).
 */
function withFile<T>(
	worktree: Pick<Worktree, 'path'>,
	path: string,
	read: (fd: number, stats: import('node:fs').Stats) => T | null
): T | null {
	if (
		isAbsolute(path) ||
		path.split(sep).some((part) => part === '..' || part.toLowerCase() === '.git')
	)
		return null;
	let fd: number;
	let file: string;
	try {
		file = join(realpathSync(worktree.path), path);
		if (realpathSync(file) !== file) return null;
		fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
	} catch {
		return null;
	}
	try {
		const opened = fstatSync(fd);
		const named = lstatSync(file);
		const same = opened.dev === named.dev && opened.ino === named.ino;
		if (!same || realpathSync(file) !== file) return null;
		return opened.isFile() ? read(fd, opened) : null;
	} catch {
		return null;
	} finally {
		closeSync(fd);
	}
}

/** Reopen and check the path for each chunk. No open handles survive a cancelled download. */
export function downloadChunk(worktree: Worktree, path: string, offset: number) {
	return withFile(worktree, path, (fd, { size, dev, ino, ctimeMs }) => {
		if (!Number.isSafeInteger(offset) || offset < 0 || offset > size) return null;
		const bytes = Buffer.alloc(Math.min(size - offset, 1024 * 1024));
		const length = readSync(fd, bytes, 0, bytes.length, offset);
		if (length !== bytes.length) return null;
		return { data: bytes.toString('base64'), size, version: [dev, ino, ctimeMs, size].join(':') };
	});
}

function readBytes(worktree: Pick<Worktree, 'path'>, path: string, limit: number): Buffer | null {
	return withFile(worktree, path, (fd, opened) => {
		if (opened.size > limit) return null;
		// Read no more than it held when opened, and one byte to tell if it grew meanwhile (a
		// build still writing it): then it is not read at all, rather than read without end.
		const { size } = opened;
		const buffer = Buffer.alloc(size + 1);
		let length = 0;
		for (let read = 1; read && length <= size; length += read)
			read = readSync(fd, buffer, length, size + 1 - length, null);
		return length > size ? null : buffer.subarray(0, length);
	});
}

function asText(bytes: Buffer | null) {
	return bytes && bytes.length <= MAX_FILE && !bytes.includes(0) ? bytes.toString('utf8') : null;
}

export function readText(worktree: Pick<Worktree, 'path'>, path: string) {
	return asText(readBytes(worktree, path, MAX_FILE));
}

/** A file's bytes as the viewer shows them: a sound, a picture, or text; `null` if none. */
export function fileContent(bytes: Buffer | null): FileContent | null {
	if (!bytes || bytes.length > MAX_IMAGE_BYTES) return null;
	const sound = soundTypeOf(bytes);
	if (sound) return { mediaType: sound, data: bytes.toString('base64') };
	const mediaType = pictureTypeOf(bytes);
	if (mediaType && mediaType !== 'image/svg+xml')
		return { mediaType, data: bytes.toString('base64') };
	return asText(bytes) ?? (mediaType && { mediaType, data: bytes.toString('base64') });
}

export function readWorktreePicture(worktree: Worktree, path: string) {
	const bytes = readBytes(worktree, path, MAX_IMAGE_BYTES);
	if (!bytes) return null;
	const sound = soundTypeOf(bytes);
	if (sound) return { mediaType: sound, data: bytes.toString('base64') };
	const mediaType = pictureTypeOf(bytes);
	return mediaType && { mediaType, data: bytes.toString('base64') };
}

export function readSource(worktree: Worktree, path: string) {
	return fileContent(readBytes(worktree, path, MAX_IMAGE_BYTES));
}

/** How many untracked files get their lines counted. */
const MAX_COUNTED = 200;

const lines = (text: string) => (text ? text.replace(/\n$/, '').split('\n') : []);

const STATUS: Record<string, FileChange['status']> = { A: 'added', D: 'deleted', R: 'renamed' };

type FileState = Pick<FileChange, 'status' | 'from'> & { blobs?: TurnBlobs };

function fileStates(fields: string[]) {
	// --name-status and --raw both end each record with a status and one or two paths.
	// The raw header also includes the two modes and the before/after object IDs.
	const states = new Map<string, FileState>();
	for (let i = 0; i < fields.length - 1;) {
		let status = fields[i++];
		let blobs: TurnBlobs | undefined;
		if (status.startsWith(':')) {
			const [, , old, current, change] = status.split(' ');
			status = change;
			blobs = { old: /^0+$/.test(old) ? null : old, new: /^0+$/.test(current) ? null : current };
		}
		const path = fields[i++];
		const state: FileState = { status: STATUS[status] ?? 'modified', ...(blobs && { blobs }) };
		if (status.startsWith('R'))
			states.set(fields[i++], { ...state, status: 'renamed', from: path });
		else states.set(path, state);
	}
	return states;
}

/** Pair Git's NUL-delimited file states and line counts, including rename pairs. */
export function parseFileChanges(names: string[], fields: string[]): (FileChange & FileState)[] {
	const states = fileStates(names);

	// `--numstat -z`: counts and the path; a rename has no path there, but two after it.
	const tracked: (FileChange & FileState)[] = [];
	for (let i = 0; i < fields.length - 1;) {
		const [added, removed, ...rest] = fields[i++].split('\t');
		let path = rest.join('\t');
		if (!path) {
			i++; // old name
			path = fields[i++];
		}
		const count = (value: string) => (value === '-' ? null : Number(value));
		tracked.push({
			path,
			...(states.get(path) ?? { status: 'modified' }),
			added: count(added),
			removed: count(removed)
		});
	}

	return tracked;
}

export async function changes(worktree: Worktree, origin: Origin): Promise<FileChange[]> {
	return (await changesWithBase(worktree, origin)).files;
}

/** The changed files, and a way to read what one of them held in the commit they are compared with. */
export type ChangesWithBase = {
	files: FileChange[];
	/** The file's earlier text, by the name it had then; `null` if it is no text. Rejects if it can't be read. */
	before(file: FileChange): Promise<string | null>;
};

export async function changesWithBase(
	worktree: Worktree,
	origin: Origin
): Promise<ChangesWithBase> {
	const [{ fork }, others] = await Promise.all([comparison(worktree, origin), untracked(worktree)]);
	return {
		files: await filesSince(worktree, fork, others),
		before: async (file) => asText(await readBlobIn(worktree, `${fork}:${file.from ?? file.path}`))
	};
}

async function trackedChanges(worktree: Worktree, base: string, options: string[]) {
	const diff = async (format: string) =>
		(await gitIn(worktree, 'diff', format, '-z', ...SAFE_DIFF_OPTIONS, base, ...options)).split(
			'\0'
		);
	const [names, fields] = await Promise.all([diff('--name-status'), diff('--numstat')]);
	return parseFileChanges(names, fields);
}

async function filesSince(
	worktree: Worktree,
	base: string,
	others: string[]
): Promise<FileChange[]> {
	const tracked = await trackedChanges(worktree, base, ['-M']);
	const untrackedPaths = new Set(others);
	const recreated = tracked
		.filter((file) => untrackedPaths.has(file.path))
		.map((file) => file.path);
	let files = tracked;
	if (recreated.length) {
		// A path deleted from the index can exist again on disk. Compare its current
		// contents with the base, using a temporary index that still tracks the path.
		files = tracked.filter((file) => !untrackedPaths.has(file.path));
		for (const path of recreated) untrackedPaths.delete(path);
		const adminDir = await mkdtemp(join(tmpdir(), 'geordi-compare-'));
		try {
			const comparison = { ...worktree, adminDir };
			await gitIn(comparison, 'read-tree', base);
			for (let i = 0; i < recreated.length; i += 32) {
				files.push(
					...(await trackedChanges(comparison, base, [
						'--no-renames',
						'--',
						...recreated.slice(i, i + 32)
					]))
				);
			}
		} finally {
			await rm(adminDir, { recursive: true, force: true });
		}
	}

	// Reading files to count their lines is only worth it for a workspace's own handful of new
	// files, not for a `node_modules` nobody ignored: beyond that, they are just listed.
	const added = [...untrackedPaths].map((path, index): FileChange => {
		const text = index < MAX_COUNTED ? readText(worktree, path) : null;
		return {
			path,
			status: 'added',
			added: text === null ? null : lines(text).length,
			removed: text === null ? null : 0
		};
	});

	return (await withVersions(worktree, base, [...files, ...added])).sort((a, b) =>
		a.path.localeCompare(b.path)
	);
}

/**
 * Gives each file a version that changes whenever it does, so that a viewer can tell a
 * file it has seen from one that changed since (FDR-023): from what the file system says of
 * it (size, modification time, inode), never from reading it, and with the commit the
 * changes are compared with, as the files' old side is that commit's. A file that isn't a
 * regular one (a link, say) gets none.
 */
async function withVersions(worktree: Worktree, base: string, files: FileChange[]) {
	const version = (...parts: unknown[]) =>
		createHash('sha1').update(parts.join('\0')).digest('hex').slice(0, 20);
	let root: string;
	try {
		root = realpathSync(worktree.path);
	} catch {
		return files;
	}
	async function withVersion(file: FileChange): Promise<FileChange> {
		if (file.status === 'deleted') return { ...file, version: version(base, 'deleted') };
		const { path } = file;
		if (isAbsolute(path) || path.split(sep).some((part) => part === '..')) return file;
		try {
			const stat = await lstat(join(root, path), { bigint: true });
			if (!stat.isFile()) return file;
			return { ...file, version: version(base, stat.size, stat.mtimeNs, stat.ino) };
		} catch {
			return file;
		}
	}

	// Bound concurrent metadata lookups so large reviews leave the daemon responsive.
	const result: FileChange[] = [];
	const batchSize = 64;
	for (let i = 0; i < files.length; i += batchSize) {
		result.push(...(await Promise.all(files.slice(i, i + batchSize).map(withVersion))));
	}
	return result;
}

/**
 * The files with changes that are not committed: modified, staged, or new. Not `git
 * status`: `gitIn` runs against the repository's own .git, whose HEAD is not the worktree's.
 */
export async function uncommittedFiles(worktree: Worktree): Promise<string[]> {
	const [modified, others] = await Promise.all([modifiedFiles(worktree), untracked(worktree)]);
	return [...new Set([...modified, ...others])].sort();
}

/**
 * Bind discard approval to both copies of a file. The index can change without
 * touching the working file, and edits on disk can keep the same size and mtime.
 * Only archive checks pay for reading the bytes. Never follow a symlink.
 */
export async function discardVersion(worktree: Worktree) {
	const paths = await uncommittedFiles(worktree);
	if (!paths.length) return null;
	const head = headOf(worktree);
	const [tip, index] = await Promise.all([
		gitIn(worktree, 'rev-parse', '--verify', head),
		gitIn(worktree, 'ls-files', '--stage', '-z')
	]);
	const hash = createHash('sha256').update(JSON.stringify([worktree.path, head, tip, index]));
	const chunk = Buffer.allocUnsafe(64 * 1024);
	for (const path of paths) {
		const file = join(worktree.path, path);
		const stat = lstatSync(file, { throwIfNoEntry: false });
		hash.update(JSON.stringify([path, stat?.mode, stat?.size]));
		if (!stat) continue; // deleted
		if (stat.isSymbolicLink()) {
			hash.update(readlinkSync(file, 'buffer'));
			continue;
		}
		const read = withFile(worktree, path, (fd, opened) => {
			if (opened.size !== stat.size || opened.ino !== stat.ino) return false;
			for (let left = opened.size; left > 0;) {
				const n = readSync(fd, chunk, 0, Math.min(left, chunk.length), null);
				if (!n) return false;
				hash.update(chunk.subarray(0, n));
				left -= n;
			}
			return true;
		});
		if (!read) throw new Error(`Cannot verify changes in ${path}. Save them before archiving.`);
	}
	return hash.digest('hex');
}

async function modifiedFiles(worktree: Worktree) {
	// Compare the index and working files separately. A file can match HEAD on disk
	// while the index holds a staged edit that removing the worktree would lose.
	const args = ['diff', '--name-only', '--no-renames', '-z', ...SAFE_DIFF_OPTIONS];
	const [staged, unstaged] = await Promise.all([
		gitIn(worktree, ...args, '--cached', headOf(worktree)),
		gitIn(worktree, ...args)
	]);
	return (staged + unstaged).split('\0').filter(Boolean);
}

/**
 * Whether the branch has had commits of its own, all of which are in the branch it started
 * from by now. The branch's own history (its reflog, in the repository) says where it was
 * made and how it moved: a branch that was only made, renamed, fast-forwarded (as syncing
 * with its base does) or reset has had no work to land.
 */
/** Whether a reflog entry put commits of the branch's own on it, rather than moving it to others. */
// Git writes `branch: Created from …` but `Branch: renamed …`.
const ownWork = (move: string) => !/: Fast-forward$|^reset:|^branch:/i.test(move);

async function landed(
	worktree: Worktree,
	start: string | null,
	head: string,
	tip: string
): Promise<boolean> {
	if (!start || !head.startsWith('refs/heads/')) return false;
	try {
		const moves = (await gitIn(worktree, 'reflog', 'show', '--format=%gs', head))
			.trim()
			.split('\n')
			.slice(0, -1); // the last is where it was made
		if (!moves.some(ownWork)) return false;
		await gitIn(worktree, 'merge-base', '--is-ancestor', tip, start); // throws if it is not
		return true;
	} catch {
		return false;
	}
}

/**
 * The branch a workspace's work is based on, as a full ref (`refs/remotes/origin/main`, or
 * the branch of the workspace that started it); `null` where there is none to name.
 */
export async function baseOf({ repoPath, base, snapshot }: Origin): Promise<string | null> {
	try {
		if (snapshot && !base && snapshot.start) return snapshot.start;
		if (snapshot && base) {
			const local = branchRef(base);
			const remote = 'refs/remotes/origin/' + base;
			if (snapshot.tips.has(remote)) return remote;
			if (snapshot.tips.has(local)) return local;
		}
		const ref = base ? await branchOn(repoPath, base) : await startOf(repoPath);
		if (!ref) return null;
		// Resolve HEAD in the source repository, never in the workspace.
		const branch = (await git(repoPath, ['rev-parse', '--symbolic-full-name', ref])).trim();
		return branch.startsWith('refs/') ? branch : null;
	} catch {
		return null;
	}
}

/** Compare against the base as last fetched; a missing base is unknown, not up to date. */
async function incoming(worktree: Worktree, branch: string | null): Promise<Changes['incoming']> {
	if (!branch) return null;
	try {
		const commits = Number(
			(await gitIn(worktree, 'rev-list', '--count', `${headOf(worktree)}..${branch}`)).trim()
		);
		return { branch, commits };
	} catch {
		return null;
	}
}

/** How many earlier branches are reported: more than a workspace makes pull requests from. */
const MAX_BRANCHES = 20;

/**
 * The other branches a worktree has been on (FDR-024), the most recent first, by the name
 * they go by upstream: where its agent may have opened pull requests before moving on.
 * Read from the worktree's HEAD reflog, which Git keeps in the repository's own .git
 * (`worktrees/<name>/HEAD`), through `gitIn`. A branch renamed counts by its new name. Not
 * the repository's main branch, nor the workspace's base: being on those is not work of its own.
 */
export async function visitedBranches(worktree: Worktree, origin: Origin): Promise<string[]> {
	let moves: string[];
	try {
		const log = await gitIn(
			worktree,
			'reflog',
			'show',
			'--format=%gs',
			`worktrees/${basename(worktree.adminDir)}/HEAD`,
			'--'
		);
		moves = log.trim().split('\n').reverse();
	} catch {
		return [];
	}
	/** By name, the latest visit last. */
	const seen: string[] = [];
	const visit = (name: string | undefined) => {
		if (!name || !BRANCH_NAME.test(name) || /^[0-9a-f]{4,64}$/.test(name)) return;
		const at = seen.indexOf(name);
		if (at >= 0) seen.splice(at, 1);
		seen.push(name);
	};
	for (const move of moves) {
		const checkout = /^checkout: moving from (\S+) to (\S+)$/.exec(move);
		if (checkout) {
			visit(checkout[1]);
			visit(checkout[2]);
			continue;
		}
		const renamed = /^Branch: renamed refs\/heads\/(\S+) to refs\/heads\/(\S+)$/.exec(move);
		if (renamed) {
			const at = seen.indexOf(renamed[1]);
			if (at >= 0) seen.splice(at, 1);
			visit(renamed[2]);
			continue;
		}
		visit(/^rebase.*: returning to refs\/heads\/(\S+)$/.exec(move)?.[1]);
	}
	// Most worktrees never leave their current branch. Avoid enumerating every tag
	// and remote ref in the repository when there is no other candidate.
	const current = branchOf(worktree);
	if (seen.every((name) => name === current)) return [];
	// a checkout of anything but a branch (`origin/main`, a tag, a commit) detaches HEAD
	const notBranches =
		origin.snapshot?.notBranches ??
		new Set(
			(
				await git(origin.repoPath, [
					'for-each-ref',
					'--format=%(refname:lstrip=2)',
					'refs/remotes/',
					'refs/tags/'
				])
			).split('\n')
		);
	const others = await otherBranches(
		worktree,
		origin,
		seen.reverse().filter((name) => !notBranches.has(name))
	);
	const named = await Promise.all(
		others.map(
			(name) => origin.snapshot?.branch(name).branch ?? upstreamBranchOf(origin.repoPath, name)
		)
	);
	return [...new Set(named)];
}

async function otherBranches(worktree: Worktree, origin: Origin, names: string[]) {
	const current = branchOf(worktree);
	const main = origin.snapshot?.defaultBranch ?? (await mainBranchOf(origin.repoPath));
	const base = origin.base
		?.replace(/^(refs\/remotes\/)?origin\//, '')
		.replace(/^refs\/heads\//, '');
	return names
		.filter((name) => name !== current && name !== main && name !== base)
		.slice(0, MAX_BRANCHES);
}

/** The repository's main branch by name: its upstream's, else what its checkout is on. */
async function mainBranchOf(repoPath: string): Promise<string | null> {
	const start = await startOf(repoPath);
	if (start !== 'HEAD') return start.replace(/^refs\/remotes\/origin\//, '');
	try {
		return (await git(repoPath, ['symbolic-ref', '--quiet', '--short', 'HEAD'])).trim() || null;
	} catch {
		return null;
	}
}

/** A linked checkout has its own HEAD and reflog. Keep those PR candidates
 * distinct from branches the managed checkout itself has visited. */
export async function extraCheckouts(
	worktree: Worktree,
	origin: Origin,
	hints: WorktreeHint[] = []
): Promise<Pick<Changes, 'extraWorktrees' | 'extraBranches'>> {
	const linked = await linkedCheckouts(
		origin.repoPath,
		worktree.path,
		hints,
		origin.snapshot?.listing
	);
	if (!linked.length && !hints.length) return {};
	const branches = [...new Set(linked.flatMap(({ branch }) => (branch ? [branch] : [])))].slice(
		0,
		MAX_BRANCHES
	);
	const upstreams = new Map(
		await Promise.all(
			branches.map(
				async (branch) =>
					[
						branch,
						origin.snapshot?.branch(branch).branch ??
							(await upstreamBranchOf(origin.repoPath, branch))
					] as const
			)
		)
	);
	const extraWorktrees = linked.map((tree) => {
		const upstream = tree.branch && upstreams.get(tree.branch);
		return upstream && upstream !== tree.branch ? { ...tree, upstream } : tree;
	});
	// A temporary checkout may have disappeared before the watcher ran.
	const names = new Set(upstreams.values());
	for (const { branch } of hints)
		if (branch && BRANCH_NAME.test(branch) && !upstreams.has(branch)) names.add(branch);
	const extraBranches = await otherBranches(worktree, origin, [...names]);
	return {
		...(extraWorktrees.length && { extraWorktrees }),
		...(extraBranches.length && { extraBranches })
	};
}

/** Compare two commits, keeping their blob IDs for the viewer. Neither side reads the checkout. */
async function outgoingChanges(
	worktree: Worktree,
	remote: string | undefined,
	fork: string,
	tip: string,
	unpushed: number | null
): Promise<Changes['outgoing']> {
	if (unpushed === 0 || (!remote && fork === tip)) return;
	// If both sides moved, changes made only upstream are not local deletions.
	const base = remote ? (await gitIn(worktree, 'merge-base', remote, tip)).trim() : fork;
	const commits =
		unpushed ?? Number(await gitIn(worktree, 'rev-list', '--count', `${base}..${tip}`));
	const args = ['--no-abbrev', '-z', '-M', ...SAFE_DIFF_OPTIONS, base, tip, '--'];
	const diff = async (format: string) =>
		(await gitIn(worktree, 'diff', format, ...args)).split('\0');
	const [raw, stats] = await Promise.all([diff('--raw'), diff('--numstat')]);
	const files = parseFileChanges(raw, stats).map(({ blobs, ...file }) => {
		if (!blobs) throw new Error('Missing Git objects for the commit comparison.');
		const version = createHash('sha1').update(JSON.stringify(blobs)).digest('hex').slice(0, 20);
		return { ...file, blobs, version };
	});
	return { commits, fromFork: base === fork, files };
}

/** The workspace's changes, and how far they have got: committed? pushed? */
const loading = new Map<string, Promise<Changes>>();

export function status(
	worktree: Worktree,
	origin: Origin,
	includePending = false
): Promise<Changes> {
	const key = JSON.stringify([
		worktree.path,
		origin.repoPath,
		origin.base,
		origin.pullBase,
		!!origin.snapshot,
		includePending
	]);
	let result = loading.get(key);
	if (!result) {
		result = readStatus(worktree, origin, includePending).finally(() => loading.delete(key));
		loading.set(key, result);
	}
	return result;
}

/** Stop at the first difference. Git exits with 1 for differences and other codes for errors. */
async function differs(worktree: Worktree, fork: string) {
	try {
		await gitIn(worktree, 'diff', '--quiet', '--no-renames', ...SAFE_DIFF_OPTIONS, fork, '--');
		return false;
	} catch (error) {
		if (error instanceof Error && 'code' in error && error.code === 1) return true;
		throw error;
	}
}

export function sidebarStatus(worktree: Worktree, origin: Origin, includePending = false) {
	return readStatus(worktree, origin, includePending, true);
}

function readStatus(
	worktree: Worktree,
	origin: Origin,
	includePending: boolean,
	sidebar: true
): Promise<SidebarChanges>;
function readStatus(worktree: Worktree, origin: Origin, includePending: boolean): Promise<Changes>;
async function readStatus(
	worktree: Worktree,
	origin: Origin,
	includePending: boolean,
	sidebar = false
): Promise<Changes | SidebarChanges> {
	const head = headOf(worktree);
	// The comparison, landed check and incoming count all use the same base.
	const base = baseOf(origin);
	const [{ fork, name }, modified, others, tip, start] = await Promise.all([
		comparison(worktree, origin, base),
		modifiedFiles(worktree),
		untracked(worktree),
		gitIn(worktree, 'rev-parse', head).then((value) => value.trim()),
		base
	]);

	// What is on the remote, as far as this machine knows: the remote-tracking branch.
	let unpushed: number | null = null;
	let remote: string | undefined;
	if (head.startsWith('refs/heads/')) {
		// under whatever name the branch was pushed
		const local = head.slice('refs/heads/'.length);
		const branch =
			origin.snapshot?.branch(local).branch ?? (await upstreamBranchOf(origin.repoPath, local));
		const ref = `refs/remotes/origin/${branch}`;
		try {
			remote = origin.snapshot
				? origin.snapshot.tips.get(ref)
				: includePending
					? (await gitIn(worktree, 'rev-parse', '--verify', ref)).trim()
					: ref;
			if (remote)
				unpushed =
					remote === tip
						? 0
						: Number(await gitIn(worktree, 'rev-list', '--count', `${remote}..${tip}`));
		} catch {
			// no such remote branch: nothing of this branch is pushed
		}
	}

	const uncommitted = new Set([...modified, ...others]).size;
	const unmerged = tip !== fork;
	const outgoing = includePending && head.startsWith('refs/heads/') && (remote || !origin.pullBase);
	const [isLanded, behind, branches] = await Promise.all([
		// If we forked from this base and HEAD is ahead, it cannot have landed there.
		unmerged && !origin.pullBase ? false : landed(worktree, start, head, tip),
		incoming(worktree, start),
		visitedBranches(worktree, origin)
	]);
	const common = {
		branch: branchOf(worktree),
		head: tip,
		comparisonTarget: name,
		unmerged,
		uncommitted,
		unpushed,
		landed: isLanded,
		incoming: behind,
		...(branches.length > 0 && { branches })
	};
	if (sidebar) {
		return {
			...common,
			hasFiles:
				others.length > 0 || ((unmerged || uncommitted > 0) && (await differs(worktree, fork))),
			hasOutgoing: !!outgoing && (unpushed === null ? unmerged : unpushed > 0)
		};
	}
	const [files, commits, pending] = await Promise.all([
		filesSince(worktree, fork, others),
		outgoing
			? outgoingChanges(worktree, remote, fork, tip, unpushed).catch(() => undefined)
			: undefined,
		includePending && uncommitted && unmerged ? filesSince(worktree, tip, others) : undefined
	]);
	return {
		...common,
		files,
		...(pending && { uncommittedFiles: pending }),
		...(commits && { outgoing: commits })
	};
}

/**
 * Both versions of a changed file, for a diff viewer. Only files that `changes` lists: that
 * keeps `path` inside the worktree, and away from whatever a symlink in it points to.
 */
export async function versions(
	worktree: Worktree,
	origin: Origin,
	path: string,
	uncommitted = false
): Promise<FileVersions> {
	const missing = { unavailable: 'This file has no changes any more.' };
	if (
		isAbsolute(path) ||
		path.includes('\0') ||
		path
			.split(sep)
			.some((part) => !part || part === '.' || part === '..' || part.toLowerCase() === '.git')
	)
		return missing;
	const base = uncommitted
		? (await gitIn(worktree, 'rev-parse', headOf(worktree))).trim()
		: (await comparison(worktree, origin)).fork;
	const diff = (...args: string[]) =>
		gitIn(worktree, 'diff', '--name-status', '-z', '-M', ...SAFE_DIFF_OPTIONS, base, ...args);
	const state = fileStates((await diff('--', path)).split('\0')).get(path);
	let beforePath = path;
	if (state?.status === 'added' || state?.status === 'deleted') {
		// Filtering by destination hides the source of a rename. Ask for rename pairs only.
		const renames = fileStates((await diff('--diff-filter=R')).split('\0'));
		beforePath = renames.get(path)?.from ?? path;
		if ([...renames.values()].some((rename) => rename.from === path)) {
			if (!(await untracked(worktree, path)).includes(path)) return missing;
		}
	} else if (!state && !(await untracked(worktree, path)).includes(path)) return missing;

	const unavailable = { unavailable: 'This file is binary, too large or not a regular file.' };
	let old: FileContent | null = null;
	const before = `${base}:${beforePath}`;
	let size: number | undefined;
	try {
		size = Number(await gitIn(worktree, 'cat-file', '-s', before));
	} catch {
		// A new file has no blob in the base.
	}
	if (size !== undefined) {
		if (size > MAX_IMAGE_BYTES) return unavailable;
		old = fileContent(await readBlobIn(worktree, before));
		if (old === null) return unavailable;
	}
	const exists = lstatSync(join(worktree.path, path), { throwIfNoEntry: false });
	const now = exists ? readSource(worktree, path) : null;
	if (exists && now === null) return unavailable;
	return { old, new: now };
}
