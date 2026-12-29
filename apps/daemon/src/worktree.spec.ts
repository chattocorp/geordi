import { repositoryScan } from './scan.ts';
import { execFileSync } from 'node:child_process';
import { NO_WORKTREE } from '@geordi/protocol';
import {
	chmodSync,
	existsSync,
	lstatSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	realpathSync,
	rmSync,
	symlinkSync,
	utimesSync,
	writeFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
	baseEnv,
	changes,
	downloadChunk,
	extraCheckouts,
	readText,
	sidebarStatus,
	status,
	uncommittedFiles,
	versions,
	visitedBranches
} from './changes.ts';
import { turnFile, releaseTurnRefs } from './turn-blobs.ts';
import { startTurnDiff } from './turn-diff.ts';
import { writeScratchpad, readScratchpad } from './scratchpad.ts';
import { archiveState, archiveWorktree, hasCheckout, removeWorktree } from './remove.ts';
import {
	branchesOf,
	branchOf,
	branchOn,
	branchRef,
	continueOn,
	ensureWorktree,
	fetchUpstream,
	locateWorktree,
	startOf,
	upstreamBranchOf
} from './worktree.ts';

// Each fixture creates a repository and runs several Git processes.
vi.setConfig({ testTimeout: 20_000 });

/** The files without what each holds now (`version`), for comparing the rest. */
function withoutVersions<T extends { version?: string }>(files: T[]) {
	return files.map(({ version, ...rest }) => rest);
}

function repo() {
	const path = realpathSync(mkdtempSync(join(tmpdir(), 'geordi-wt-')));
	const git = (...args: string[]) => execFileSync('git', ['-C', path, ...args]);
	git('init', '-q');
	git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '--allow-empty', '-m', 'init');
	return path;
}

describe('ensureWorktree', () => {
	it('creates a worktree on a new branch, idempotently', async () => {
		const repoPath = repo();
		const base = realpathSync(mkdtempSync(join(tmpdir(), 'geordi-base-')));
		const first = await ensureWorktree(base, { repoPath, worktreeId: '12345678-aaaa' });
		const second = await ensureWorktree(base, { repoPath, worktreeId: '12345678-aaaa' });

		expect(first).toMatchObject({ created: true, branch: 'geordi/12345678' });
		expect(second).toMatchObject({ created: false, path: first.path });
	});

	it('gives the worktree a .context folder that Git ignores', async () => {
		const repoPath = repo();
		const base = realpathSync(mkdtempSync(join(tmpdir(), 'geordi-base-')));
		const { path } = await ensureWorktree(base, { repoPath, worktreeId: '12345678-ctx' });
		writeFileSync(join(path, '.context', 'notes.md'), 'a note');
		await ensureWorktree(base, { repoPath, worktreeId: '12345678-ctx' });

		const status = execFileSync('git', ['-C', path, 'status', '--porcelain'], { encoding: 'utf8' });
		expect(status).toBe('');
		expect(readFileSync(join(path, '.context', 'notes.md'), 'utf8')).toBe('a note');
	});

	it('separates same-named repositories and keeps older worktrees in place', async () => {
		const base = realpathSync(mkdtempSync(join(tmpdir(), 'geordi-trees-')));
		const source = repo();
		const clone = (owner: string) => {
			const path = join(base, owner, 'api');
			execFileSync('git', ['clone', '-q', source, path]);
			return path;
		};
		const first = { repoPath: clone('a'), worktreeParent: 'api', worktreeId: '12345678-one' };
		const second = { repoPath: clone('b'), worktreeParent: 'api-2', worktreeId: '12345678-two' };
		const legacy = { repoPath: second.repoPath, worktreeId: '87654321-old' };
		const legacyPath = join(base, 'api', '87654321');
		execFileSync('git', ['-C', legacy.repoPath, 'worktree', 'add', '-b', 'old', legacyPath]);
		writeFileSync(join(legacyPath, 'draft'), 'in progress');

		expect((await ensureWorktree(base, first)).path).toBe(join(base, 'api', '12345678'));
		expect((await ensureWorktree(base, second)).path).toBe(join(base, 'api-2', '12345678'));
		await removeWorktree(base, first);
		expect((await locateWorktree(base, second)).path).toBe(join(base, 'api-2', '12345678'));
		expect(await ensureWorktree(base, legacy)).toMatchObject({ path: legacyPath, created: false });
		expect(branchOf(await locateWorktree(base, legacy))).toBe('old');
		expect(readFileSync(join(legacyPath, 'draft'), 'utf8')).toBe('in progress');
	});

	it('starts from where the upstream stands now, not from what is checked out', async () => {
		// an upstream, a clone of it, and work that reached the upstream since
		const upstream = repo();
		const git = (cwd: string, ...args: string[]) =>
			execFileSync('git', ['-C', cwd, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], {
				encoding: 'utf8'
			}).trim();
		const repoPath = realpathSync(mkdtempSync(join(tmpdir(), 'geordi-clone-')));
		execFileSync('git', ['clone', '-q', upstream, repoPath]);
		git(upstream, 'commit', '-q', '--allow-empty', '-m', 'landed upstream');
		git(repoPath, 'commit', '-q', '--allow-empty', '-m', 'local only');

		expect(await fetchUpstream(repoPath)).toBeNull();
		expect(await startOf(repoPath)).toMatch(/^refs\/remotes\/origin\//);

		const base = realpathSync(mkdtempSync(join(tmpdir(), 'geordi-base-')));
		const worktree = await ensureWorktree(base, { repoPath, worktreeId: '12345678-aaaa' });
		expect(git(worktree.path, 'rev-parse', 'HEAD')).toBe(git(upstream, 'rev-parse', 'HEAD'));
		// a branch of its own: nothing it would push to by default
		expect(() => git(worktree.path, 'rev-parse', '--abbrev-ref', '@{upstream}')).toThrow();
		expect(await changes(worktree, { repoPath })).toEqual([]);
	});

	it('starts from what is checked out where there is no upstream, or no reaching it', async () => {
		const repoPath = repo();
		expect(await fetchUpstream(repoPath)).toBeNull();
		expect(await startOf(repoPath)).toBe('HEAD');

		execFileSync('git', ['-C', repoPath, 'remote', 'add', 'origin', '/no/such/upstream']);
		expect(await fetchUpstream(repoPath)).toEqual(expect.any(String));
		expect(await startOf(repoPath)).toBe('HEAD');
	});

	it('brings a worktree that was removed back from its branch, with what was committed', async () => {
		const repoPath = repo();
		const base = realpathSync(mkdtempSync(join(tmpdir(), 'geordi-base-')));
		const { path } = await ensureWorktree(base, { repoPath, worktreeId: '12345678-aaaa' });
		const git = (...args: string[]) =>
			execFileSync('git', ['-C', path, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args]);
		writeFileSync(join(path, 'committed.txt'), 'kept\n');
		git('add', '.');
		git('commit', '-qm', 'work');
		writeFileSync(join(path, 'uncommitted.txt'), 'lost\n');

		rmSync(path, { recursive: true }); // someone tidied up behind Geordi's back
		await expect(locateWorktree(base, { repoPath, worktreeId: '12345678-aaaa' })).rejects.toThrow(
			NO_WORKTREE
		);

		const again = await ensureWorktree(base, { repoPath, worktreeId: '12345678-aaaa' });
		expect(again).toMatchObject({ path, created: false, restored: true });
		expect(readFileSync(join(path, 'committed.txt'), 'utf8')).toBe('kept\n');
		expect(existsSync(join(path, 'uncommitted.txt'))).toBe(false);
		expect(await ensureWorktree(base, { repoPath, worktreeId: '12345678-aaaa' })).toMatchObject({
			restored: false
		});

		// with its branch gone too, there is nothing to bring back: it starts afresh
		rmSync(path, { recursive: true });
		execFileSync('git', ['-C', repoPath, 'worktree', 'prune']);
		execFileSync('git', ['-C', repoPath, 'branch', '-qD', 'geordi/12345678']);
		await expect(
			ensureWorktree(
				base,
				{ repoPath, worktreeId: '12345678-aaaa', branch: 'geordi/12345678' },
				true
			)
		).rejects.toThrow('The local branch geordi/12345678 is missing');
		expect(existsSync(path)).toBe(false);
		expect(await ensureWorktree(base, { repoPath, worktreeId: '12345678-aaaa' })).toMatchObject({
			created: true,
			restored: false
		});
		expect(existsSync(join(path, 'committed.txt'))).toBe(false);
	});

	it('reports a branch the agent renamed, and comes back from it', async () => {
		const repoPath = repo();
		const base = realpathSync(mkdtempSync(join(tmpdir(), 'geordi-base-')));
		const worktree = await ensureWorktree(base, { repoPath, worktreeId: '12345678-aaaa' });
		const git = (...args: string[]) =>
			execFileSync('git', [
				'-C',
				worktree.path,
				'-c',
				'user.name=t',
				'-c',
				'user.email=t@t',
				...args
			]);
		git('branch', '-m', 'geordi/fix-login');
		writeFileSync(join(worktree.path, 'committed.txt'), 'kept\n');
		git('add', '.');
		git('commit', '-qm', 'work');
		expect(branchOf(worktree)).toBe('geordi/fix-login');
		expect(await status(worktree, { repoPath })).toMatchObject({ branch: 'geordi/fix-login' });

		await removeWorktree(base, { repoPath, worktreeId: '12345678-aaaa' });
		const again = await ensureWorktree(base, {
			repoPath,
			worktreeId: '12345678-aaaa',
			branch: 'geordi/fix-login'
		});
		expect(again).toMatchObject({ restored: true, branch: 'geordi/fix-login' });
		expect(readFileSync(join(worktree.path, 'committed.txt'), 'utf8')).toBe('kept\n');
	});

	it('finds nested checkouts and confirmed external destinations without claiming other worktrees', async () => {
		const repoPath = repo();
		const base = realpathSync(mkdtempSync(join(tmpdir(), 'geordi-base-')));
		const ref = { repoPath, worktreeId: '12345678-team' };
		const team = await ensureWorktree(base, ref);
		const other = await ensureWorktree(base, { repoPath, worktreeId: 'abcdef12-peer' });
		const outside = join(base, 'separate work');
		const nested = join('.context', 'work tree');
		const git = (...args: string[]) => execFileSync('git', ['-C', team.path, ...args]);
		git('worktree', 'add', '-q', '-b', 'extra', nested);
		git('worktree', 'add', '-q', '-b', 'side', outside);
		git('worktree', 'add', '-q', '--detach', '.context/inspection');
		const hints = [
			{ path: outside, branch: 'side' },
			{ path: '../never-created', branch: 'done' }
		];
		const local = await extraCheckouts(team, ref);
		expect(local.extraWorktrees).toEqual(
			expect.arrayContaining([
				{ path: nested, branch: 'extra' },
				{ path: join('.context', 'inspection'), branch: null }
			])
		);
		expect(local.extraWorktrees).toHaveLength(2);
		expect(local.extraBranches).toEqual(['extra']);
		expect(await extraCheckouts(other, ref)).toEqual({});
		const all = await extraCheckouts(team, ref, [...hints, { path: outside, branch: 'done' }]);
		expect(all.extraWorktrees).toHaveLength(3);
		expect(all.extraWorktrees).toContainEqual({ path: outside, branch: 'side' });
		expect(all.extraBranches?.sort()).toEqual(['done', 'extra', 'side']);
		git('worktree', 'remove', outside);
		git('worktree', 'remove', '.context/inspection');
		writeFileSync(join(team.path, nested, 'important'), 'keep');
		for (const force of [false, true])
			await expect(removeWorktree(base, { ...ref, removingRepository: force })).rejects.toThrow(
				/nested Git worktree/
			);
		expect(readFileSync(join(team.path, nested, 'important'), 'utf8')).toBe('keep');
		git('worktree', 'remove', '--force', nested);
		expect(await extraCheckouts(team, ref, hints)).toEqual({ extraBranches: ['side', 'done'] });
		await removeWorktree(base, ref);
		expect(existsSync(other.path)).toBe(true);
	});

	it('archives past nested checkouts that lose nothing, and keeps their branches', async () => {
		const repoPath = repo();
		const base = realpathSync(mkdtempSync(join(tmpdir(), 'geordi-base-')));
		const ref = { repoPath, worktreeId: '12345678-nest' };
		const team = await ensureWorktree(base, ref);
		const git = (...args: string[]) =>
			execFileSync('git', ['-C', team.path, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args]);
		git('worktree', 'add', '-q', '-b', 'adr', '.context/wt-adr');
		git('worktree', 'add', '-q', '--detach', '.context/look');
		// a commit on no branch would be lost with the checkout
		execFileSync('git', [
			'-C',
			join(team.path, '.context/look'),
			'-c',
			'user.name=t',
			'-c',
			'user.email=t@t',
			'commit',
			'-q',
			'--allow-empty',
			'-m',
			'stray'
		]);
		await expect(removeWorktree(base, { ...ref, removingRepository: true })).rejects.toThrow(
			/nested Git worktree/
		);
		git('worktree', 'remove', '.context/look');
		writeFileSync(join(team.path, '.context/wt-adr', 'draft.md'), 'unsaved');
		await expect(removeWorktree(base, { ...ref, removingRepository: true })).rejects.toThrow(
			/nested Git worktree/
		);
		rmSync(join(team.path, '.context/wt-adr', 'draft.md'));
		await removeWorktree(base, ref);
		expect(existsSync(team.path)).toBe(false);
		const listing = execFileSync('git', ['-C', repoPath, 'worktree', 'list'], { encoding: 'utf8' });
		expect(listing).not.toContain('wt-adr');
		execFileSync('git', ['-C', repoPath, 'rev-parse', '--verify', '-q', 'refs/heads/adr']);
	});

	it('lists the other branches a worktree has been on, the latest first', async () => {
		const upstream = repo();
		const repoPath = realpathSync(mkdtempSync(join(tmpdir(), 'geordi-clone-')));
		execFileSync('git', ['clone', '-q', upstream, repoPath]);
		const base = realpathSync(mkdtempSync(join(tmpdir(), 'geordi-base-')));
		const worktree = await ensureWorktree(base, { repoPath, worktreeId: '12345678-seen' });
		const git = (...args: string[]) =>
			execFileSync('git', [
				'-C',
				worktree.path,
				'-c',
				'user.name=t',
				'-c',
				'user.email=t@t',
				...args
			]);
		const main = execFileSync('git', ['-C', upstream, 'branch', '--show-current'], {
			encoding: 'utf8'
		}).trim();
		expect(await visitedBranches(worktree, { repoPath })).toEqual([]);
		expect((await status(worktree, { repoPath })).branches).toBeUndefined();

		// renamed: counts by its new name
		git('branch', '-m', 'feat/one');
		git('commit', '-q', '--allow-empty', '-m', 'one');
		git('switch', '-q', '-c', 'feat/two');
		git('push', '-q', '-u', 'origin', 'HEAD:feat/two-upstream');
		git('switch', '-q', '-c', 'feat/three');
		// the main branch and the workspace's base are not work of its own
		git('switch', '-q', '--detach', `origin/${main}`);
		git('switch', '-q', '-c', 'feat/base');
		git('switch', '-q', '-c', 'feat/four');
		git('switch', '-q', 'feat/one');
		git('switch', '-q', 'feat/four');
		expect(await visitedBranches(worktree, { repoPath, base: 'origin/feat/base' })).toEqual([
			'feat/one',
			'feat/three',
			// by the name it was pushed under
			'feat/two-upstream'
		]);
		const origin = { repoPath, base: 'feat/base' };
		const snapshot = await repositoryScan(repoPath, 'startup');
		expect(snapshot).toBeDefined();
		const full = await status(worktree, origin, true);
		expect(await status(worktree, { ...origin, snapshot }, true)).toEqual(full);
		expect(full.branches).toEqual(['feat/one', 'feat/three', 'feat/two-upstream']);
	});

	it('knows a branch by the name it was pushed under', async () => {
		// an upstream, and a clone of it in which a workspace's branch was pushed under another name
		const upstream = repo();
		const repoPath = realpathSync(mkdtempSync(join(tmpdir(), 'geordi-clone-')));
		execFileSync('git', ['clone', '-q', upstream, repoPath]);
		const base = realpathSync(mkdtempSync(join(tmpdir(), 'geordi-base-')));
		const worktree = await ensureWorktree(base, { repoPath, worktreeId: '12345678-aaaa' });
		const git = (...args: string[]) =>
			execFileSync('git', [
				'-C',
				worktree.path,
				'-c',
				'user.name=t',
				'-c',
				'user.email=t@t',
				...args
			]);
		expect(await upstreamBranchOf(repoPath, worktree.branch)).toBe('geordi/12345678');
		expect((await status(worktree, { repoPath })).unpushed).toBeNull();

		git('commit', '-q', '--allow-empty', '-m', 'work');
		git('push', '-q', '-u', 'origin', 'HEAD:a-better-name');
		expect(await upstreamBranchOf(repoPath, worktree.branch)).toBe('a-better-name');
		expect((await status(worktree, { repoPath })).unpushed).toBe(0);
		git('commit', '-q', '--allow-empty', '-m', 'more work');
		expect((await status(worktree, { repoPath })).unpushed).toBe(1);

		// merely set to follow the main branch, it has no place of its own upstream
		const main = execFileSync('git', ['-C', upstream, 'branch', '--show-current'], {
			encoding: 'utf8'
		}).trim();
		git('branch', '-q', `--set-upstream-to=origin/${main}`);
		expect(await upstreamBranchOf(repoPath, worktree.branch)).toBe('geordi/12345678');
	});

	it('carries on, on a new branch off where the upstream stands, and keeps the old one', async () => {
		const upstream = repo();
		const run = (cwd: string, ...args: string[]) =>
			execFileSync('git', ['-C', cwd, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], {
				encoding: 'utf8'
			}).trim();
		const repoPath = realpathSync(mkdtempSync(join(tmpdir(), 'geordi-clone-')));
		execFileSync('git', ['clone', '-q', upstream, repoPath]);
		const base = realpathSync(mkdtempSync(join(tmpdir(), 'geordi-base-')));
		const worktree = await ensureWorktree(base, { repoPath, worktreeId: '12345678-aaaa' });

		// work in the workspace, and meanwhile something else lands upstream
		writeFileSync(join(worktree.path, 'mine.txt'), 'mine\n');
		run(worktree.path, 'add', '.');
		run(worktree.path, 'commit', '-qm', 'my work');
		writeFileSync(join(upstream, 'landed.txt'), 'landed\n');
		run(upstream, 'add', '.');
		run(upstream, 'commit', '-qm', 'landed upstream');
		await fetchUpstream(repoPath);

		expect(await continueOn(worktree, repoPath)).toEqual({
			branch: 'geordi/12345678-2',
			baseRef: 'origin/' + run(upstream, 'branch', '--show-current'),
			baseSha: run(upstream, 'rev-parse', 'HEAD')
		});
		// on the new branch, with the upstream's files and none of its own old ones
		expect(run(worktree.path, 'branch', '--show-current')).toBe('geordi/12345678-2');
		expect(run(worktree.path, 'rev-parse', 'HEAD')).toBe(run(upstream, 'rev-parse', 'HEAD'));
		expect(existsSync(join(worktree.path, 'landed.txt'))).toBe(true);
		expect(existsSync(join(worktree.path, 'mine.txt'))).toBe(false);
		expect(run(worktree.path, 'status', '--porcelain')).toBe('');
		expect(await changes(worktree, { repoPath })).toEqual([]);
		// what was done before is still on its branch
		expect(run(repoPath, 'log', '--format=%s', '-1', 'geordi/12345678')).toBe('my work');

		// a HEAD the agent turned into a link is replaced, not written through
		const elsewhere = join(base, 'not-the-agents-to-write.txt');
		writeFileSync(elsewhere, 'precious\n');
		rmSync(join(worktree.adminDir, 'HEAD'));
		symlinkSync(elsewhere, join(worktree.adminDir, 'HEAD'));
		writeFileSync(elsewhere, 'ref: refs/heads/geordi/12345678-2\n'); // what git would read through it
		await continueOn(worktree, repoPath);
		expect(readFileSync(elsewhere, 'utf8')).toBe('ref: refs/heads/geordi/12345678-2\n');
		expect(lstatSync(join(worktree.adminDir, 'HEAD')).isSymbolicLink()).toBe(false);

		// and a worktree that goes missing comes back on the branch it was on
		expect(run(worktree.path, 'branch', '--show-current')).toBe('geordi/12345678-3');
		rmSync(worktree.path, { recursive: true });
		const back = await ensureWorktree(base, {
			repoPath,
			worktreeId: '12345678-aaaa',
			branch: 'geordi/12345678-3'
		});
		expect(back).toMatchObject({ restored: true, branch: 'geordi/12345678-3' });
		expect(run(back.path, 'branch', '--show-current')).toBe('geordi/12345678-3');
	});

	it('refuses a worktree whose Git metadata was repointed', async () => {
		const repoPath = repo();
		const base = realpathSync(mkdtempSync(join(tmpdir(), 'geordi-base-')));
		const { path, writableRoots } = await ensureWorktree(base, {
			repoPath,
			worktreeId: '12345678-aaaa'
		});
		const evil = mkdtempSync(join(tmpdir(), 'geordi-evil-'));

		const commondir = join(writableRoots.at(-1)!, 'commondir');
		writeFileSync(commondir, evil);
		await expect(ensureWorktree(base, { repoPath, worktreeId: '12345678-aaaa' })).rejects.toThrow(
			/was modified/
		);

		writeFileSync(commondir, '../..');
		await expect(
			ensureWorktree(base, { repoPath, worktreeId: '12345678-aaaa' })
		).resolves.toBeDefined();

		writeFileSync(join(path, '.git'), `gitdir: ${evil}`);
		await expect(ensureWorktree(base, { repoPath, worktreeId: '12345678-aaaa' })).rejects.toThrow(
			/was modified/
		);
	});

	it('locates only worktrees that exist', async () => {
		const repoPath = repo();
		const base = realpathSync(mkdtempSync(join(tmpdir(), 'geordi-base-')));
		await expect(locateWorktree(base, { repoPath, worktreeId: '12345678-aaaa' })).rejects.toThrow(
			/no worktree/
		);
		const { path } = await ensureWorktree(base, { repoPath, worktreeId: '12345678-aaaa' });
		expect((await locateWorktree(base, { repoPath, worktreeId: '12345678-aaaa' })).path).toBe(path);
	});

	it('never makes hooks or config writable', async () => {
		const { writableRoots } = await ensureWorktree(
			realpathSync(mkdtempSync(join(tmpdir(), 'geordi-base-'))),
			{ repoPath: repo(), worktreeId: 'abcdefgh-1' }
		);
		const gitDir = writableRoots[0].replace(/\/objects$/, '');
		expect(writableRoots).toEqual([
			`${gitDir}/objects`,
			`${gitDir}/refs`,
			`${gitDir}/logs`,
			`${gitDir}/worktrees/abcdefgh`
		]);
	});
});

describe('changes', () => {
	it('reports committed, uncommitted and untracked changes against the fork point', async () => {
		const repoPath = repo();
		const pixels = Buffer.from('524946460000000057454250ff', 'hex');
		const picture = { mediaType: 'image/webp', data: pixels.toString('base64') };
		writeFileSync(join(repoPath, 'original.webp'), pixels);
		writeFileSync(join(repoPath, 'kept.txt'), 'one\ntwo\n');
		execFileSync('git', ['-C', repoPath, 'add', '.']);
		execFileSync('git', [
			'-C',
			repoPath,
			'-c',
			'user.name=t',
			'-c',
			'user.email=t@t',
			'commit',
			'-qm',
			'base'
		]);

		const base = realpathSync(mkdtempSync(join(tmpdir(), 'geordi-base-')));
		const worktree = await ensureWorktree(base, { repoPath, worktreeId: 'abcdefgh-1' });
		expect(await changes(worktree, { repoPath })).toEqual([]);

		// committed in the workspace
		writeFileSync(join(worktree.path, 'committed.txt'), 'a\n');
		const git = (...args: string[]) => execFileSync('git', ['-C', worktree.path, ...args]);
		git('add', '.');
		git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'work');
		// uncommitted, and untracked
		writeFileSync(join(worktree.path, 'kept.txt'), 'one\nTWO\nthree\n');
		writeFileSync(join(worktree.path, 'new.txt'), 'x\ny\n');

		const listed = await changes(worktree, { repoPath });
		expect(withoutVersions(listed)).toEqual([
			{ path: 'committed.txt', status: 'added', added: 1, removed: 0 },
			{ path: 'kept.txt', status: 'modified', added: 2, removed: 1 },
			{ path: 'new.txt', status: 'added', added: 2, removed: 0 }
		]);
		// each has a version, the same until the file changes, and then a new one
		const versionOf = async (path: string) =>
			(await changes(worktree, { repoPath })).find((file) => file.path === path)?.version;
		expect(listed.every((file) => file.version)).toBe(true);
		expect(await versionOf('new.txt')).toBe(listed[2].version);
		writeFileSync(join(worktree.path, 'new.txt'), 'x\ny\nz\n');
		expect(await versionOf('new.txt')).not.toBe(listed[2].version);
		writeFileSync(join(worktree.path, 'new.txt'), 'x\ny\n');
		const origin = { repoPath };
		expect(await versions(worktree, origin, 'kept.txt')).toEqual({
			old: 'one\ntwo\n',
			new: 'one\nTWO\nthree\n'
		});
		expect(await versions(worktree, origin, 'new.txt')).toEqual({ old: null, new: 'x\ny\n' });
		expect(await versions(worktree, origin, 'committed.txt')).toEqual({ old: null, new: 'a\n' });

		writeFileSync(join(worktree.path, 'sample.webp'), pixels);
		expect(await versions(worktree, origin, 'sample.webp')).toEqual({ old: null, new: picture });
		rmSync(join(worktree.path, 'original.webp'));
		expect(await versions(worktree, origin, 'original.webp')).toEqual({ old: picture, new: null });

		// deleted, and binary
		rmSync(join(worktree.path, 'kept.txt'));
		writeFileSync(join(worktree.path, 'blob.bin'), Buffer.from([1, 0, 2]));
		expect(await versions(worktree, origin, 'kept.txt')).toEqual({ old: 'one\ntwo\n', new: null });
		expect(await versions(worktree, origin, 'blob.bin')).toEqual({
			unavailable: expect.stringMatching(/binary/)
		});
		const kept = async () =>
			withoutVersions((await changes(worktree, origin)).filter((file) => /kept/.test(file.path)));
		expect(await kept()).toEqual([{ path: 'kept.txt', status: 'deleted', added: 0, removed: 2 }]);
		// a deleted file's version holds as long as what it is compared with
		const deleted = async () =>
			(await changes(worktree, origin)).find((file) => file.path === 'kept.txt')?.version;
		expect(await deleted()).toBeTruthy();
		expect(await deleted()).toBe(await deleted());

		// A staged deletion and an untracked replacement share one path.
		git('rm', 'kept.txt');
		writeFileSync(join(worktree.path, 'kept.txt'), 'one\nthree\n');
		expect(await kept()).toEqual([{ path: 'kept.txt', status: 'modified', added: 1, removed: 1 }]);
		expect(await versions(worktree, origin, 'kept.txt')).toEqual({
			old: 'one\ntwo\n',
			new: 'one\nthree\n'
		});
		writeFileSync(join(worktree.path, 'kept.txt'), 'one\ntwo\n');
		expect(await kept()).toEqual([]);
		expect(git('ls-files', '--', 'kept.txt').toString()).toBe('');
		git('restore', '--staged', 'kept.txt');

		// moved: one change, not a deletion and an addition, and its old version is the old file's
		writeFileSync(join(worktree.path, 'kept.txt'), 'one\ntwo\n');
		git('mv', 'kept.txt', 'kept elsewhere.txt');
		expect(await kept()).toEqual([
			{ path: 'kept elsewhere.txt', status: 'renamed', from: 'kept.txt', added: 0, removed: 0 }
		]);
		expect(await versions(worktree, origin, 'kept elsewhere.txt')).toEqual({
			old: 'one\ntwo\n',
			new: 'one\ntwo\n'
		});
	});

	it('only shows files that changed, never what a path or a symlink leads to', async () => {
		const repoPath = repo();
		mkdirSync(join(repoPath, 'sub'));
		writeFileSync(join(repoPath, 'sub', 'secret.txt'), 'ours');
		execFileSync('git', ['-C', repoPath, 'add', '.']);
		execFileSync('git', [
			'-C',
			repoPath,
			'-c',
			'user.name=t',
			'-c',
			'user.email=t@t',
			'commit',
			'-qm',
			'sub'
		]);
		const base = realpathSync(mkdtempSync(join(tmpdir(), 'geordi-base-')));
		const worktree = await ensureWorktree(base, { repoPath, worktreeId: 'abcdefgh-1' });
		const secret = join(base, 'secret.txt');
		writeFileSync(secret, 'do not show');
		symlinkSync(base, join(worktree.path, 'elsewhere'));
		symlinkSync(secret, join(worktree.path, 'link.txt'));

		const binary = Buffer.alloc(1024 * 1024 + 2, 0xff);
		binary[0] = 0;
		writeFileSync(join(worktree.path, 'binary'), binary);
		const first = downloadChunk(worktree, 'binary', 0)!;
		const last = downloadChunk(worktree, 'binary', 1024 * 1024)!;
		expect(first.size).toBe(binary.length);
		expect(last.version).toBe(first.version);
		expect(first.data).toBe(binary.subarray(0, -2).toString('base64'));
		expect(last.data).toBe('//8=');
		expect(readText(worktree, 'sub/secret.txt')).toBe('ours');
		for (const path of [
			'../../secret.txt',
			secret,
			'.git',
			'link.txt',
			'elsewhere/secret.txt',
			'missing.txt'
		]) {
			expect(readText(worktree, path)).toBeNull();
			expect(downloadChunk(worktree, path, 0)).toBeNull();
		}

		const none = { unavailable: expect.stringMatching(/no changes/) };
		const origin = { repoPath };
		expect(await versions(worktree, origin, '../secret.txt')).toEqual(none);
		expect(await versions(worktree, origin, secret)).toEqual(none);
		expect(await versions(worktree, origin, 'elsewhere/secret.txt')).toEqual(none);
		expect(await versions(worktree, origin, 'README.md')).toEqual(none);
		// a named pipe must not make us wait for a writer that never comes
		execFileSync('mkfifo', [join(worktree.path, 'pipe')]);
		expect(readText(worktree, 'pipe')).toBeNull();
		rmSync(join(worktree.path, 'pipe'));

		// a tracked file whose directory was swapped for a link to somewhere else: git reports
		// the file as changed (deleted), while the path now leads out of the worktree
		rmSync(join(worktree.path, 'sub'), { recursive: true });
		symlinkSync(base, join(worktree.path, 'sub'));
		expect((await changes(worktree, origin)).map((file) => file.path)).toContain('sub/secret.txt');
		expect(JSON.stringify(await versions(worktree, origin, 'sub/secret.txt'))).not.toContain(
			'do not show'
		);

		// the link itself changed (it is new), but what it points to is not ours to show
		expect(await versions(worktree, origin, 'link.txt')).toEqual({
			unavailable: expect.stringMatching(/not a regular file/)
		});
	});

	it('branches sub-workspaces off their parent and measures changes against it', async () => {
		const repoPath = repo();
		const base = realpathSync(mkdtempSync(join(tmpdir(), 'geordi-base-')));
		const parent = await ensureWorktree(base, { repoPath, worktreeId: 'parent00-1' });
		const git = (cwd: string, ...args: string[]) => execFileSync('git', ['-C', cwd, ...args]);
		writeFileSync(join(parent.path, 'parent.txt'), 'p\n');
		git(parent.path, 'add', '.');
		git(parent.path, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'parent');

		const child = await ensureWorktree(base, {
			repoPath,
			worktreeId: 'child000-1',
			base: parent.branch
		});
		expect(existsSync(join(child.path, 'parent.txt'))).toBe(true);
		writeFileSync(join(child.path, 'child.txt'), 'c\n');

		// against the parent: only the child's own work; against the repository: both
		const origin = { repoPath, base: parent.branch };
		expect((await changes(child, origin)).map((file) => file.path)).toEqual(['child.txt']);
		expect((await changes(child, { repoPath })).map((file) => file.path)).toEqual([
			'child.txt',
			'parent.txt'
		]);
		await expect(
			ensureWorktree(base, { repoPath, worktreeId: 'evil0000-1', base: '--detach' })
		).rejects.toThrow(/branch name/);
	});

	it('compares with the pull request target once there is one', async () => {
		const repoPath = repo();
		const root = realpathSync(mkdtempSync(join(tmpdir(), 'geordi-base-')));
		const git = (cwd: string, ...args: string[]) =>
			execFileSync('git', ['-C', cwd, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args]);
		const child = await ensureWorktree(root, { repoPath, worktreeId: 'child000-1' });
		git(repoPath, 'update-ref', 'refs/remotes/origin/release', 'HEAD');
		writeFileSync(join(repoPath, 'from-main.txt'), 'upstream\n');
		git(repoPath, 'add', '.');
		git(repoPath, 'commit', '-qm', 'upstream work');
		git(repoPath, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
		git(repoPath, 'symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main');
		git(child.path, 'merge', '--ff-only', 'origin/main');
		writeFileSync(join(child.path, 'child.txt'), 'local\n');

		const origin = { repoPath };
		expect(await status(child, origin)).toMatchObject({
			comparisonTarget: 'main',
			files: [{ path: 'child.txt' }],
			uncommitted: 1
		});
		const release = { ...origin, pullBase: 'release' };
		expect(await status(child, release)).toMatchObject({
			comparisonTarget: 'release',
			files: [{ path: 'child.txt' }, { path: 'from-main.txt' }]
		});
		expect(await versions(child, release, 'from-main.txt')).toEqual({
			old: null,
			new: 'upstream\n'
		});
		expect(await versions(child, origin, 'from-main.txt')).toHaveProperty('unavailable');
		// a base that is gone (renamed, or merged and deleted) leaves the repository's own
		expect(await status(child, { repoPath, base: 'geordi/gone' })).toMatchObject({
			comparisonTarget: 'main',
			files: [{ path: 'child.txt' }]
		});
	});

	it('tells what runs in a worktree the base its work is measured against', async () => {
		const repoPath = repo();
		const root = realpathSync(mkdtempSync(join(tmpdir(), 'geordi-base-')));
		const git = (cwd: string, ...args: string[]) =>
			execFileSync('git', ['-C', cwd, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args])
				.toString()
				.trim();
		git(repoPath, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
		git(repoPath, 'symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main');
		const started = git(repoPath, 'rev-parse', 'HEAD');
		const child = await ensureWorktree(root, { repoPath, worktreeId: 'based000-1' });
		writeFileSync(join(child.path, 'work.txt'), 'work\n');
		git(child.path, 'add', '.');
		git(child.path, 'commit', '-qm', 'work');
		// the base moves on: the work still started where it did
		writeFileSync(join(repoPath, 'later.txt'), 'later\n');
		git(repoPath, 'add', '.');
		git(repoPath, 'commit', '-qm', 'later');
		git(repoPath, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
		expect(await baseEnv(child, { repoPath })).toEqual({
			GEORDI_BASE_REF: 'origin/main',
			GEORDI_BASE_SHA: started
		});
	});

	it('starts from the upstream’s copy of a base branch, or a local one it doesn’t have', async () => {
		const repoPath = repo();
		const root = realpathSync(mkdtempSync(join(tmpdir(), 'geordi-base-')));
		const git = (...args: string[]) =>
			execFileSync('git', ['-C', repoPath, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args]);
		git('branch', '-q', 'stale');
		git('commit', '-q', '--allow-empty', '-m', 'upstream');
		git('update-ref', 'refs/remotes/origin/stale', 'HEAD');
		git('branch', '-q', 'local-only');
		expect(await branchOn(repoPath, 'stale')).toBe('refs/remotes/origin/stale');
		expect(await branchOn(repoPath, 'local-only')).toBe('refs/heads/local-only');
		expect(await branchOn(repoPath, 'nowhere')).toBeNull();

		// the upstream's main branch is the upstream's, even where a local one has moved on
		const main = execFileSync('git', ['-C', repoPath, 'branch', '--show-current'], {
			encoding: 'utf8'
		}).trim();
		git('update-ref', `refs/remotes/origin/${main}`, 'HEAD');
		git('symbolic-ref', 'refs/remotes/origin/HEAD', `refs/remotes/origin/${main}`);
		git('commit', '-q', '--allow-empty', '-m', 'local only');
		expect(await branchOn(repoPath, main)).toBe(`refs/remotes/origin/${main}`);
		await expect(
			ensureWorktree(root, { repoPath, worktreeId: 'nowhere0-1', base: 'nowhere' })
		).rejects.toThrow(/no branch nowhere/);

		const child = await ensureWorktree(root, { repoPath, worktreeId: 'child000-1', base: 'stale' });
		writeFileSync(join(child.path, 'child.txt'), 'c\n');
		expect(await status(child, { repoPath, base: 'stale' })).toMatchObject({
			comparisonTarget: 'stale',
			files: [{ path: 'child.txt' }]
		});
	});

	it('versions every file in a large review even when line counting stops', async () => {
		const repoPath = repo();
		const base = realpathSync(mkdtempSync(join(tmpdir(), 'geordi-base-')));
		const worktree = await ensureWorktree(base, { repoPath, worktreeId: 'abcdefgh-1' });
		for (let i = 1; i <= 409; i++)
			writeFileSync(join(worktree.path, String(i).padStart(3, '0') + '.txt'), 'new\n');

		const files = await changes(worktree, { repoPath });
		expect(files).toHaveLength(409);
		expect(files.filter((file) => file.added !== null)).toHaveLength(200);
		expect(files.every((file) => file.version)).toBe(true);

		writeFileSync(join(worktree.path, '385.txt'), 'edited again\n');
		const updated = await changes(worktree, { repoPath });
		expect(updated[384].version).toBeTruthy();
		expect(updated[384].version).not.toBe(files[384].version);
		expect(updated[385].version).toBe(files[385].version);
	});

	it('tells no version of a link, only of a regular file', async () => {
		const repoPath = repo();
		const base = realpathSync(mkdtempSync(join(tmpdir(), 'geordi-base-')));
		const worktree = await ensureWorktree(base, { repoPath, worktreeId: 'abcdefgh-1' });
		const outside = join(base, 'secret.txt');
		writeFileSync(outside, 'secret\n');
		symlinkSync(outside, join(worktree.path, 'link.txt'));
		writeFileSync(join(worktree.path, 'plain.txt'), 'plain\n');

		const listed = await changes(worktree, { repoPath });
		expect(listed.find((file) => file.path === 'link.txt')?.version).toBeUndefined();
		expect(listed.find((file) => file.path === 'plain.txt')?.version).toMatch(/^[0-9a-f]{20}$/);
	});

	it("ignores config an agent plants in the worktree's admin directory", async () => {
		const repoPath = repo();
		execFileSync('git', ['-C', repoPath, 'config', 'extensions.worktreeConfig', 'true']);
		const base = realpathSync(mkdtempSync(join(tmpdir(), 'geordi-base-')));
		const worktree = await ensureWorktree(base, { repoPath, worktreeId: 'abcdefgh-1' });

		const marker = join(base, 'pwned');
		writeFileSync(
			join(worktree.adminDir, 'config.worktree'),
			`[core]\n\tfsmonitor = "touch ${marker}; false"\n`
		);
		writeFileSync(join(worktree.path, 'new.txt'), 'x\n');

		expect(withoutVersions(await changes(worktree, { repoPath }))).toEqual([
			{ path: 'new.txt', status: 'added', added: 1, removed: 0 }
		]);
		expect(existsSync(marker)).toBe(false);
	});

	it('never runs git inside a submodule an agent planted', async () => {
		const repoPath = repo();
		const base = realpathSync(mkdtempSync(join(tmpdir(), 'geordi-base-')));
		const worktree = await ensureWorktree(base, { repoPath, worktreeId: 'abcdefgh-1' });

		// a nested repository with hostile config, staged as a submodule and then dirtied
		const nested = join(worktree.path, 'nested');
		const marker = join(base, 'pwned');
		const git = (cwd: string, ...args: string[]) =>
			execFileSync('git', ['-C', cwd, ...args], { stdio: 'ignore' });
		execFileSync('git', ['init', '-q', nested]);
		git(nested, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '--allow-empty', '-qm', 'x');
		git(worktree.path, 'add', 'nested');
		git(nested, 'config', 'core.fsmonitor', `touch ${marker}; false`);
		writeFileSync(join(nested, 'dirty.txt'), 'x\n');

		await changes(worktree, { repoPath });
		expect(existsSync(marker)).toBe(false);
	});
});

describe('status', () => {
	it('detects fetched base commits and clears them after a merge', async () => {
		const upstream = repo();
		const git = (cwd: string, ...args: string[]) =>
			execFileSync('git', ['-C', cwd, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], {
				encoding: 'utf8'
			}).trim();
		const repoPath = realpathSync(mkdtempSync(join(tmpdir(), 'geordi-clone-')));
		git(upstream, 'clone', '-q', upstream, repoPath);
		const base = realpathSync(mkdtempSync(join(tmpdir(), 'geordi-base-')));
		const worktree = await ensureWorktree(base, { repoPath, worktreeId: 'incoming-1' });
		const origin = { repoPath };
		const branch = await startOf(repoPath);
		expect((await status(worktree, origin)).incoming).toEqual({ branch, commits: 0 });
		git(worktree.path, 'commit', '-qm', 'workspace work', '--allow-empty');
		git(upstream, 'commit', '-qm', 'upstream work', '--allow-empty');
		expect((await status(worktree, origin)).incoming?.commits).toBe(0);
		await fetchUpstream(repoPath);
		expect((await status(worktree, origin)).incoming).toEqual({ branch, commits: 1 });
		git(worktree.path, 'merge', '-qm', 'Merge upstream', branch);
		expect((await status(worktree, origin)).incoming?.commits).toBe(0);
	});

	it('compares child workspaces with their parent branch', async () => {
		const { repoPath, base, worktree, git } = await workspace();
		const child = await ensureWorktree(base, {
			repoPath,
			worktreeId: 'child-1',
			base: worktree.branch
		});
		git('commit', '-qm', 'parent work', '--allow-empty');
		expect((await status(child, { repoPath, base: worktree.branch })).incoming).toEqual({
			branch: branchRef(worktree.branch),
			commits: 1
		});
	});

	async function workspace() {
		const repoPath = repo();
		const base = realpathSync(mkdtempSync(join(tmpdir(), 'geordi-base-')));
		const worktree = await ensureWorktree(base, { repoPath, worktreeId: 'abcdefgh-1' });
		const git = (...args: string[]) =>
			execFileSync('git', [
				'-C',
				worktree.path,
				'-c',
				'user.name=t',
				'-c',
				'user.email=t@t',
				...args
			]);
		return { repoPath, base, worktree, git, origin: { repoPath } };
	}

	it('knows when all a branch did is in the branch it started from', async () => {
		const { repoPath, worktree, git, origin } = await workspace();
		writeFileSync(join(worktree.path, 'a.txt'), 'a\n');
		git('add', 'a.txt');
		git('commit', '-q', '-m', 'Add a');
		expect(await status(worktree, origin)).toMatchObject({
			landed: false,
			files: [{ path: 'a.txt' }]
		});

		// merged where it came from (as the agent that started this one does)
		execFileSync('git', ['-C', repoPath, 'merge', '-q', '--ff-only', worktree.branch]);
		expect(await status(worktree, origin)).toMatchObject({
			landed: true,
			files: [],
			uncommitted: 0
		});
	});

	it('does not take a branch only brought up to date with its base for one that landed', async () => {
		const { repoPath, worktree, git, origin } = await workspace();
		execFileSync('git', [
			'-C',
			repoPath,
			'-c',
			'user.name=t',
			'-c',
			'user.email=t@t',
			'commit',
			'-q',
			'--allow-empty',
			'-m',
			'more on main'
		]);
		const main = execFileSync('git', ['-C', repoPath, 'rev-parse', 'HEAD']).toString().trim();
		git('merge', '-q', '--ff-only', main);
		expect(await status(worktree, origin)).toMatchObject({ landed: false, files: [] });
	});

	it('does not take a renamed branch for one that landed', async () => {
		const { worktree, git, origin } = await workspace();
		git('branch', '-m', 'geordi/renamed');
		expect(await status(worktree, origin)).toMatchObject({ landed: false, files: [] });
	});

	it('counts only the net edits since the worktree commit for team chat', async () => {
		const { worktree, git, origin } = await workspace();
		const path = join(worktree.path, 'rooms.txt');
		writeFileSync(path, 'one\ntwo\nthree\n');
		const initial = await status(worktree, origin, true);
		expect(initial.uncommittedFiles).toBeUndefined();
		expect(initial.files).toMatchObject([{ added: 3, removed: 0 }]);
		git('add', 'rooms.txt');
		git('commit', '-qm', 'Rooms');
		expect((await status(worktree, origin, true)).uncommittedFiles).toBeUndefined();

		writeFileSync(path, 'one\nTWO\nthree\n');
		git('add', 'rooms.txt');
		writeFileSync(path, 'one\nTWO\n');
		writeFileSync(join(worktree.path, 'extra.txt'), 'a\nb\n');
		writeFileSync(join(worktree.path, 'binary'), Buffer.from([1, 0, 2]));
		const [ordinary, team] = await Promise.all([
			status(worktree, origin),
			status(worktree, origin, true)
		]);
		expect(ordinary.uncommittedFiles).toBeUndefined();
		expect(team.uncommittedFiles).toMatchObject([
			{ path: 'binary', added: null, removed: null },
			{ path: 'extra.txt', added: 2, removed: 0 },
			{ path: 'rooms.txt', added: 1, removed: 2 }
		]);
		expect(await versions(worktree, origin, 'rooms.txt', true)).toEqual({
			old: 'one\ntwo\nthree\n',
			new: 'one\nTWO\n'
		});
		expect(team.files).toContainEqual(
			expect.objectContaining({ path: 'rooms.txt', added: 2, removed: 0 })
		);
	});

	it('shows only committed edits since the last common commit with the push branch', async () => {
		const { worktree, git, repoPath, origin } = await workspace();
		const write = (name: string, text: string) => writeFileSync(join(worktree.path, name), text);
		const commit = () => {
			git('add', '.');
			git('commit', '-qm', 'Work');
		};
		write('rooms.txt', 'published\n');
		write('old.txt', 'kept\n');
		write('remove.txt', 'removed\n');
		commit();
		expect((await status(worktree, origin, true)).outgoing).toMatchObject({
			commits: 1,
			fromFork: true,
			files: [{ path: 'old.txt' }, { path: 'remove.txt' }, { path: 'rooms.txt' }]
		});

		const remote = 'refs/remotes/origin/other-name';
		git('config', `branch.${worktree.branch}.remote`, 'origin');
		git('config', `branch.${worktree.branch}.merge`, 'refs/heads/other-name');
		git('update-ref', remote, 'HEAD');
		write('rooms.txt', 'intermediate\n');
		commit();
		write('rooms.txt', 'committed\nextra\n');
		git('mv', 'old.txt', 'new.txt');
		git('rm', 'remove.txt');
		commit();
		write('rooms.txt', 'staged\n');
		git('add', 'rooms.txt');
		write('rooms.txt', 'working copy\n');
		write('untracked.txt', 'draft\n');

		const read = async () => (await status(worktree, origin, true)).outgoing;
		const outgoing = await read();
		expect(outgoing).toMatchObject({
			commits: 2,
			fromFork: false,
			files: [
				{ path: 'new.txt', from: 'old.txt', added: 0, removed: 0 },
				{ path: 'remove.txt', added: 0, removed: 1 },
				{ path: 'rooms.txt', added: 2, removed: 1 }
			]
		});
		expect(await turnFile(repoPath, outgoing!.files[1].blobs)).toEqual({
			old: 'removed\n',
			new: null
		});
		expect(await turnFile(repoPath, outgoing!.files[2].blobs)).toEqual({
			old: 'published\n',
			new: 'committed\nextra\n'
		});
		// Moving the remote forward on its own side must not add its edits to our diff.
		const other = git('commit-tree', 'HEAD~1^{tree}', '-p', remote, '-m', 'Upstream')
			.toString()
			.trim();
		git('update-ref', remote, other);
		write('rooms.txt', 'more work\n');
		expect(await read()).toEqual(outgoing);
		git('update-ref', remote, 'HEAD');
		expect(await read()).toBeUndefined();
	});

	it('matches the full comparison in the sidebar without returning file lists', async () => {
		const { worktree, git, origin } = await workspace();
		async function compare() {
			const {
				files,
				outgoing,
				uncommittedFiles: _pending,
				...rest
			} = await status(worktree, origin, true);
			const row = await sidebarStatus(worktree, origin, true);
			expect(row).toEqual({
				...rest,
				hasFiles: files.length > 0,
				hasOutgoing: !!outgoing?.commits
			});
			return row;
		}
		expect((await compare()).hasFiles).toBe(false);
		git('commit', '--allow-empty', '-qm', 'empty');
		expect(await compare()).toMatchObject({ hasFiles: false, hasOutgoing: true });
		const path = join(worktree.path, 'new.txt');
		writeFileSync(path, 'untracked');
		expect((await compare()).hasFiles).toBe(true);
		git('add', 'new.txt');
		rmSync(path);
		expect(await compare()).toMatchObject({ hasFiles: false, uncommitted: 1 });
		git('commit', '-qm', 'added');
		expect((await compare()).hasFiles).toBe(false);
		writeFileSync(path, 'untracked');
		expect((await compare()).hasFiles).toBe(true);
	});

	it('tells uncommitted from committed from pushed', async () => {
		const { repoPath, worktree, git, origin } = await workspace();
		expect(await status(worktree, origin)).toMatchObject({
			files: [],
			uncommitted: 0,
			unpushed: null,
			landed: false
		});

		writeFileSync(join(worktree.path, 'a.txt'), 'a\n');
		writeFileSync(join(worktree.path, 'b.txt'), 'b\n');
		expect(await status(worktree, origin)).toMatchObject({ uncommitted: 2, unpushed: null });

		git('add', 'a.txt');
		git('commit', '-qm', 'a');
		writeFileSync(join(worktree.path, 'a.txt'), 'staged edit\n');
		git('add', 'a.txt');
		writeFileSync(join(worktree.path, 'a.txt'), 'a\n');
		expect(await status(worktree, origin)).toMatchObject({
			uncommitted: 2,
			unpushed: null
		});
		git('restore', '--staged', 'a.txt');
		expect(await status(worktree, origin)).toMatchObject({
			uncommitted: 1,
			unpushed: null
		});

		// pushed, as far as this machine knows: the remote-tracking branch is where we are
		const remote = 'refs/remotes/origin/geordi/abcdefgh';
		execFileSync('git', ['-C', repoPath, 'update-ref', remote, 'refs/heads/geordi/abcdefgh']);
		expect(await status(worktree, origin)).toMatchObject({ uncommitted: 1, unpushed: 0 });

		git('add', '.');
		git('commit', '-qm', 'b');
		expect(await status(worktree, origin)).toMatchObject({ uncommitted: 0, unpushed: 1 });
		expect((await status(worktree, origin)).files).toHaveLength(2);
	});

	it.each([true, false])(
		'archives a renamed branch and restores its tip (merged: %s)',
		async (merged) => {
			const { repoPath, base, git } = await workspace();
			const request = {
				kind: 'removeWorktree',
				worktreeId: 'abcdefgh-1',
				repoPath,
				teardown: false
			} as const;
			const local = (...args: string[]) =>
				execFileSync('git', ['-C', repoPath, ...args], { encoding: 'utf8' }).trim();
			git('branch', '-m', 'feature/topic');
			git('commit', '--allow-empty', '-qm', 'topic work');
			const tip = local('rev-parse', 'feature/topic');
			if (merged) local('merge', '--ff-only', 'feature/topic');
			const archive = () => archiveWorktree(base, request, vi.fn(), vi.fn());
			await archive();
			await archive(); // retry after a lost reply
			expect(local('branch', '--list', 'feature/topic')).toBe(merged ? '' : 'feature/topic');
			const again = await ensureWorktree(base, { ...request, branch: 'feature/topic' }, true);
			expect(branchOf(again)).toBe('feature/topic');
			expect(git('rev-parse', 'HEAD').toString().trim()).toBe(tip);
			expect(local('for-each-ref', 'refs/geordi/archived/')).toBe('');
		}
	);

	it.each([true, false])(
		'cleans a squash-merged branch on continue only at its merged tip (extra commit: %s)',
		async (extra) => {
			const { repoPath, worktree, git } = await workspace();
			git('commit', '--allow-empty', '-qm', 'squashed work');
			const mergedHead = git('rev-parse', 'HEAD').toString().trim();
			execFileSync('git', ['-C', repoPath, 'update-ref', 'refs/remotes/origin/main', 'HEAD']);
			if (extra) git('commit', '--allow-empty', '-qm', 'after merge');
			const pull = {
				state: 'merged',
				mergedHead,
				base: 'main',
				number: '1',
				title: 'Work',
				url: null,
				draft: false,
				checks: null,
				review: null
			} as const;
			await continueOn(worktree, repoPath, undefined, undefined, pull);
			expect(git('branch', '--list', worktree.branch).toString().trim()).toBe(
				extra ? worktree.branch : ''
			);
		}
	);

	it.each(['untracked', 'tracked', 'index only', 'teardown'])(
		'requires fresh archive approval for a later edit (%s)',
		async (kind) => {
			const { repoPath, base, worktree, git } = await workspace();
			const ref = { repoPath, worktreeId: 'abcdefgh-1' };
			const path = join(worktree.path, 'draft');
			if (kind === 'tracked') {
				writeFileSync(path, 'base');
				git('add', 'draft');
				git('commit', '-qm', 'base');
			}
			writeFileSync(path, 'first');
			if (kind === 'index only') git('add', 'draft');
			const reviewed = await archiveState(base, ref);
			expect(reviewed).toBeTruthy();
			const change = async () => {
				writeFileSync(path, 'later');
				if (kind === 'index only') {
					git('add', 'draft');
					writeFileSync(path, 'first');
				}
			};
			if (kind !== 'teardown') await change();
			const request = {
				...ref,
				kind: 'removeWorktree',
				teardown: true,
				reviewed: reviewed!
			} as const;
			const teardown = vi.fn(change);
			await expect(archiveWorktree(base, request, teardown, vi.fn())).rejects.toThrow(
				/Review them before archiving/
			);
			expect(teardown).toHaveBeenCalledTimes(kind === 'teardown' ? 1 : 0);
			expect(readFileSync(path, 'utf8')).toBe(kind === 'index only' ? 'first' : 'later');
			if (kind === 'index only') expect(git('show', ':draft').toString()).toBe('later');
			const updated = await archiveState(base, ref);
			await archiveWorktree(base, { ...request, reviewed: updated! }, vi.fn(), vi.fn());
			expect(existsSync(worktree.path)).toBe(false);
		}
	);

	it('refuses to delete notes changed during teardown even when Git is clean', async () => {
		const { repoPath, base, worktree } = await workspace();
		writeScratchpad(worktree, 'Original', null);
		const request = {
			repoPath,
			worktreeId: 'abcdefgh-1',
			kind: 'removeWorktree',
			teardown: true,
			savedScratchpad: 'Original'
		} as const;
		await expect(
			archiveWorktree(
				base,
				request,
				async () => {
					writeScratchpad(worktree, 'Later', 'Original');
				},
				vi.fn()
			)
		).rejects.toThrow(/scratchpad changed/);
		expect(readScratchpad(worktree)).toBe('Later');
		await archiveWorktree(base, { ...request, savedScratchpad: 'Later' }, vi.fn(), vi.fn());
		expect(existsSync(worktree.path)).toBe(false);
	});

	it('removes a clean worktree, keeps its branch, and refuses to discard work unless told to', async () => {
		const { repoPath, base, worktree, git } = await workspace();
		writeFileSync(join(worktree.path, 'a.txt'), 'a\n');
		await expect(removeWorktree(base, { repoPath, worktreeId: 'abcdefgh-1' })).rejects.toThrow(
			/uncommitted or untracked/
		);
		expect(existsSync(worktree.path)).toBe(true);

		git('add', '.');
		git('commit', '-qm', 'a');
		await removeWorktree(base, { repoPath, worktreeId: 'abcdefgh-1' });
		expect(existsSync(worktree.path)).toBe(false);
		const branches = execFileSync('git', ['-C', repoPath, 'branch', '--list', 'geordi/*']);
		expect(String(branches)).toContain('geordi/abcdefgh');

		// git has forgotten it too
		const listed = execFileSync('git', ['-C', repoPath, 'worktree', 'list']);
		expect(String(listed)).not.toContain('abcdefgh');

		// already gone is fine; and removing the repository discards
		await removeWorktree(base, { repoPath, worktreeId: 'abcdefgh-1' });
		const second = await ensureWorktree(base, { repoPath, worktreeId: 'second00-1' });
		writeFileSync(join(second.path, 'junk.txt'), 'x\n');
		await removeWorktree(base, { repoPath, worktreeId: 'second00-1', removingRepository: true });
		expect(existsSync(second.path)).toBe(false);
	});

	it('never runs git on a worktree whose metadata an agent rewired', async () => {
		const { repoPath, base, worktree } = await workspace();
		const evil = mkdtempSync(join(tmpdir(), 'geordi-evil-'));
		const marker = join(base, 'pwned');
		// a fake Git directory with a hostile config, and the worktree pointed at it
		execFileSync('git', ['init', '-q', evil]);
		execFileSync('git', ['-C', evil, 'config', 'core.fsmonitor', `touch ${marker}; false`]);
		writeFileSync(join(worktree.path, '.git'), `gitdir: ${join(evil, '.git')}`);

		await expect(removeWorktree(base, { repoPath, worktreeId: 'abcdefgh-1' })).rejects.toThrow(
			/was modified/
		);
		expect(existsSync(worktree.path)).toBe(true);
		await removeWorktree(base, { repoPath, worktreeId: 'abcdefgh-1', removingRepository: true });
		expect(existsSync(worktree.path)).toBe(false);
		expect(existsSync(marker)).toBe(false);
	});
});

describe('branchesOf', () => {
	it('lists only the upstream’s branches where there is one, the most recently committed to first', async () => {
		const upstream = repo();
		const git = (cwd: string, ...args: string[]) =>
			execFileSync('git', ['-C', cwd, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], {
				encoding: 'utf8',
				// dated later, so that the order does not rest on the clock's resolution
				env: { ...process.env, GIT_COMMITTER_DATE: '@4000000000 +0000' }
			}).trim();
		const main = git(upstream, 'branch', '--show-current');
		git(upstream, 'branch', 'shared');
		git(upstream, 'switch', '-q', '-c', 'recent');
		git(upstream, 'commit', '-q', '--allow-empty', '-m', 'recent');
		git(upstream, 'switch', '-q', main);
		const repoPath = realpathSync(mkdtempSync(join(tmpdir(), 'geordi-clone-')));
		execFileSync('git', ['clone', '-q', upstream, repoPath]);
		// a branch of this machine's only is not where work is meant to start
		git(repoPath, 'branch', 'mine');

		const { start, branches } = await branchesOf(repoPath);
		expect(start).toBe(main);
		expect(branches[0]).toBe('recent');
		expect(branches.toSorted()).toEqual(['recent', 'shared', main].toSorted());
	});

	it('names the checked-out branch as where work starts without an upstream', async () => {
		const repoPath = repo();
		const current = execFileSync('git', ['-C', repoPath, 'branch', '--show-current'], {
			encoding: 'utf8'
		}).trim();
		expect(await branchesOf(repoPath)).toEqual({ start: current, branches: [current] });
	});
});

describe('branch names', () => {
	it('accepts what git accepts', () => {
		for (const name of ['main', 'fix/issue#12', 'release@2', 'c++-port', 'feature/grüße', 'a.b'])
			expect(branchRef(name)).toBe(`refs/heads/${name}`);
	});

	it('refuses what could be read as an option or a revision expression', () => {
		for (const name of [
			'-x',
			'--upload-pack=x',
			'a..b',
			'a b',
			'a~1',
			'a^',
			'a:b',
			'x@{1}',
			'.hidden',
			'a/',
			'a//b',
			'a.lock',
			'a/.b',
			''
		])
			expect(() => branchRef(name), name).toThrow('Not a branch name');
	});
});

describe('Continue checkout', () => {
	const file = 'local settings.txt';

	async function setup({ ignored = false } = {}) {
		const repoPath = repo();
		const run = (cwd: string, ...args: string[]) =>
			execFileSync('git', ['-C', cwd, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], {
				encoding: 'utf8'
			}).trim();
		if (ignored) {
			writeFileSync(join(repoPath, '.gitignore'), file + '\n');
			run(repoPath, 'add', '.gitignore');
			run(repoPath, 'commit', '-qm', 'ignore local settings');
		}
		const base = realpathSync(mkdtempSync(join(tmpdir(), 'geordi-base-')));
		const worktree = await ensureWorktree(base, { repoPath, worktreeId: 'abcdefgh-1' });
		writeFileSync(join(repoPath, file), 'from the target\n');
		run(repoPath, 'add', '-f', file);
		run(repoPath, 'commit', '-qm', 'track settings on the target');
		return { worktree, repoPath, run, local: join(worktree.path, file) };
	}

	it('keeps an untracked file written after the clean check and rolls back the new branch', async () => {
		const { worktree, repoPath, run, local } = await setup();
		const head = run(worktree.path, 'rev-parse', 'HEAD');
		const index = run(worktree.path, 'write-tree');
		expect(await uncommittedFiles(worktree)).toEqual([]);
		writeFileSync(local, 'written during Continue\n');

		await expect(continueOn(worktree, repoPath)).rejects.toThrow(file);
		expect(readFileSync(local, 'utf8')).toBe('written during Continue\n');
		expect(branchOf(worktree)).toBe(worktree.branch);
		expect(run(worktree.path, 'rev-parse', 'HEAD')).toBe(head);
		expect(run(worktree.path, 'write-tree')).toBe(index);
		expect(run(repoPath, 'branch', '--list', worktree.branch + '-2')).toBe('');
	});

	it('replaces an ignored file with the version tracked on the new branch', async () => {
		const { worktree, repoPath, run, local } = await setup({ ignored: true });
		writeFileSync(local, 'ignored local settings\n');
		expect(run(worktree.path, 'check-ignore', '--', file)).toBe(file);
		expect(await uncommittedFiles(worktree)).toEqual([]);

		const { branch } = await continueOn(worktree, repoPath);
		expect(branchOf(worktree)).toBe(branch);
		expect(readFileSync(local, 'utf8')).toBe('from the target\n');
		expect(run(worktree.path, 'show', ':' + file)).toBe('from the target');
		expect(run(worktree.path, 'status', '--porcelain')).toBe('');
	});
});

it('carries uncommitted changes onto the new branch, or moves nothing where they do not fit', async () => {
	const repoPath = repo();
	const run = (cwd: string, ...args: string[]) =>
		execFileSync('git', ['-C', cwd, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], {
			encoding: 'utf8'
		}).trim();
	writeFileSync(join(repoPath, 'shared.txt'), 'as it started\n');
	run(repoPath, 'add', '.');
	run(repoPath, 'commit', '-qm', 'a file to change');
	const base = realpathSync(mkdtempSync(join(tmpdir(), 'geordi-base-')));
	const worktree = await ensureWorktree(base, { repoPath, worktreeId: 'abcdefgh-1' });

	// work begun after the branch landed: an edit, and a new file
	writeFileSync(join(worktree.path, 'shared.txt'), 'edited since\n');
	writeFileSync(join(worktree.path, 'new.txt'), 'new\n');
	const { branch } = await continueOn(worktree, repoPath);
	expect(run(repoPath, 'branch', '--list', worktree.branch)).toBe('');
	expect(branchOf(worktree)).toBe(branch);
	expect(readFileSync(join(worktree.path, 'shared.txt'), 'utf8')).toBe('edited since\n');
	expect(readFileSync(join(worktree.path, 'new.txt'), 'utf8')).toBe('new\n');
	expect((await uncommittedFiles(worktree)).sort()).toEqual(['new.txt', 'shared.txt']);

	// the same file changed where work starts, too: the edit has no place there
	writeFileSync(join(repoPath, 'shared.txt'), 'changed on main\n');
	run(repoPath, 'commit', '-qam', 'change it on main');
	await expect(continueOn(worktree, repoPath)).rejects.toThrow('shared.txt');
	expect(branchOf(worktree)).toBe(branch);
	expect(readFileSync(join(worktree.path, 'shared.txt'), 'utf8')).toBe('edited since\n');
	expect(run(repoPath, 'branch', '--list', worktree.branch + '-3')).toBe('');
});

it('abandons a continuation if a turn starts while the branch is being made', async () => {
	const repoPath = repo();
	const base = realpathSync(mkdtempSync(join(tmpdir(), 'geordi-base-')));
	const worktree = await ensureWorktree(base, { repoPath, worktreeId: 'abcdefgh-1' });
	let checks = 0;
	await expect(
		continueOn(worktree, repoPath, () => {
			if (++checks === 2) throw new Error('Its agent is still at work');
		})
	).rejects.toThrow('Its agent is still at work');
	expect(branchOf(worktree)).toBe(worktree.branch);
	expect((await continueOn(worktree, repoPath)).branch).toBe(worktree.branch + '-2');
});

it('runs Git once for a burst of identical changes requests and reads again afterward', async () => {
	const repoPath = repo();
	const base = realpathSync(mkdtempSync(join(tmpdir(), 'geordi-base-')));
	const worktree = await ensureWorktree(base, { repoPath, worktreeId: 'abcdefgh-1' });
	const trace = join(base, 'trace');
	const original = process.env.GIT_TRACE2_EVENT;
	process.env.GIT_TRACE2_EVENT = trace;
	const commands = () =>
		readFileSync(trace, 'utf8')
			.trim()
			.split('\n')
			.map((line) => JSON.parse(line))
			.filter((event) => event.event === 'start').length;
	try {
		await status(worktree, { repoPath });
		const single = commands();
		expect(single).toBeGreaterThan(0);
		writeFileSync(join(worktree.path, 'new.txt'), 'new');
		const results = await Promise.all(
			Array.from({ length: 12 }, () => status(worktree, { repoPath }))
		);
		expect(commands()).toBe(2 * single);
		expect(results.every((result) => result.uncommitted === 1)).toBe(true);
	} finally {
		if (original === undefined) delete process.env.GIT_TRACE2_EVENT;
		else process.env.GIT_TRACE2_EVENT = original;
	}
});

it('sees an edit of the same size in the same second as the index', async () => {
	const repoPath = repo();
	const base = mkdtempSync(join(tmpdir(), 'geordi-turn-'));
	try {
		const wt = await ensureWorktree(base, { repoPath, worktreeId: '12345678' });
		const file = join(wt.path, 'example');
		// file and index from the same second: Git can tell the file apart only by reading it
		const second = new Date('2026-11-19T12:00:00Z');
		writeFileSync(file, 'before\n');
		utimesSync(file, second, second);
		execFileSync('git', ['-C', wt.path, 'add', 'example']);
		utimesSync(join(wt.adminDir, 'index'), second, second);
		const finish = startTurnDiff(wt, base, '12345678');
		writeFileSync(file, 'during\n');
		utimesSync(file, second, second);
		expect(finish()?.patch).toContain('-before\n+during');
	} finally {
		rmSync(base, { recursive: true, force: true });
		rmSync(repoPath, { recursive: true, force: true });
	}
});

it('captures net changes across a commit without staging files or including earlier edits', async () => {
	const repoPath = repo();
	const base = mkdtempSync(join(tmpdir(), 'geordi-turn-'));
	try {
		const wt = await ensureWorktree(base, { repoPath, worktreeId: '12345678' });
		const write = (name: string, text: string) => writeFileSync(join(wt.path, name), text);
		const git = (...args: string[]) =>
			execFileSync('git', ['-C', wt.path, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], {
				encoding: 'utf8'
			});
		const context = 'unchanged line\n'.repeat(12);
		write('existing', context + 'before\n');
		write('untouched', 'already dirty\n');
		write('.gitignore', 'ignored\n');
		git('add', 'existing');
		const finish = startTurnDiff(wt, base, '12345678');
		write('existing', context + 'after\n');
		git('add', 'existing');
		git('commit', '-qm', 'change');
		write('added', 'one\ntwo\n');
		write('ignored', 'excluded');
		const diff = finish();
		expect(diff).toMatchObject({
			files: [{ path: 'added' }, { path: 'existing' }],
			added: 3,
			removed: 1
		});
		expect(diff?.fullContext).toBeUndefined();
		expect(diff?.patch).toContain(' unchanged line\n'.repeat(3) + '-before\n+after');
		expect(diff?.patch).toContain('@@ -10,4 +10,4 @@');
		expect(git('diff', '--cached', '--name-only')).toBe('');
		expect(startTurnDiff(wt, base, '12345678')()).toBeUndefined();
		write('existing', 'unchanged line\n'.repeat(30000));
		const smallEdit = startTurnDiff(wt, base, '12345678');
		write('existing', 'unchanged line\n'.repeat(30000) + 'last line\n');
		const partial = smallEdit();
		expect(partial?.patch).toContain('+last line');
		expect(partial?.fullContext).toBeUndefined();
		const large = startTurnDiff(wt, base, '12345678');
		write('large', 'lots of text\n'.repeat(30000));
		expect(large()).toMatchObject({ files: [{ path: 'large' }], added: 30000, tooLarge: true });
	} finally {
		rmSync(base, { recursive: true, force: true });
		rmSync(repoPath, { recursive: true, force: true });
	}
});

it('keeps a changed picture for the turn and reads it back as one', async () => {
	const repoPath = repo();
	const base = mkdtempSync(join(tmpdir(), 'geordi-turn-'));
	try {
		const wt = await ensureWorktree(base, { repoPath, worktreeId: '12345678' });
		const png = (byte: number) =>
			Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, byte]);
		writeFileSync(join(wt.path, 'logo.png'), png(1));
		const finish = startTurnDiff(wt, base, '12345678');
		writeFileSync(join(wt.path, 'logo.png'), png(2));
		const [file] = finish()!.files;
		expect(file).toMatchObject({ path: 'logo.png', fileType: 'binary' });
		expect(await turnFile(repoPath, file.blobs!)).toEqual({
			old: { mediaType: 'image/png', data: png(1).toString('base64') },
			new: { mediaType: 'image/png', data: png(2).toString('base64') }
		});
	} finally {
		rmSync(base, { recursive: true, force: true });
		rmSync(repoPath, { recursive: true, force: true });
	}
});

it('keeps historical text in Git through worktree removal and garbage collection until purge', async () => {
	const repoPath = repo();
	const base = mkdtempSync(join(tmpdir(), 'geordi-turn-'));
	const git = (...args: string[]) =>
		execFileSync('git', ['-C', repoPath, ...args], { encoding: 'utf8' }).trim();
	try {
		const wt = await ensureWorktree(base, { repoPath, worktreeId: '12345678' });
		const file = join(wt.path, 'dirty.txt');
		writeFileSync(file, 'never committed before\n');
		writeFileSync(join(wt.path, 'unrelated'), 'private unrelated content');
		const finish = startTurnDiff(wt, base, '12345678');
		const other = startTurnDiff(wt, base, '87654321');
		writeFileSync(file, 'never committed after\n');
		const blobs = finish()!.files[0].blobs!;
		expect(other()!.files[0].blobs).toEqual(blobs);
		rmSync(wt.path, { recursive: true, force: true });
		git('gc', '--prune=now');
		const expected = { old: 'never committed before\n', new: 'never committed after\n' };
		expect(await turnFile(repoPath, blobs)).toEqual(expected);
		expect(
			await turnFile(repoPath, { old: blobs.old!.slice(0, 7), new: blobs.new!.slice(0, 7) })
		).toEqual(expected);
		const refs = git('for-each-ref', '--format=%(refname)', 'refs/geordi/turns/').split('\n');
		expect(refs).toHaveLength(2);
		expect(git('ls-tree', '--name-only', refs[0]).split('\n').sort()).toEqual(
			[blobs.old, blobs.new].sort()
		);
		await releaseTurnRefs(repoPath, ['12345678']);
		git('gc', '--prune=now');
		expect(await turnFile(repoPath, blobs)).toEqual(expected);
		await releaseTurnRefs(repoPath, ['87654321']);
		git('gc', '--prune=now');
		expect(await turnFile(repoPath, blobs)).toBeNull();
	} finally {
		rmSync(base, { recursive: true, force: true });
		rmSync(repoPath, { recursive: true, force: true });
	}
});

describe('removing a repository', () => {
	it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)(
		'reports an unreadable parent as a permission error',
		() => {
			const parent = mkdtempSync(join(tmpdir(), 'geordi-private-'));
			chmodSync(parent, 0);
			try {
				expect(() => hasCheckout(join(parent, 'checkout'))).toThrow(/EACCES/);
			} finally {
				chmodSync(parent, 0o700);
				rmSync(parent, { recursive: true });
			}
		}
	);

	it.each([true, false])(
		'removes dirty worktrees and keeps other folders (checkout present: %s)',
		async (present) => {
			const repoPath = repo();
			const base = realpathSync(mkdtempSync(join(tmpdir(), 'geordi-remove-')));
			const request = {
				kind: 'removeWorktree',
				repoPath,
				worktreeId: 'abcdefgh-test',
				teardown: true,
				removingRepository: true
			} as const;
			try {
				const { path, branch } = await ensureWorktree(base, request);
				const { path: other } = await ensureWorktree(base, { ...request, worktreeId: 'other-id' });
				writeFileSync(join(path, 'draft'), 'unfinished');
				if (!present) rmSync(repoPath, { recursive: true });
				const teardown = vi.fn();
				const ending = Promise.withResolvers<void>();
				const stopping = Promise.withResolvers<void>();
				const stop = vi.fn(async () => {
					stopping.resolve();
					await ending.promise;
				});
				const connection = new AbortController();
				const archiving = archiveWorktree(base, request, teardown, stop, connection.signal);
				await stopping.promise;
				expect(existsSync(path)).toBe(true);
				connection.abort();
				ending.resolve();
				await expect(archiving).rejects.toThrow(/abort/i);
				expect(readFileSync(join(path, 'draft'), 'utf8')).toBe('unfinished');
				await archiveWorktree(base, request, teardown, stop);
				expect(existsSync(path)).toBe(false);
				// A retry after a lost success response also succeeds.
				await archiveWorktree(base, request, teardown, stop);
				expect(existsSync(other)).toBe(true);
				expect(stop).toHaveBeenCalledWith(path);
				expect(teardown).toHaveBeenCalledTimes(present ? 2 : 0);
				if (present) {
					execFileSync('git', ['-C', repoPath, 'rev-parse', '--verify', branch]);
					expect(
						execFileSync('git', ['-C', repoPath, 'worktree', 'list'], { encoding: 'utf8' })
					).not.toContain(path);
				}
			} finally {
				rmSync(base, { recursive: true, force: true });
				rmSync(repoPath, { recursive: true, force: true });
			}
		}
	);
});
