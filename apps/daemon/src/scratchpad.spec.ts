import {
	mkdirSync,
	mkdtempSync,
	readFileSync,
	readdirSync,
	realpathSync,
	rmSync,
	symlinkSync,
	writeFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import {
	archiveScratchpad,
	restoreScratchpad,
	readScratchpad,
	scratchpadFor,
	writeScratchpad
} from './scratchpad.ts';

const worktree = () => {
	const path = realpathSync(mkdtempSync(join(tmpdir(), 'geordi-scratchpad-')));
	return { path, branch: 'main', adminDir: join(path, '.git'), commonDir: join(path, '.git') };
};

it('distinguishes a missing scratchpad from an empty file and reads what was written', () => {
	const tree = worktree();
	expect(readScratchpad(tree)).toBeNull();
	writeScratchpad(tree, '', null);
	expect(readScratchpad(tree)).toBe('');
	writeScratchpad(tree, '- [ ] Try it\n', '');
	expect(readScratchpad(tree)).toBe('- [ ] Try it\n');
	// in a folder Git ignores
	expect(readFileSync(join(tree.path, '.context/.gitignore'), 'utf8')).toBe('*\n');
	// what the agent writes is read, and a shorter text leaves nothing of the longer one
	writeFileSync(join(tree.path, '.context/scratchpad.md'), 'From the agent, and long');
	expect(readScratchpad(tree)).toBe('From the agent, and long');
	writeScratchpad(tree, 'Short', 'From the agent, and long');
	expect(readScratchpad(tree)).toBe('Short');
});

it('never writes through a link, of the file or of its folder', () => {
	const tree = worktree();
	const outside = worktree().path;
	writeFileSync(join(outside, 'target.md'), 'Untouched');
	mkdirSync(join(tree.path, '.context'));
	symlinkSync(join(outside, 'target.md'), join(tree.path, '.context/scratchpad.md'));
	expect(() => writeScratchpad(tree, 'Mine', null)).toThrow();
	expect(readScratchpad(tree)).toBeNull();

	rmSync(join(tree.path, '.context'), { recursive: true });
	symlinkSync(outside, join(tree.path, '.context'));
	expect(() => writeScratchpad(tree, 'Mine', null)).toThrow('not a file Geordi can write to');
	expect(readFileSync(join(outside, 'target.md'), 'utf8')).toBe('Untouched');
	expect(readdirSync(outside)).toEqual(['target.md']);
});

it('shares the lead worktree’s scratch folder, but never one that leads elsewhere', () => {
	const base = realpathSync(mkdtempSync(join(tmpdir(), 'geordi-worktrees-')));
	const ref = { repoPath: '/repos/app', worktreeId: 'aaaaaaaa-lead' };
	const lead = join(base, 'app', 'aaaaaaaa');
	const own = join(base, 'app', 'bbbbbbbb');
	// its own while there is no lead, or no lead worktree yet
	expect(scratchpadFor(base, own, undefined)).toEqual({
		file: join(own, '.context/scratchpad.md')
	});
	expect(scratchpadFor(base, own, ref)).toEqual({ file: join(own, '.context/scratchpad.md') });
	mkdirSync(lead, { recursive: true });
	expect(scratchpadFor(base, own, ref)).toEqual({
		file: join(lead, '.context/scratchpad.md'),
		extra: join(lead, '.context')
	});
	expect(scratchpadFor(base, lead, ref)).toEqual({ file: join(lead, '.context/scratchpad.md') });
	rmSync(join(lead, '.context'), { recursive: true });
	symlinkSync(worktree().path, join(lead, '.context'));
	expect(scratchpadFor(base, own, ref).extra).toBeUndefined();
});

it('restores archived Markdown once without overwriting newer notes', () => {
	const tree = worktree();
	expect(archiveScratchpad(tree.path)).toEqual({ text: null });
	const notes = '# Decisions\n\n- [x] Reviewed\n';
	restoreScratchpad(tree, notes);
	restoreScratchpad(tree, notes);
	expect(archiveScratchpad(tree.path)).toEqual({ text: notes });
	writeScratchpad(tree, 'Newer', notes);
	expect(() => restoreScratchpad(tree, notes)).toThrow();
	expect(readScratchpad(tree)).toBe('Newer');
	writeFileSync(join(tree.path, '.context/scratchpad.md'), Buffer.from([0]));
	expect(() => archiveScratchpad(tree.path)).toThrow(/Cannot read/);
});

it('rejects a stale autosave and checks the reviewed version again on resolution', () => {
	const tree = worktree();
	writeScratchpad(tree, 'Start', null);
	expect(writeScratchpad(tree, 'Agent', 'Start')).toBeNull();
	expect(writeScratchpad(tree, 'Draft', 'Start')).toEqual({ conflict: 'Agent' });
	expect(readScratchpad(tree)).toBe('Agent');
	writeFileSync(join(tree.path, '.context/scratchpad.md'), 'Other');
	expect(writeScratchpad(tree, 'Draft', 'Agent')).toEqual({ conflict: 'Other' });
	expect(readScratchpad(tree)).toBe('Other');
	expect(writeScratchpad(tree, 'Draft', 'Other')).toBeNull();
	expect(writeScratchpad(tree, 'Draft', 'Other')).toBeNull();
	expect(readScratchpad(tree)).toBe('Draft');
});

it('distinguishes a new scratchpad, an empty file and a file deleted during autosave', () => {
	const tree = worktree();
	writeScratchpad(tree, '', null);
	expect(writeScratchpad(tree, 'Mine', null)).toEqual({ conflict: '' });
	expect(readScratchpad(tree)).toBe('');
	rmSync(join(tree.path, '.context/scratchpad.md'));
	expect(writeScratchpad(tree, 'Mine', '')).toEqual({ conflict: null });
	expect(readScratchpad(tree)).toBeNull();
	expect(writeScratchpad(tree, 'Mine', null)).toBeNull();
});
