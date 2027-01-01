import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, sep } from 'node:path';
import { expect, it, onTestFinished } from 'vitest';
import { listArtifacts } from './artifacts.ts';
import { downloadChunk, readSource } from './changes.ts';
import { entryIn } from './folders.ts';
import { ensureContext } from './worktree.ts';

const NOTHING = { folders: [], files: [], cut: false };

function folder() {
	const path = realpathSync(mkdtempSync(join(tmpdir(), 'geordi-artifacts-')));
	onTestFinished(() => rmSync(path, { recursive: true, force: true }));
	return path;
}
function write(root: string, ...paths: string[]) {
	for (const path of paths) {
		const file = join(root, path);
		mkdirSync(dirname(file), { recursive: true });
		writeFileSync(file, path);
	}
}

it('lists what lies directly in a folder, by name', async () => {
	const path = folder();
	write(
		path,
		'.context/plan.md',
		'.context/Notes.md',
		'.context/b/deep/x.md',
		'.context/a b/1.png'
	);
	write(path, '.context/node_modules/left-pad/index.js', 'src/main.ts');
	expect(await listArtifacts({ path }, '')).toEqual({
		folders: ['a b', 'b', 'node_modules'],
		files: ['Notes.md', 'plan.md'],
		cut: false
	});
	expect(await listArtifacts({ path }, 'b')).toEqual({ ...NOTHING, folders: ['deep'] });
	expect(await listArtifacts({ path }, 'b/deep')).toEqual({ ...NOTHING, files: ['x.md'] });
});

it('leaves out what Geordi keeps at the top, and Git’s own', async () => {
	const path = folder();
	expect(await listArtifacts({ path }, '')).toEqual(NOTHING);
	ensureContext(path);
	// a clone has a folder by that name, a linked worktree a file
	write(path, '.context/scratchpad.md', '.context/.git/config', '.context/tree/.git');
	write(path, '.context/tree/scratchpad.md', '.context/tree/.gitignore');
	expect(await listArtifacts({ path }, '')).toEqual({ ...NOTHING, folders: ['tree'] });
	expect(await listArtifacts({ path }, 'tree')).toEqual({
		...NOTHING,
		files: ['.gitignore', 'scratchpad.md']
	});
	expect(await listArtifacts({ path }, '.git')).toEqual(NOTHING);
	// the top by another name
	for (const top of ['.', './.', ...(sep === '\\' ? ['.\\.'] : [])])
		expect((await listArtifacts({ path }, top)).files, top).toEqual([]);
});

it('never follows a link, nor lists one', async () => {
	const path = folder();
	const outside = folder();
	write(outside, 'secret.txt', 'below/secret.txt');
	write(path, '.context/real/a.txt');
	symlinkSync(outside, join(path, '.context/folder'));
	symlinkSync(join(outside, 'secret.txt'), join(path, '.context/file.txt'));
	symlinkSync('.', join(path, '.context/loop'));
	if (process.platform !== 'win32') execFileSync('mkfifo', [join(path, '.context/pipe')]);
	expect(await listArtifacts({ path }, '')).toEqual({ ...NOTHING, folders: ['real'] });
	for (const asked of ['folder', 'folder/below', 'loop', 'loop/real', 'file.txt'])
		expect(await listArtifacts({ path }, asked), asked).toEqual(NOTHING);

	rmSync(join(path, '.context'), { recursive: true });
	symlinkSync(outside, join(path, '.context'));
	expect(await listArtifacts({ path }, '')).toEqual(NOTHING);
	expect(await listArtifacts({ path }, 'below')).toEqual(NOTHING);
});

it('has nothing to list for a path that leads out, or to no folder', async () => {
	const path = folder();
	write(path, '.context/a/b.md', 'src/main.ts');
	const asked = [
		'..',
		'../src',
		'a/../../src',
		`${path}/src`,
		'/',
		'a/b.md',
		'gone',
		'a\0',
		'.GIT'
	];
	for (const folder of asked)
		expect(await listArtifacts({ path }, folder), folder).toEqual(NOTHING);
	rmSync(join(path, '.context/a'), { recursive: true });
	expect(await listArtifacts({ path }, 'a')).toEqual(NOTHING);
});

it('takes as much of a large folder as is listed from the top, and says that there is more', async () => {
	const path = folder();
	write(path, '.context/z/1', '.context/3', '.context/1', '.context/2');
	expect(await listArtifacts({ path }, '', 4)).toMatchObject({ cut: false });
	expect(await listArtifacts({ path }, '', 3)).toEqual({
		folders: ['z'],
		files: ['1', '2'],
		cut: true
	});
	write(path, '.context/y/1');
	expect(await listArtifacts({ path }, '', 1)).toEqual({ folders: ['y'], files: [], cut: true });
});

it('lists names that can be shown, downloaded and opened', async () => {
	const path = folder();
	execFileSync('git', ['init', '-q', path]);
	ensureContext(path); // ignored by Git
	write(path, '.context/shots/a b.md');
	const worktree = { path, branch: 'main', adminDir: '', commonDir: '' };
	const [name] = (await listArtifacts(worktree, 'shots')).files;
	const file = `.context/shots/${name}`;
	expect(readSource(worktree, file)).toBe('.context/shots/a b.md');
	expect(downloadChunk(worktree, file, 0)).toMatchObject({ size: 21 });
	expect(entryIn(worktree, file)).toEqual({ kind: 'file', at: join(path, file) });
});
