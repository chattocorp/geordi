import { repositoryScan } from './scan.ts';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { knownPull, rememberPull, reviewMerge, upstreamBranch } from './upstream.ts';
import { ensureWorktree } from './worktree.ts';

describe('upstream', () => {
	async function workspace(remote?: string, worktreeId = 'abcdefgh-1') {
		const repoPath = realpathSync(mkdtempSync(join(tmpdir(), 'geordi-up-')));
		const git = (...args: string[]) => execFileSync('git', ['-C', repoPath, ...args]);
		git('init', '-q');
		git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '--allow-empty', '-m', 'init');
		if (remote) git('remote', 'add', 'origin', remote);
		const base = realpathSync(mkdtempSync(join(tmpdir(), 'geordi-base-')));
		const worktree = await ensureWorktree(base, { repoPath, worktreeId });
		return { worktree, ref: { repoPath, worktreeId } };
	}

	it('says where the branch of a worktree belongs upstream, as Git has it here', async () => {
		const local = await workspace();
		expect(await upstreamBranch(local.worktree, local.ref.repoPath)).toBeNull();

		const remote = 'git@github.com:acme/widgets.git';
		const { worktree, ref } = await workspace(remote);
		const git = (...args: string[]) =>
			execFileSync('git', ['-C', ref.repoPath, ...args], { encoding: 'utf8' }).trim();
		const unpushed = {
			remote,
			local: 'geordi/abcdefgh',
			branch: 'geordi/abcdefgh',
			sha: null,
			tracked: false,
			defaultBranch: null
		};
		expect(await upstreamBranch(worktree, ref.repoPath)).toEqual(unpushed);

		const first = repositoryScan(ref.repoPath, 'first');
		expect(repositoryScan(ref.repoPath, 'first')).toBe(first);
		const snapshot = await first;
		expect(snapshot).toBeDefined();
		expect(await upstreamBranch(worktree, ref.repoPath, snapshot)).toEqual(unpushed);
		// pushed under another name
		git('update-ref', 'refs/remotes/origin/feat/thing', 'HEAD');
		git('update-ref', 'refs/remotes/origin/main', 'HEAD');
		git('symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main');
		git('config', 'branch.geordi/abcdefgh.remote', 'origin');
		git('config', 'branch.geordi/abcdefgh.merge', 'refs/heads/feat/thing');
		const next = await repositoryScan(ref.repoPath, 'next');
		expect(next).toBeDefined();
		expect(await upstreamBranch(worktree, ref.repoPath, next)).toEqual(
			await upstreamBranch(worktree, ref.repoPath)
		);
		expect(await upstreamBranch(worktree, ref.repoPath, snapshot)).toEqual(unpushed);
		expect(await upstreamBranch(worktree, ref.repoPath)).toEqual({
			...unpushed,
			branch: 'feat/thing',
			sha: git('rev-parse', 'HEAD'),
			tracked: true,
			defaultBranch: 'main'
		});
	});

	it('knows the pull request it was told of, for the branch it is about', async () => {
		const pull = { number: '42', state: 'open', base: 'main' } as const;
		expect(knownPull('w', 'feat/one')).toBeUndefined();
		expect(rememberPull('w', 'feat/one', pull)).toBe(true);
		expect(rememberPull('w', 'feat/one', { ...pull, state: 'merged' })).toBe(false);
		expect(knownPull('w', 'feat/one')).toMatchObject({ state: 'merged' });
		expect(knownPull('w', 'feat/two')).toBeUndefined();
		expect(rememberPull('w', 'feat/one', { ...pull, base: 'next' })).toBe(true);
	});

	it('reviews a merge only of the commit the worktree is at', async () => {
		const { worktree } = await workspace();
		const commit = (message: string) => {
			const git = (...args: string[]) =>
				execFileSync('git', ['-C', worktree.path, ...args], { encoding: 'utf8' }).trim();
			git(
				'-c',
				'user.name=t',
				'-c',
				'user.email=t@t',
				'commit',
				'-q',
				'--allow-empty',
				'-m',
				message
			);
			return git('rev-parse', 'HEAD');
		};
		const head = commit('pushed');
		const merge = { candidate: { number: '42', head, branch: 'main', base: head }, auto: false };
		// no release tool: nothing to confirm
		expect(await reviewMerge(worktree, merge, () => true)).toBeNull();
		commit('unpushed');
		await expect(
			reviewMerge(worktree, { ...merge, confirmation: 'old-review' }, () => true)
		).rejects.toThrow('push first');
	});
});
