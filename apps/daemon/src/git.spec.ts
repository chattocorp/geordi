import { expect, it } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { ancestry, git } from './git.ts';

it('keeps servicing timers and kills a stalled git, naming its command', async () => {
	const dir = mkdtempSync(join(tmpdir(), 'geordi-stalled-'));
	try {
		writeFileSync(join(dir, 'git'), '#!/bin/sh\necho $$ > pid\nexec sleep 60\n', { mode: 0o700 });
		let ticked = false;
		const operation = git(dir, ['status'], {
			env: { ...process.env, PATH: dir + ':' + process.env.PATH },
			timeout: 1500
		});
		const timer = setTimeout(() => {
			ticked = true;
		}, 10);
		await expect(operation).rejects.toThrow('git status timed out after 1500 ms');
		clearTimeout(timer);
		expect(ticked).toBe(true);
		const pid = Number(readFileSync(join(dir, 'pid'), 'utf8'));
		expect(() => process.kill(pid, 0)).toThrow(/ESRCH/);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

it('says which commits build on which, fetching one only origin has', async () => {
	const dir = mkdtempSync(join(tmpdir(), 'geordi-ancestry-'));
	const run = (cwd: string, ...args: string[]) =>
		execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd })
			.toString()
			.trim();
	try {
		const origin = join(dir, 'origin');
		run(dir, 'init', '--quiet', origin);
		run(origin, 'commit', '--quiet', '--allow-empty', '-m', 'base');
		run(dir, 'clone', '--quiet', origin, 'clone');
		const clone = join(dir, 'clone');
		run(origin, 'checkout', '--quiet', '-b', 'below');
		run(origin, 'commit', '--quiet', '--allow-empty', '-m', 'below');
		const below = run(origin, 'rev-parse', 'HEAD');
		run(origin, 'commit', '--quiet', '--allow-empty', '-m', 'above');
		const above = run(origin, 'rev-parse', 'HEAD');
		const base = run(clone, 'rev-parse', 'HEAD');
		// the clone has neither commit: the branch was pushed after it, and is gone again
		run(origin, 'checkout', '--quiet', '-');
		run(origin, 'branch', '--quiet', '-D', 'below');
		run(origin, 'config', 'uploadpack.allowAnySHA1InWant', 'true');
		expect(
			await ancestry(clone, [
				[below, above],
				[above, below],
				[base, above],
				['not a commit', above],
				// not in origin either: Git can't tell yet
				['f'.repeat(40), above]
			])
		).toEqual([true, false, true, false, null]);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});
