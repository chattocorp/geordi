import { git } from './git.ts';
import { execFile } from 'node:child_process';
import {
	closeSync,
	constants,
	fstatSync,
	ftruncateSync,
	lstatSync,
	openSync,
	readFileSync,
	realpathSync,
	writeSync
} from 'node:fs';
import { dirname, isAbsolute, join, relative } from 'node:path';
import { getReleasePlan } from '@changesets/get-release-plan';
import { parseChangesetFile } from '@changesets/parse';
import { getPackages } from '@manypkg/get-packages';
import { parse as parseYaml } from 'yaml';
import type { ReleaseNote, ReleaseNoteChange, ReleasePackage, ReleasePlan } from '@geordi/protocol';
import type { ChangesWithBase } from './changes.ts';
import { gitEnv, verifyLinks, type Worktree } from './worktree.ts';

/**
 * What a workspace's worktree holds for the repository's next releases (FDR-007).
 *
 * Repositories keep notes on their changes with a release tool, which turns them into
 * version bumps and changelogs when the time comes. Each tool we know has an adapter here:
 * it says whether a repository uses the tool, and reads what is pending. A new tool is a
 * new adapter in `ADAPTERS`; nothing else knows which tools there are.
 */
export type ReleaseAdapter = {
	/** What the tool is called, for programs and for people. */
	tool: string;
	name: string;
	/** The command that asks it, as people would type it: what they agree to having run. */
	command: string;
	/** Whether the repository uses it. Cheap: asked every time the worktree changes. */
	detects(worktree: Worktree, committedPaths?: string[]): boolean | Promise<boolean>;
	/**
	 * The packages and their pending notes. Rejects if the tool can't be asked. The tool runs
	 * in `toolsAt` (by default the worktree), which decides what a tool manager (mise, asdf)
	 * runs as it; it reads the worktree through Git either way.
	 */
	read(worktree: Worktree, toolsAt?: string): Promise<Read>;
	/**
	 * The same, as committed in `rev` (a commit or tree), read from the repository's objects:
	 * no checkout needed. Tools that can only read files on disk leave it out.
	 */
	readAt?(worktree: Worktree, rev: string, toolsAt?: string): Promise<Read>;
	/** Whether a file at `path` is where the tool looks for the notes of the package in `packagePath`. */
	holds(path: string, packagePath: string): boolean;
	/**
	 * What a note's file says about a package (by name), without asking the tool: for the
	 * earlier version of a note. `null` if the note is not about that package. Throws if it is
	 * no note.
	 */
	parse(source: string, packageName: string | null): NoteContent | null;
};
/** What a tool knows: everything about a package but what a workspace does to its notes. */
type Read = (Omit<ReleasePackage, 'notes'> & { notes: Omit<ReleaseNote, 'change'>[] })[];
/** What a note says, wherever it is kept. */
type NoteContent = Pick<ReleaseNote, 'type' | 'breaking' | 'body'>;

/** A note's text, however its file ends its lines: two versions of it can be compared. */
const noteText = (text: string) => text.trim().replaceAll('\r\n', '\n');

/** The metadata at the top of a note, with the lines that enclose it. */
const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/;

/** How long a tool gets to say what is pending. */
const TIMEOUT_MS = 10_000;

/**
 * Runs a release tool in a worktree and returns what it prints. Whatever git the tool
 * runs looks at the worktree the way we do: through the repository's own Git metadata,
 * never the worktree's, which is the agent's to write (`gitEnv`).
 */
const run = (worktree: Worktree, command: string, args: string[], toolsAt = worktree.path) =>
	new Promise<string>((resolve, reject) =>
		execFile(
			command,
			args,
			{
				cwd: toolsAt,
				env: gitEnv(worktree),
				timeout: TIMEOUT_MS,
				maxBuffer: 16 * 1024 * 1024
			},
			(error, stdout, stderr) => {
				if (!error) return resolve(stdout);
				const missing = (error as NodeJS.ErrnoException).code === 'ENOENT';
				reject(
					new Error(
						missing
							? `${command} is not installed on this machine`
							: stderr.trim().split('\n')[0] || error.message
					)
				);
			}
		)
	);

const exists = (worktree: Worktree, file: string) =>
	lstatSync(join(worktree.path, file), { throwIfNoEntry: false }) !== undefined;

// --- Sweet Release (https://github.com/chattocorp/sweet-release) ------------------------------

/** One package of `sweet status --json`, the inventory it offers to automation. */
type SweetPackage = {
	path: string;
	name?: string | null;
	version: string;
	bump: string;
	nextVersion?: string | null;
	changes?: { path: string; type: string; breaking?: boolean; body?: string }[] | null;
	problems?: unknown[] | null;
};

/** What `sweet status --json` says, in our words. */
export function fromSweet(output: string): Read {
	const packages: unknown = JSON.parse(output);
	if (
		!Array.isArray(packages) ||
		!packages.every(
			(pkg) =>
				pkg &&
				typeof pkg.path === 'string' &&
				typeof pkg.version === 'string' &&
				typeof pkg.bump === 'string'
		)
	)
		throw new Error('Sweet Release returned an incomplete package plan');
	return (packages as SweetPackage[]).map((pkg) => ({
		path: pkg.path,
		name: pkg.name || null,
		version: pkg.version,
		bump: pkg.bump,
		// with nothing pending, "next" is where it is already: nothing to announce
		nextVersion: pkg.nextVersion && pkg.nextVersion !== pkg.version ? pkg.nextVersion : null,
		notes: (pkg.changes ?? []).map((change) => ({
			path: String(change.path),
			type: String(change.type),
			breaking: change.breaking === true,
			body: noteText(String(change.body ?? ''))
		})),
		problems: (pkg.problems ?? []).map((problem) =>
			typeof problem === 'string' ? problem : JSON.stringify(problem)
		)
	}));
}

export const sweet: ReleaseAdapter = {
	tool: 'sweet-release',
	name: 'Sweet Release',
	command: 'sweet status --json',
	// its configuration, or a package's manifest, at the top or anywhere below
	detects: async (worktree, paths) =>
		paths
			? paths.some(
					(p) => p === '.sweet.config.yml' || p === '.sweet.yml' || p.endsWith('/.sweet.yml')
				)
			: exists(worktree, '.sweet.config.yml') ||
				exists(worktree, '.sweet.yml') ||
				// A fixed Git pathspec. Only package manifests are returned.
				Boolean(
					await git(
						worktree.path,
						['ls-files', '--cached', '--others', '--exclude-standard', '-z', '--', '*/.sweet.yml'],
						{ env: gitEnv(worktree) }
					)
				),
	read: async (worktree, toolsAt) => {
		const [command, ...args] = sweet.command.split(' ');
		return fromSweet(await run(worktree, command, args, toolsAt));
	},
	// Since Sweet Release 0.5.0
	readAt: async (worktree, rev, toolsAt) => {
		const [command, ...args] = sweet.command.split(' ');
		return fromSweet(await run(worktree, command, [...args, '--rev', rev], toolsAt));
	},
	// a note is about the package whose directory it is in
	holds: (path, packagePath) =>
		path.endsWith('.md') && dirname(path) === join(packagePath, '.sweet'),
	parse: (source) => {
		const [header, metadata] = FRONTMATTER.exec(source) ?? [];
		const { type, breaking } = (metadata && parseYaml(metadata)) || {};
		if (!header || typeof type !== 'string') throw new Error('Not a Sweet Release note');
		return { type, breaking: breaking === true, body: noteText(source.slice(header.length)) };
	}
};

// ----------------------------------------------------------------------------------------------

const changesets: ReleaseAdapter = {
	tool: 'changesets',
	name: 'Changesets',
	command: 'Read Changesets release plan with @changesets/get-release-plan',
	detects: (worktree, paths) =>
		paths ? paths.includes('.changeset/config.json') : exists(worktree, '.changeset/config.json'),
	async read({ path }) {
		const { packages, rootDir } = await getPackages(path);
		if (relative(path, rootDir))
			throw new Error('Changesets workspace root is outside the repository');
		const { releases, changesets: notes } = await getReleasePlan(path);
		const byName = new Map(releases.map((release) => [release.name, release]));
		return packages.map((pkg) => {
			const name = pkg.packageJson.name;
			const release = byName.get(name);
			return {
				path: relative(path, pkg.dir) || '.',
				name,
				version: release?.oldVersion ?? pkg.packageJson.version,
				nextVersion: release && release.type !== 'none' ? release.newVersion : null,
				bump: release?.type ?? 'none',
				problems: [],
				notes: release
					? notes
							.filter((note) => release.changesets.includes(note.id))
							.map((note) => {
								const type =
									note.releases.find((r) => r.name === release.name)?.type ?? release.type;
								return {
									path: `.changeset/${note.id}.md`,
									type,
									breaking: type === 'major',
									body: noteText(note.summary)
								};
							})
					: []
			};
		});
	},
	// the notes of all packages are in one place, and name the packages they are about
	holds: (path) => path.endsWith('.md') && path.startsWith('.changeset/'),
	parse: (source, packageName) => {
		const { releases, summary } = parseChangesetFile(source);
		const type = releases.find((release) => release.name === packageName)?.type;
		return type ? { type, breaking: type === 'major', body: noteText(summary) } : null;
	}
};

const ADAPTERS: ReleaseAdapter[] = [sweet, changesets];

export async function releaseAdapter(worktree: Worktree, adapters = ADAPTERS, paths?: string[]) {
	for (const adapter of adapters) {
		if (await adapter.detects(worktree, paths)) return adapter;
	}
	return null;
}

/**
 * What a workspace does to a note, given the note's earlier file (`null` if it could not be
 * read). Only what the note says counts: not how its metadata is written, nor its file's name.
 */
function noteChange(
	adapter: ReleaseAdapter,
	note: NoteContent,
	packageName: string | null,
	source: string | null
): ReleaseNoteChange | null {
	const { type, breaking, body } = note;
	// Edited, but there may be no telling from what.
	const unknown: ReleaseNoteChange = { kind: 'edited', type, breaking, body };
	if (source === null) return unknown;
	let earlier: NoteContent | null;
	try {
		earlier = adapter.parse(source, packageName);
	} catch {
		return unknown;
	}
	if (!earlier) return { kind: 'added' }; // to this package: the note was about others only
	if (earlier.type === type && earlier.breaking === breaking && earlier.body === body) return null;
	return { kind: 'edited', ...earlier };
}

/**
 * What the worktree holds for the repository's next releases: every package with its
 * pending notes, and what this workspace does to each of those (`compare`: its changes since
 * it branched off). `null` if the repository uses no release tool we know.
 *
 * A tool runs as the person, in a directory that is the agent's to write, because of
 * files the agent can write. So it only runs once a person has agreed to its command for
 * the repository (`approved`), like the repository's own run commands (FDR-006); until
 * then the plan only says what there is to agree to.
 */
export async function releasePlan(
	worktree: Worktree,
	/** The files this workspace has changed, and what they held before. */
	compare: () => ChangesWithBase | Promise<ChangesWithBase>,
	/** Whether a person has agreed to this command being run in this repository. */
	approved: (command: string) => boolean,
	adapters = ADAPTERS
): Promise<ReleasePlan | null> {
	const adapter = await releaseAdapter(worktree, adapters);
	if (!adapter) return null;
	const { tool, name, command } = adapter;
	const nothing = { tool, name, packages: [], problem: null, ask: null };
	if (!approved(command)) return { ...nothing, ask: command };
	try {
		verifyLinks(worktree); // whatever git the tool runs relies on them, as ours does
		const packages = await adapter.read(worktree);
		const { files, before } = await compare();
		const pending = new Set(packages.flatMap((pkg) => pkg.notes.map((note) => note.path)));
		const touched = new Map(
			files.filter((file) => pending.has(file.path)).map((file) => [file.path, file])
		);
		// Only touched notes are looked up, one at a time: each lookup runs git.
		const earlier = new Map<string, string | null>();
		for (const [path, file] of touched)
			if (file.status !== 'added') earlier.set(path, await before(file).catch(() => null));
		const changeOf = (note: NoteContent & { path: string }, pkg: Read[number]) => {
			const file = touched.get(note.path);
			if (!file) return null;
			// A file moved here from elsewhere, such as another package's notes, is new to this package.
			if (file.status === 'added' || !adapter.holds(file.from ?? file.path, pkg.path))
				return { kind: 'added' as const };
			return noteChange(adapter, note, pkg.name, earlier.get(note.path) ?? null);
		};
		return {
			...nothing,
			packages: packages.map((pkg) => ({
				...pkg,
				notes: pkg.notes.map((note) => ({ ...note, change: changeOf(note, pkg) }))
			}))
		};
	} catch (error) {
		return { ...nothing, problem: error instanceof Error ? error.message : String(error) };
	}
}

/** Edit only the body of a pending release note that this workspace adds or edits. */
export function editReleaseNote(
	worktree: Worktree,
	plan: ReleasePlan | null,
	{ path, original, body }: { path: string; original: string; body: string }
) {
	const parts = path.split('/');
	if (
		!plan ||
		!(
			(plan.tool === sweet.tool && parts.at(-2) === '.sweet') ||
			(plan.tool === changesets.tool && parts.length === 2 && parts[0] === '.changeset')
		) ||
		!plan.packages.some((pkg) => pkg.notes.some((note) => note.change && note.path === path)) ||
		isAbsolute(path) ||
		parts.some(
			(part) =>
				!part ||
				part === '.' ||
				part === '..' ||
				part.toLowerCase() === '.git' ||
				part.includes('\\')
		) ||
		!path.endsWith('.md')
	)
		throw new Error('This change note is no longer available to edit.');
	if (!body.trim()) throw new Error('Enter a change note before saving.');
	const file = join(realpathSync(worktree.path), path);
	if (realpathSync(file) !== file) throw new Error('Cannot edit a linked note.');
	const fd = openSync(file, constants.O_RDWR | constants.O_NOFOLLOW | constants.O_NONBLOCK);
	try {
		const stat = fstatSync(fd);
		const named = lstatSync(file);
		if (
			!stat.isFile() ||
			stat.nlink !== 1 ||
			stat.ino !== named.ino ||
			stat.dev !== named.dev ||
			realpathSync(file) !== file
		)
			throw new Error('Cannot edit a linked or replaced note.');
		const source = readFileSync(fd, 'utf8');
		const header = FRONTMATTER.exec(source)?.[0];
		if (!header || noteText(source.slice(header.length)) !== noteText(original))
			throw new Error('The note changed. Cancel and reopen it to edit the latest text.');
		const newline = header.includes('\r\n') ? '\r\n' : '\n';
		const content = Buffer.from(
			header.trimEnd() + newline + newline + body.trim().replace(/\r?\n/g, newline) + newline
		);
		let offset = 0;
		while (offset < content.length)
			offset += writeSync(fd, content, offset, content.length - offset, offset);
		ftruncateSync(fd, content.length);
	} finally {
		closeSync(fd);
	}
}
