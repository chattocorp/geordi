import { execFileSync } from 'node:child_process';
import {
	mkdirSync,
	mkdtempSync,
	realpathSync,
	rmSync,
	symlinkSync,
	utimesSync,
	writeFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { expect, it, onTestFinished } from 'vitest';
import { ARTIFACT_LIMITS, listArtifacts } from './artifacts.ts';
import { downloadChunk, readSource } from './changes.ts';
import { entryIn } from './folders.ts';
import { ensureContext } from './worktree.ts';

function folder() {
	const path = realpathSync(mkdtempSync(join(tmpdir(), 'geordi-artifacts-')));
	onTestFinished(() => rmSync(path, { recursive: true, force: true }));
	return path;
}

/** Writes files, each a second newer than the one before. */
function write(root: string, ...paths: string[]) {
	paths.forEach((path, i) => {
		const file = join(root, path);
		mkdirSync(dirname(file), { recursive: true });
		writeFileSync(file, path);
		utimesSync(file, 1000 + i, 1000 + i);
	});
}
const paths = async (path: string, limits = {}) => {
	const { files, cut } = await listArtifacts({ path }, { ...ARTIFACT_LIMITS, ...limits });
	return { files: files.map((file) => file.path), cut };
};

it('lists the files of the scratch folder, newest first, with size and time', async () => {
	const path = folder();
	write(path, '.context/plan.md', '.context/shots/a b.png', 'src/main.ts');
	expect(await listArtifacts({ path })).toEqual({
		files: [
			{ path: '.context/shots/a b.png', size: 22, modified: 1_001_000 },
			{ path: '.context/plan.md', size: 16, modified: 1_000_000 }
		],
		cut: false
	});
});

it('has nothing to list without the folder, or with only what Geordi keeps there', async () => {
	const path = folder();
	const none = { files: [], cut: false };
	expect(await listArtifacts({ path })).toEqual(none);
	ensureContext(path);
	write(path, '.context/scratchpad.md', '.context/clone/.git/config', '.context/node_modules/a.js');
	// what a linked worktree and a submodule have instead of the folder
	write(path, '.context/linked/.git', '.context/module/.GIT');
	mkdirSync(join(path, '.context/empty'));
	expect(await listArtifacts({ path })).toEqual(none);
	// only those two files, not others by their names
	write(path, '.context/notes/scratchpad.md', '.context/clone/.gitignore');
	expect((await paths(path)).files.toSorted()).toEqual([
		'.context/clone/.gitignore',
		'.context/notes/scratchpad.md'
	]);
});

it('never follows a link, nor lists what is no file', async () => {
	const path = folder();
	const outside = folder();
	write(outside, 'secret.txt');
	write(path, '.context/real.txt');
	symlinkSync(outside, join(path, '.context/folder'));
	symlinkSync(join(outside, 'secret.txt'), join(path, '.context/file.txt'));
	symlinkSync('.', join(path, '.context/loop'));
	if (process.platform !== 'win32') execFileSync('mkfifo', [join(path, '.context/pipe')]);
	expect(await paths(path)).toEqual({ files: ['.context/real.txt'], cut: false });

	rmSync(join(path, '.context'), { recursive: true });
	symlinkSync(outside, join(path, '.context'));
	expect(await paths(path)).toEqual({ files: [], cut: false });
});

it('keeps what is nearest to the top, then the newest, and says that the rest is left out', async () => {
	const path = folder();
	write(path, '.context/top.md', '.context/cache/1', '.context/cache/2', '.context/cache/3');
	write(path, '.context/cache/deep/newest');
	utimesSync(join(path, '.context/cache/deep/newest'), 9000, 9000);
	expect(await paths(path, { files: 5 })).toMatchObject({ cut: false });
	expect(await paths(path, { files: 3 })).toEqual({
		files: ['.context/cache/3', '.context/cache/2', '.context/top.md'],
		cut: true
	});
	expect(await paths(path, { depth: 2 })).toMatchObject({
		files: expect.not.arrayContaining(['.context/cache/deep/newest']),
		cut: true
	});
	expect(await paths(path, { depth: 3 })).toMatchObject({ cut: false });
	// top.md, cache, 1, 2, 3, deep, newest
	expect(await paths(path, { entries: 7 })).toMatchObject({ cut: false });
	const few = await paths(path, { entries: 4 });
	expect(few.cut).toBe(true);
	expect(few.files).toContain('.context/top.md');
});

it('lists paths that can be shown, downloaded and opened', async () => {
	const path = folder();
	execFileSync('git', ['init', '-q', path]);
	ensureContext(path); // ignored by Git
	write(path, '.context/shots/a b.md');
	const worktree = { path, branch: 'main', adminDir: '', commonDir: '' };
	const [file] = (await listArtifacts(worktree)).files;
	expect(readSource(worktree, file.path)).toBe('.context/shots/a b.md');
	expect(downloadChunk(worktree, file.path, 0)).toMatchObject({ size: file.size });
	expect(entryIn(worktree, file.path)).toEqual({ kind: 'file', at: join(path, file.path) });
});
