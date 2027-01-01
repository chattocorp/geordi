import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { describe, expect, it, vi } from 'vitest';
import { status, versions } from './changes.ts';
import { concerns, createWatches, route, type Member } from './watch.ts';
import { ensureContext, ensureWorktree, locateWorktree } from './worktree.ts';

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function setup() {
	const repoPath = realpathSync(mkdtempSync(join(tmpdir(), 'geordi-watch-')));
	const git = (cwd: string, ...args: string[]) =>
		execFileSync('git', ['-C', cwd, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args]);
	git(repoPath, 'init', '-q');
	git(repoPath, 'commit', '-q', '--allow-empty', '-m', 'init');
	const base = realpathSync(mkdtempSync(join(tmpdir(), 'geordi-base-')));
	const ref = { worktreeId: 'abcdefgh-1', repoPath, worktreeParent: 'repo-2' };

	const seen: string[] = [];
	const watches = createWatches(
		(ref) => locateWorktree(base, ref),
		(id) => seen.push(id)
	);
	return { base, ref, git, seen, watches };
}

describe('watching workspaces', () => {
	it('refreshes only open sibling checkouts after approving a command', () => {
		const seen: string[] = [];
		const watches = createWatches(
			async () => {
				throw new Error('No files needed');
			},
			(id) => seen.push(id)
		);
		const ref = { repoPath: '/site', worktreeId: 'first' };
		watches.set([ref, { ...ref, worktreeId: 'second' }, { repoPath: '/docs', worktreeId: 'docs' }]);
		watches.set([{ ...ref, worktreeId: 'idle' }], 'background');
		watches.approvalsChanged(ref);
		expect(seen).toEqual(['first', 'second']);
		watches.stop();
	});

	it('refreshes a watched worktree when its pull target changes', () => {
		const { ref, watches, seen } = setup();
		watches.set([ref, { ...ref, worktreeId: 'other' }]);
		watches.targetChanged(ref.worktreeId);
		watches.targetChanged('unwatched');
		expect(seen).toEqual([ref.worktreeId]);
		watches.stop();
	});

	it('keeps watching the Git state of a worktree in the background once nobody has it open', async () => {
		const { base, ref, git, seen, watches } = setup();
		const worktree = await ensureWorktree(base, ref);
		// Let the checkout's filesystem notifications settle before observing this write.
		await wait(300);
		watches.set([ref], 'background');
		watches.set([ref]);
		watches.set([]);
		await wait(100); // let the watchers start

		// files alone are for whoever has it open; commits are for everyone
		writeFileSync(join(worktree.path, 'a.txt'), 'one\n');
		await wait(600);
		expect(seen).toEqual([]);
		git(worktree.path, 'add', '.');
		git(worktree.path, 'commit', '-qm', 'work');
		await wait(600);
		expect(seen.length).toBeGreaterThan(0);

		const before = seen.length;
		watches.set([], 'background');
		git(worktree.path, 'commit', '-qm', 'more', '--allow-empty');
		await wait(600);
		expect(seen).toHaveLength(before);
		watches.stop();
	});

	it('ignores in the background what happens to other worktrees’ branches', async () => {
		const { base, ref, git, seen, watches } = setup();
		const worktree = await ensureWorktree(base, ref);
		const other = await ensureWorktree(base, { ...ref, worktreeId: 'otherxyz-1' });
		watches.set([ref], 'background');
		await wait(100); // let the watchers start

		git(other.path, 'commit', '-qm', 'elsewhere', '--allow-empty');
		git(ref.repoPath, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
		await wait(600);
		expect(seen).toEqual([]);

		// its own branch pushed: the remote-tracking branch moves
		git(ref.repoPath, 'update-ref', `refs/remotes/origin/${worktree.branch}`, 'HEAD');
		await wait(600);
		expect(seen).toEqual([ref.worktreeId]);
		watches.stop();
	});

	it('reports a burst of file changes once, and commits too', async () => {
		const { base, ref, git, seen, watches } = setup();
		const worktree = await ensureWorktree(base, ref);
		watches.set([ref]);
		await wait(100); // let the watchers start

		writeFileSync(join(worktree.path, 'a.txt'), 'one\n');
		writeFileSync(join(worktree.path, 'b.txt'), 'two\n');
		await wait(600);
		expect(seen).toEqual([ref.worktreeId]);

		git(worktree.path, 'add', '.');
		git(worktree.path, 'commit', '-qm', 'work');
		await wait(600);
		expect(seen.length).toBeGreaterThan(1);

		watches.stop();
	});

	it('reports what is written to the ignored scratch folder of every open worktree', async () => {
		const { base, ref, seen, watches } = setup();
		const teammate = { ...ref, worktreeId: 'teammate-1' };
		const trees = [await ensureWorktree(base, ref), await ensureWorktree(base, teammate)];
		for (const { path } of trees) ensureContext(path);
		await wait(300);
		watches.set([ref, teammate]);
		await wait(600);
		seen.length = 0;

		// told of when it comes: macOS can be late with it
		const reported = (id: string) =>
			vi.waitFor(() => expect(seen).toContain(id), { timeout: 15_000, interval: 50 });
		mkdirSync(join(trees[1].path, '.context/shots'));
		writeFileSync(join(trees[1].path, '.context/shots/a.png'), 'one');
		await reported(teammate.worktreeId);
		writeFileSync(join(trees[0].path, '.context/plan.md'), 'one');
		await reported(ref.worktreeId);
		watches.stop();
	}, 40_000);

	it('is not set off by looking at the changes', async () => {
		const { base, ref, seen, watches } = setup();
		const worktree = await ensureWorktree(base, ref);
		writeFileSync(join(worktree.path, 'a.txt'), 'one\n');
		await wait(300); // let that write pass before we start watching
		watches.set([ref]);
		await wait(600);
		seen.length = 0;

		expect(await status(worktree, ref)).toMatchObject({ uncommitted: 1 });
		expect(await versions(worktree, ref, 'a.txt')).toEqual({ old: null, new: 'one\n' });
		await wait(600);
		expect(seen).toEqual([]);

		watches.stop();
	});

	it('stops watching workspaces nobody looks at, and picks up worktrees created later', async () => {
		const { base, ref, seen, watches } = setup();
		watches.set([ref]); // no worktree yet
		const worktree = await ensureWorktree(base, ref);
		watches.restart(ref.worktreeId);
		await wait(100);
		writeFileSync(join(worktree.path, 'a.txt'), 'one\n');
		await wait(600);
		expect(seen).toHaveLength(1);

		watches.set([]);
		writeFileSync(join(worktree.path, 'b.txt'), 'two\n');
		await wait(600);
		expect(seen).toHaveLength(1);
	});

	it('watches a worktree that was removed and came back', async () => {
		const { base, ref, seen, watches } = setup();
		const { path } = await ensureWorktree(base, ref);
		watches.set([ref]);
		rmSync(path, { recursive: true });
		await wait(600);

		await ensureWorktree(base, ref); // from its branch
		watches.restart(ref.worktreeId);
		await wait(600);
		seen.length = 0;
		writeFileSync(join(path, 'a.txt'), 'one\n');
		await wait(600);
		expect(seen).toHaveLength(1);
		watches.stop();
	});

	it('opens and lets go of worktrees without holding up the main thread', async () => {
		const { base, ref, watches } = setup();
		const refs = Array.from({ length: 12 }, (_, index) => ({
			...ref,
			worktreeId: `stall${String(index).padStart(3, '0')}-1`
		}));
		for (const each of refs) await ensureWorktree(base, each);
		watches.set(refs, 'background');
		await wait(300);

		const delay = monitorEventLoopDelay({ resolution: 10 });
		delay.enable();
		for (const each of refs) {
			watches.set([each]); // what switching workspaces does
			await wait(20);
		}
		watches.set([]);
		await wait(100);
		delay.disable();
		// Node's own watchers on macOS held it up for a tenth of a second or more per change
		expect(delay.max / 1e6).toBeLessThan(80);
		watches.stop();
	});

	it('knows which refs are a worktree’s own', async () => {
		const { base, ref } = setup();
		const worktree = await ensureWorktree(base, ref);
		const branch = worktree.branch;
		expect(concerns(worktree, `heads/${branch}`)).toBe(true);
		expect(concerns(worktree, `remotes/origin/${branch}`)).toBe(true);
		expect(concerns(worktree, 'heads/main')).toBe(false);
		expect(concerns(worktree, `remotes/origin/x/${branch}`)).toBe(false);
		expect(concerns(worktree, `tags/${branch}`)).toBe(false);
	});

	it('routes what changes in a repository’s Git directory to the worktrees it concerns', async () => {
		const { base, ref } = setup();
		const mine = await ensureWorktree(base, ref);
		const other = await ensureWorktree(base, { ...ref, worktreeId: 'otherxyz-1' });
		const member = (worktree: typeof mine, files: boolean) => {
			const told: string[] = [];
			const entry: Member = {
				worktree,
				admin: `worktrees/${worktree.adminDir.split('/').pop()}`,
				files,
				report: (all = false) => told.push(all ? 'report:all' : 'report'),
				names: (_path, staged = false) => told.push(staged ? 'names:staged' : 'names')
			};
			return { entry, told };
		};
		const open = member(mine, true);
		const background = member(other, false);
		const tell = (name: string) => {
			open.told.length = background.told.length = 0;
			route([open.entry, background.entry], name);
			return [open.told, background.told];
		};

		expect(tell(`${background.entry.admin}/HEAD`)).toEqual([[], ['report']]);
		expect(tell(`${open.entry.admin}/index`)).toEqual([['names:staged', 'report'], []]);
		expect(tell(`${open.entry.admin}/index.lock`)).toEqual([[], []]);
		expect(tell(open.entry.admin)).toEqual([['report:all'], []]);
		// branches: its own for one in the background, all of them for one that is open
		expect(tell(`refs/heads/${other.branch}`)).toEqual([['report'], ['report']]);
		expect(tell(`refs/remotes/origin/${other.branch}`)).toEqual([['report'], ['report']]);
		expect(tell('refs/heads/main')).toEqual([['report'], []]);
		expect(tell('packed-refs')).toEqual([['report'], ['report']]);
		expect(tell('config')).toEqual([['report:all'], []]);
		expect(tell('FETCH_HEAD')).toEqual([['report'], []]);
		expect(tell('info/exclude')).toEqual([['report:all'], []]);
		background.entry.includeLinked = true;
		expect(tell('worktrees/side/gitdir')).toEqual([[], ['report']]);
		expect(tell('worktrees/side/HEAD')).toEqual([[], ['report']]);
		expect(tell('worktrees/side/index')).toEqual([[], []]);
		expect(tell('worktrees/side')).toEqual([[], ['report']]);
	});
});
