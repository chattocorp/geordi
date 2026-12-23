import {
	mkdirSync,
	mkdtempSync,
	readFileSync,
	realpathSync,
	symlinkSync,
	writeFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { composerPaths, folderIn, openPage, sortPaths } from './folders.ts';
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
