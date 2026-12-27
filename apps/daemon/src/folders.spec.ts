import { execFileSync } from 'node:child_process';
import {
	chmodSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	realpathSync,
	symlinkSync,
	writeFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, posix, win32 } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { opensInDefaultApp } from '@geordi/protocol';
import {
	composerPaths,
	folderIn,
	leavesWorktree,
	openFile,
	openPage,
	sortPaths
} from './folders.ts';
import type { Worktree } from './worktree.ts';

describe('folderIn', () => {
	const path = realpathSync(mkdtempSync(join(tmpdir(), 'geordi-folders-')));
	const outside = mkdtempSync(join(tmpdir(), 'geordi-outside-'));
	mkdirSync(join(path, 'assets/audio'), { recursive: true });
	mkdirSync(join(path, '.git'));
	writeFileSync(join(path, 'assets/readme.md'), '');
	symlinkSync(outside, join(path, 'elsewhere'));
	const worktree = { path, branch: 'b', adminDir: '', commonDir: '' } satisfies Worktree;

	it('classifies pasted paths separately from worktree links', async () => {
		expect(
			await composerPaths(path, ['./assets/readme.md', 'assets/audio', outside, '~/', 'missing'])
		).toEqual(['file', 'folder', 'folder', 'folder', null]);
	});
	it('finds directories in the worktree, and the worktree itself', () => {
		expect(folderIn(worktree, 'assets/audio')).toBe(join(path, 'assets/audio'));
		expect(folderIn(worktree, '.')).toBe(path);
	});

	it('refuses files, missing paths, and anything outside the worktree', () => {
		expect(folderIn(worktree, 'assets/readme.md')).toBeNull();
		expect(folderIn(worktree, 'assets/video')).toBeNull();
		expect(folderIn(worktree, 'elsewhere')).toBeNull();
		expect(folderIn(worktree, 'assets/../..')).toBeNull();
		expect(folderIn(worktree, outside)).toBeNull();
		expect(folderIn(worktree, '.git')).toBeNull();
	});

	it('sorts paths into files and directories, leaving out the rest', () => {
		expect(
			sortPaths(worktree, ['assets/readme.md', 'assets/audio', 'assets/video', 'elsewhere'])
		).toEqual({
			files: ['assets/readme.md'],
			folders: ['assets/audio']
		});
	});
});

describe('leavesWorktree', () => {
	it('knows what separates the parts of a path on each system', () => {
		for (const path of ['../a.txt', 'a/../../b.txt', '.git/config', 'a/.GIT/x.txt', '/a.txt'])
			for (const system of [posix, win32]) expect(leavesWorktree(path, system)).toBe(true);
		for (const path of [
			'..\\a.txt',
			'a\\..\\..\\b.txt',
			'a/..\\..\\b.txt',
			'.git\\x.txt',
			'C:\\a.txt'
		]) {
			expect(leavesWorktree(path, win32)).toBe(true);
			// only a strange name elsewhere
			expect(leavesWorktree(path, posix)).toBe(false);
		}
		for (const path of ['.', 'a/b.txt', 'a/..b.txt', '.github/x.md'])
			for (const system of [posix, win32]) expect(leavesWorktree(path, system)).toBe(false);
	});
});

describe('openPage', () => {
	const opened: string[] = [];
	const open = async (url: string) => void opened.push(url);

	it('opens HTML files only', async () => {
		await openPage('/work/a b.html', undefined, open);
		expect(opened.pop()).toBe('file:///work/a%20b.html');
		for (const file of ['/work/run.command', '/work/a.html.app', '/work/html'])
			await expect(openPage(file, '#x', open)).rejects.toThrow('Only HTML');
		expect(opened).toEqual([]);
	});

	it('leads to a fragment through a page that cannot be broken out of', async () => {
		await openPage('/work/index.html', '#1/4/0?a&b"><script>', open);
		const page = readFileSync(fileURLToPath(opened.pop()!), 'utf8');
		expect(page).toContain(
			'content="0;url=file:///work/index.html#1/4/0?a&amp;b%22%3E%3Cscript%3E">'
		);
	});
});

describe('openFile', () => {
	const folder = realpathSync(mkdtempSync(join(tmpdir(), 'geordi-open-')));
	const calls: string[] = [];
	const openIt = (file: string) =>
		openFile(
			file,
			async (url) => void calls.push(`open ${url}`),
			(at) => void calls.push(`reveal ${at}`)
		);
	const write = (name: string) => {
		const file = join(folder, name);
		writeFileSync(file, '#!/bin/sh\n');
		return file;
	};

	it.each(['a.png', 'a b.PDF', 'x/notes.md', 'a.docx', 'a.csv', 'a.mp3', 'a.tar.mp4'])(
		'allows %s',
		(name) => expect(opensInDefaultApp(name)).toBe(true)
	);

	it.each(
		[
			'run.command run.sh run.bat run.exe run.ps1 a.js a.py A.app a.pkg a.dmg a.msi a.lnk',
			'a.webloc a.url a.desktop a.docm a.xlsm a.doc a.odt a.ods a.odp a.html a.svg a.zip',
			'png .png dir/.txt a.png.command a.png/ noext a.unknown'
		].flatMap((names) => names.split(' '))
	)('refuses %s', async (name) => {
		expect(opensInDefaultApp(name)).toBe(false);
		await expect(openIt(join(folder, name))).rejects.toThrow('do not open');
		expect(calls).toEqual([]);
	});

	it('opens a document by its address', async () => {
		await openIt(write('a b#1.txt'));
		expect(calls.splice(0)).toEqual([`open ${pathToFileURL(join(folder, 'a b#1.txt')).href}`]);
	});

	it.skipIf(process.platform === 'win32')('only shows an executable in its folder', async () => {
		const file = write('program.txt');
		chmodSync(file, 0o755);
		await openIt(file);
		expect(calls.splice(0)).toEqual([`reveal ${file}`]);
	});

	it.runIf(process.platform === 'darwin')(
		'only shows a file that names the app it opens in',
		async () => {
			const file = write('terminal.txt');
			execFileSync('/usr/bin/xattr', ['-w', 'com.apple.LaunchServices.OpenWith', 'x', file]);
			await openIt(file);
			expect(calls.splice(0)).toEqual([`reveal ${file}`]);
		}
	);

	it.runIf(process.platform === 'darwin')('only shows a Finder alias in its folder', async () => {
		const file = write('alias.txt');
		// what Finder gives an alias: type `alis`, creator `MACS`, and the alias flag (0x8000)
		const info = Buffer.concat([Buffer.from('alisMACS\x80', 'latin1'), Buffer.alloc(23)]);
		execFileSync('/usr/bin/xattr', ['-wx', 'com.apple.FinderInfo', info.toString('hex'), file]);
		await openIt(file);
		expect(calls.splice(0)).toEqual([`reveal ${file}`]);
	});
});
