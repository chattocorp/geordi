import { execFileSync } from 'node:child_process';
import {
	chmodSync,
	linkSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	realpathSync,
	rmSync,
	symlinkSync,
	writeFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { changesWithBase } from './changes.ts';
import { editReleaseNote, fromSweet, releasePlan, sweet, type ReleaseAdapter } from './releases.ts';
import { ensureWorktree, type Worktree as AnyWorktree } from './worktree.ts';

const write = (root: string, files: Record<string, string>) => {
	for (const [path, text] of Object.entries(files)) {
		mkdirSync(dirname(join(root, path)), { recursive: true });
		writeFileSync(join(root, path), text);
	}
};

/** A worktree of a repository that starts with these files. */
async function worktree(files: Record<string, string> = {}) {
	const repoPath = realpathSync(mkdtempSync(join(tmpdir(), 'geordi-release-')));
	const git = (...args: string[]) =>
		execFileSync('git', ['-C', repoPath, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args]);
	git('init', '-q');
	write(repoPath, files);
	git('add', '.');
	git('commit', '-q', '--allow-empty', '-m', 'init');
	const base = realpathSync(mkdtempSync(join(tmpdir(), 'geordi-base-')));
	return { ...(await ensureWorktree(base, { repoPath, worktreeId: 'abcdefgh-1' })), repoPath };
}

describe('reading Sweet Release', () => {
	it('takes packages, their pending notes and where those lead from `sweet status --json`', () => {
		// as sweet 0.2.0 prints it
		const output = JSON.stringify([
			{
				path: 'apps/docs',
				version: '0.2.0',
				name: 'Docs',
				changes: null,
				bump: 'none',
				nextVersion: '0.2.0',
				problems: null
			},
			{
				path: 'apps/sweet',
				version: '0.3.0',
				name: 'Sweet Release',
				changes: [
					{
						path: 'apps/sweet/.sweet/blue-calm-river.md',
						type: 'fix',
						breaking: false,
						body: '\nKeep attribution inline.\n'
					}
				],
				bump: 'minor',
				nextVersion: '0.4.0',
				problems: null
			}
		]);
		expect(fromSweet(output)).toEqual([
			// nothing pending: no next version to speak of
			{
				path: 'apps/docs',
				name: 'Docs',
				version: '0.2.0',
				bump: 'none',
				nextVersion: null,
				notes: [],
				problems: []
			},
			{
				path: 'apps/sweet',
				name: 'Sweet Release',
				version: '0.3.0',
				bump: 'minor',
				nextVersion: '0.4.0',
				notes: [
					{
						path: 'apps/sweet/.sweet/blue-calm-river.md',
						type: 'fix',
						breaking: false,
						body: 'Keep attribution inline.'
					}
				],
				problems: []
			}
		]);
		expect(() => fromSweet('{"not":"a list"}')).toThrow();
		expect(() => fromSweet('[{"path":".","version":"1.0.0"}]')).toThrow();
	});
});

/** What `changesWithBase` says where these files are new. */
const addedFiles = (...paths: string[]) => ({
	files: paths.map((path) => ({ path, status: 'added' as const, added: 1, removed: 0 })),
	before: async () => null
});

type Worktree = AnyWorktree & { repoPath: string };

describe('releasePlan', () => {
	const pkg = {
		path: 'pkg',
		name: 'Package',
		version: '1.0.0',
		bump: 'minor',
		nextVersion: '1.1.0',
		problems: [],
		notes: [
			{ path: 'pkg/.notes/old.md', type: 'fix', breaking: false, body: 'Old' },
			{ path: 'pkg/.notes/new.md', type: 'feature', breaking: false, body: 'New' }
		]
	};
	const adapter = (over: Partial<ReleaseAdapter> = {}): ReleaseAdapter => ({
		tool: 'notes',
		name: 'Notes',
		command: 'notes status',
		detects: () => true,
		read: async () => [pkg],
		holds: () => true,
		parse: () => null,
		...over
	});
	const added = () => addedFiles('pkg/.notes/new.md');
	const yes = () => true;
	const no = () => false;

	it('has nothing to say about a repository that uses no release tool', async () => {
		expect(
			await releasePlan(await worktree(), added, yes, [adapter({ detects: () => false })])
		).toBeNull();
	});

	it('says what is pending, and which of it the workspace adds', async () => {
		const plan = await releasePlan(await worktree(), added, yes, [adapter()]);
		expect(plan).toMatchObject({ tool: 'notes', name: 'Notes', problem: null });
		expect(plan?.packages[0].notes.map((note) => [note.body, note.change])).toEqual([
			['Old', null],
			['New', { kind: 'added' }]
		]);
	});

	it('says why, where the tool could not be asked', async () => {
		const failing = adapter({
			read: async () => {
				throw new Error('notes is not installed on this machine');
			}
		});
		expect(await releasePlan(await worktree(), added, yes, [failing])).toEqual({
			tool: 'notes',
			name: 'Notes',
			packages: [],
			problem: 'notes is not installed on this machine',
			ask: null
		});
	});

	it('runs nothing in a repository until a person has agreed to it, and says what there is to agree to', async () => {
		let ran = false;
		const watched = adapter({
			read: async () => {
				ran = true;
				return [pkg];
			}
		});
		expect(await releasePlan(await worktree(), added, no, [watched])).toEqual({
			tool: 'notes',
			name: 'Notes',
			packages: [],
			problem: null,
			ask: 'notes status'
		});
		expect(ran).toBe(false);
	});

	it('knows a repository that uses Sweet Release by its configuration, at the top or in a package', async () => {
		const plain = await worktree();
		expect(await releasePlan(plain, added, no)).toBeNull();

		writeFileSync(join(plain.path, '.sweet.config.yml'), 'types:\n  fix:\n    bump: patch\n');
		expect(await releasePlan(plain, added, no)).toMatchObject({
			tool: 'sweet-release',
			ask: 'sweet status --json'
		});

		const nested = await worktree();
		mkdirSync(join(nested.path, 'apps/api'), { recursive: true });
		writeFileSync(join(nested.path, 'apps/api/.sweet.yml'), 'version: 1.0.0\n');
		expect((await releasePlan(nested, added, no))?.tool).toBe('sweet-release');
	});
});

it('saves a note body with its original metadata and refuses a stale draft', async () => {
	const tree = await worktree();
	const path = '.sweet/a-note.md';
	const file = join(tree.path, path);
	const header = '---\r\ntype: fix\r\nbreaking: true\r\n# preserve this comment\r\n---\r\n\r\n';
	mkdirSync(join(tree.path, '.sweet'));
	writeFileSync(file, header + 'Long original body\r\n');
	const plan = await releasePlan(
		tree,
		() => addedFiles(path),
		() => true,
		[
			{
				tool: 'sweet-release',
				name: 'Sweet Release',
				command: 'sweet status --json',
				detects: () => true,
				holds: sweet.holds,
				parse: sweet.parse,
				read: async () =>
					fromSweet(
						JSON.stringify([
							{
								path: '.',
								version: '1.0.0',
								bump: 'patch',
								changes: [{ path, type: 'fix', body: 'Long original body' }]
							}
						])
					)
			}
		]
	);
	const edit = { path, original: 'Long original body', body: 'A\nB' };
	editReleaseNote(tree, plan, edit);
	expect(readFileSync(file, 'utf8')).toBe(header + 'A\r\nB\r\n');
	expect(() => editReleaseNote(tree, plan, edit)).toThrow('note changed');
	expect(() => editReleaseNote(tree, null, edit)).toThrow('no longer available');
	expect(readFileSync(file, 'utf8')).toBe(header + 'A\r\nB\r\n');
});

it('edits one Changesets note shared by two packages', async () => {
	const tree = await worktree();
	const path = '.changeset/shared.md';
	const file = (path: string) => join(tree.path, path);
	mkdirSync(file('.changeset'));
	writeFileSync(file('.changeset/config.json'), '{}');
	writeFileSync(
		file('package.json'),
		JSON.stringify({ name: 'root', private: true, workspaces: ['packages/*'] })
	);
	writeFileSync(file('pnpm-workspace.yaml'), 'packages: ["packages/*"]\n');
	for (const name of ['api', 'client', 'worker']) {
		mkdirSync(file('packages/' + name), { recursive: true });
		writeFileSync(
			file('packages/' + name + '/package.json'),
			JSON.stringify({ name, version: '1.0.0' })
		);
	}
	const header = '---\n"api": minor\n"client": patch\n---\n\n';
	writeFileSync(file(path), header + 'Old summary\n');
	const read = () =>
		releasePlan(
			tree,
			() => addedFiles(path),
			() => true
		);
	editReleaseNote(tree, await read(), { path, original: 'Old summary', body: 'Updated summary' });
	expect(readFileSync(file(path), 'utf8')).toBe(header + 'Updated summary\n');
	expect(
		(await read())?.packages.map((pkg) => [pkg.name, pkg.notes.map((note) => note.body)])
	).toEqual([
		['api', ['Updated summary']],
		['client', ['Updated summary']],
		['worker', []]
	]);
});

describe('what a workspace does to a note', () => {
	const yes = () => true;
	const compare = (tree: Worktree) => () => changesWithBase(tree, { repoPath: tree.repoPath });
	const git = (tree: Worktree, ...args: string[]) =>
		execFileSync('git', [
			'-C',
			tree.path,
			'-c',
			'user.name=t',
			'-c',
			'user.email=t@t',
			...args
		]).toString();
	const long = 'You can now read every note that a piece of work touches, whole.\n'.repeat(4);

	/** Sweet Release, without the program: it would say this of the notes in the worktree. */
	const sweetPlan = (
		tree: Worktree,
		notes: { path: string; type?: string; breaking?: boolean; body: string }[],
		compared = compare(tree),
		packagePath = '.'
	) =>
		releasePlan(tree, compared, yes, [
			{
				...sweet,
				read: async () =>
					fromSweet(
						JSON.stringify([
							{
								path: packagePath,
								version: '1.0.0',
								bump: 'patch',
								changes: notes.map((note) => ({ type: 'fix', ...note }))
							}
						])
					)
			}
		]);
	const changeOf = async (...args: Parameters<typeof sweetPlan>) =>
		(await sweetPlan(...args))?.packages[0].notes.map((note) => note.change);

	const path = '.sweet/a.md';
	const base = { '.sweet.yml': 'version: 1.0.0\n', [path]: '---\ntype: fix\n---\n\nOld text\n' };
	const earlier = { kind: 'edited', type: 'fix', breaking: false, body: 'Old text' };

	it('tells added, edited and untouched Sweet Release notes apart', async () => {
		const tree = await worktree({ ...base, '.sweet/b.md': '---\ntype: fix\n---\n\nOther\n' });
		write(tree.path, {
			[path]: '---\ntype: fix\n---\n\nNew text\n',
			'.sweet/c.md': '---\ntype: fix\n---\n\nMine\n'
		});
		expect(
			await changeOf(tree, [
				{ path, body: 'New text' },
				{ path: '.sweet/b.md', body: 'Other' },
				{ path: '.sweet/c.md', body: 'Mine' }
			])
		).toEqual([earlier, null, { kind: 'added' }]);
	});

	it('says so when only the type or the breaking flag changed', async () => {
		const tree = await worktree(base);
		write(tree.path, { [path]: '---\ntype: feature\n---\n\nOld text\n' });
		expect(await changeOf(tree, [{ path, type: 'feature', body: 'Old text' }])).toEqual([earlier]);
		write(tree.path, { [path]: '---\ntype: fix\nbreaking: true\n---\n\nOld text\n' });
		expect(await changeOf(tree, [{ path, breaking: true, body: 'Old text' }])).toEqual([earlier]);
	});

	it('leaves out a note that says what it said, however its file changed', async () => {
		const tree = await worktree(base);
		write(tree.path, { [path]: '---\r\n# why\r\ntype: "fix"\r\n---\r\nOld text\r\n' });
		chmodSync(join(tree.path, path), 0o755);
		expect((await compare(tree)()).files).toHaveLength(1);
		expect(await changeOf(tree, [{ path, body: '\r\nOld text\r\n' }])).toEqual([null]);
	});

	it('follows a renamed note to what it said under its earlier name', async () => {
		const tree = await worktree({ ...base, [path]: `---\ntype: fix\n---\n\n${long}Old end\n` });
		git(tree, 'mv', path, '.sweet/renamed.md');
		const note = { path: '.sweet/renamed.md', body: `${long}Old end` };
		expect(await changeOf(tree, [note])).toEqual([null]);
		write(tree.path, { '.sweet/renamed.md': `---\ntype: fix\n---\n\n${long}New end\n` });
		git(tree, 'add', '.');
		expect(await changeOf(tree, [{ ...note, body: `${long}New end` }])).toEqual([
			{ ...earlier, body: `${long}Old end` }
		]);
	});

	it('adds a note that moved in from another package or from outside the notes', async () => {
		const text = (end: string) => `---\ntype: fix\n---\n\n${long}${end}\n`;
		const to = 'packages/b/.sweet/moved.md';
		for (const from of ['packages/a/.sweet/a.md', '.sweet/a.md', 'docs/a.md']) {
			const tree = await worktree({
				[from]: text('Old end'),
				'packages/b/.sweet.yml': 'version: 1.0.0\n'
			});
			mkdirSync(join(tree.path, 'packages/b/.sweet'));
			git(tree, 'mv', from, to);
			for (const end of ['Old end', 'New end']) {
				write(tree.path, { [to]: text(end) });
				git(tree, 'add', '.');
				expect((await compare(tree)()).files).toMatchObject([{ status: 'renamed', from }]);
				const note = { path: to, body: long + end };
				expect(await changeOf(tree, [note], compare(tree), 'packages/b')).toEqual([
					{ kind: 'added' }
				]);
			}
		}
	});

	it('leaves out a note renamed within its nested package', async () => {
		const from = 'packages/b/.sweet/a.md';
		const to = 'packages/b/.sweet/renamed.md';
		const tree = await worktree({ ...base, [from]: '---\ntype: fix\n---\n\nOld text\n' });
		git(tree, 'mv', from, to);
		const notes = [{ path: to, body: 'Old text' }];
		expect(await changeOf(tree, notes, compare(tree), 'packages/b')).toEqual([null]);
	});

	it('compares with where the work started, not with where its base is now', async () => {
		const tree = await worktree(base);
		const inRepo = { ...tree, path: tree.repoPath };
		write(tree.repoPath, { [path]: '---\ntype: fix\n---\n\nText on main\n' });
		git(inRepo, 'commit', '-qam', 'reword on main');
		expect(await changeOf(tree, [{ path, body: 'Old text' }])).toEqual([null]);
		write(tree.path, { [path]: '---\ntype: fix\n---\n\nNew text\n' });
		expect(await changeOf(tree, [{ path, body: 'New text' }])).toEqual([earlier]);
	});

	it('leaves out deleted notes', async () => {
		const tree = await worktree(base);
		rmSync(join(tree.path, path));
		expect((await compare(tree)()).files).toMatchObject([{ path, status: 'deleted' }]);
		expect(await changeOf(tree, [])).toEqual([]);
	});

	it('still shows an edited note whose earlier version is no note or cannot be read', async () => {
		const now = { kind: 'edited', type: 'fix', breaking: false, body: 'New text' };
		for (const source of ['No metadata', '---\ntype: [\n---\nBroken\n', '---\n---\n', '\0']) {
			const tree = await worktree({ ...base, [path]: source });
			write(tree.path, { [path]: '---\ntype: fix\n---\n\nNew text\n' });
			expect(await changeOf(tree, [{ path, body: 'New text' }])).toEqual([now]);
		}
		const tree = await worktree(base);
		write(tree.path, { [path]: '---\ntype: fix\n---\n\nNew text\n' });
		const failing = async () => ({
			...(await compare(tree)()),
			before: () => Promise.reject(new Error('git failed'))
		});
		const plan = await sweetPlan(tree, [{ path, body: 'New text' }], failing);
		expect(plan).toMatchObject({ problem: null, packages: [{ notes: [{ change: now }] }] });
	});

	it('reads the earlier version of touched notes only', async () => {
		const tree = await worktree({ ...base, '.sweet/b.md': '---\ntype: fix\n---\n\nOther\n' });
		write(tree.path, {
			[path]: '---\ntype: fix\n---\n\nNew text\n',
			'.sweet/c.md': '---\ntype: fix\n---\n\nMine\n',
			'.sweet.yml': 'version: 1.0.1\n'
		});
		const read: string[] = [];
		await sweetPlan(
			tree,
			[path, '.sweet/b.md', '.sweet/c.md'].map((path) => ({ path, body: 'Text' })),
			async () => {
				const compared = await compare(tree)();
				return {
					...compared,
					before: (file) => {
						read.push(file.path);
						return compared.before(file);
					}
				};
			}
		);
		expect(read).toEqual([path]);
	});

	it('saves an edit to an edited note, and to no untouched or linked one', async () => {
		const tree = await worktree({ ...base, '.sweet/b.md': '---\ntype: fix\n---\n\nOther\n' });
		const file = join(tree.path, path);
		write(tree.path, { [path]: '---\ntype: fix\n---\n\nNew text\n' });
		const plan = await sweetPlan(tree, [
			{ path, body: 'New text' },
			{ path: '.sweet/b.md', body: 'Other' }
		]);
		editReleaseNote(tree, plan, { path, original: 'New text', body: 'Newer text' });
		expect(readFileSync(file, 'utf8')).toBe('---\ntype: fix\n---\n\nNewer text\n');
		expect(() =>
			editReleaseNote(tree, plan, { path: '.sweet/b.md', original: 'Other', body: 'Mine' })
		).toThrow('no longer available');

		const edit = { path, original: 'Newer text', body: 'Elsewhere' };
		const target = join(tree.path, 'target.md');
		linkSync(file, target);
		expect(() => editReleaseNote(tree, plan, edit)).toThrow('linked');
		rmSync(file);
		symlinkSync(target, file);
		expect(() => editReleaseNote(tree, plan, edit)).toThrow('linked');
		expect(readFileSync(target, 'utf8')).toContain('Newer text');
	});

	describe('with Changesets', () => {
		const shared = '.changeset/shared.md';
		const manifest = (name: string) => JSON.stringify({ name, version: '1.0.0' });
		const files = {
			'.changeset/config.json': '{}',
			'package.json': JSON.stringify({ name: 'root', private: true, workspaces: ['packages/*'] }),
			'pnpm-workspace.yaml': 'packages: ["packages/*"]\n',
			'packages/api/package.json': manifest('api'),
			'packages/client/package.json': manifest('client'),
			[shared]: '---\n"api": minor\n"client": patch\n---\n\nOld text\n'
		};
		/** By package, what the workspace does to each of its notes. */
		const plan = async (tree: Worktree) =>
			Object.fromEntries(
				(await releasePlan(tree, compare(tree), yes))?.packages.map((pkg) => [
					pkg.name,
					pkg.notes.map((note) => note.change)
				]) ?? []
			);
		const was = (type: string) => ({
			kind: 'edited',
			type,
			breaking: type === 'major',
			body: 'Old text'
		});

		it('gives each package the type the note had for it', async () => {
			const tree = await worktree(files);
			expect(await plan(tree)).toEqual({ api: [null], client: [null] });
			write(tree.path, { [shared]: files[shared].replace('Old', 'New') });
			expect(await plan(tree)).toEqual({ api: [was('minor')], client: [was('patch')] });
			write(tree.path, { [shared]: files[shared].replace('minor', 'major') });
			expect(await plan(tree)).toEqual({ api: [was('minor')], client: [null] });
			write(tree.path, { [shared]: '---\nclient: patch\napi: "minor"\n---\nOld text\n' });
			expect(await plan(tree)).toEqual({ api: [null], client: [null] });
		});

		it('adds a note to a package that it did not name before', async () => {
			const tree = await worktree({ ...files, [shared]: '---\n"api": minor\n---\n\nOld text\n' });
			write(tree.path, { [shared]: files[shared] });
			expect(await plan(tree)).toEqual({ api: [null], client: [{ kind: 'added' }] });
		});

		it('tells added, renamed, deleted and unreadable notes', async () => {
			const body = `${long}Old end`;
			const tree = await worktree({
				...files,
				[shared]: `---\n"api": minor\n---\n\n${body}\n`,
				'.changeset/gone.md': '---\n"client": patch\n---\n\nGone\n'
			});
			git(tree, 'mv', shared, '.changeset/renamed.md');
			rmSync(join(tree.path, '.changeset/gone.md'));
			write(tree.path, {
				'.changeset/renamed.md': `---\n"api": minor\n---\n\n${long}New end\n`,
				'.changeset/mine.md': '---\n"client": patch\n---\n\nMine\n'
			});
			expect(await plan(tree)).toEqual({
				api: [{ ...was('minor'), body }],
				client: [{ kind: 'added' }]
			});

			const broken = await worktree({ ...files, [shared]: 'No metadata' });
			write(broken.path, { [shared]: '---\n"api": minor\n---\n\nNew text\n' });
			expect(await plan(broken)).toEqual({
				api: [{ ...was('minor'), body: 'New text' }],
				client: []
			});
		});

		it('adds a note that moved in from outside, not one renamed in place', async () => {
			const text = (end: string) => `---\n"api": minor\n---\n\n${long}${end}\n`;
			const { [shared]: _, ...others } = files;
			for (const [from, change] of [
				['docs/shared.md', { kind: 'added' }],
				['.changeset/earlier.md', null]
			] as const) {
				const tree = await worktree({ ...others, [from]: text('Old end') });
				git(tree, 'mv', from, shared);
				expect((await compare(tree)()).files).toMatchObject([{ status: 'renamed', from }]);
				expect(await plan(tree)).toEqual({ api: [change], client: [] });
				write(tree.path, { [shared]: text('New end') });
				expect(await plan(tree)).toEqual({
					api: [change ?? { ...was('minor'), body: `${long}Old end` }],
					client: []
				});
			}
		});

		it('saves an edit to an edited note', async () => {
			const tree = await worktree(files);
			write(tree.path, { [shared]: files[shared].replace('Old', 'New') });
			editReleaseNote(tree, await releasePlan(tree, compare(tree), yes), {
				path: shared,
				original: 'New text',
				body: 'Newer text'
			});
			expect(readFileSync(join(tree.path, shared), 'utf8')).toBe(
				files[shared].replace('Old', 'Newer')
			);
		});
	});
});
