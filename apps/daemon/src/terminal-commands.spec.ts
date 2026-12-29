import { beforeEach, expect, it, vi } from 'vitest';
import type { RepoConfig } from '@geordi/protocol';
import { createTerminalCommands } from './terminal-commands.ts';
import { createScripts } from './scripts.ts';
import { openTerminal } from './terminals.ts';
import { portTaken } from './ports.ts';
import { locateWorktree } from './worktree.ts';
import { inWorktree } from './worktree-queue.ts';

vi.mock('./worktree.ts', async (load) => ({
	...(await load<typeof import('./worktree.ts')>()),
	locateWorktree: vi.fn(),
	verifyLinks: vi.fn()
}));
vi.mock('./ports.ts', async (load) => ({
	...(await load<typeof import('./ports.ts')>()),
	portTaken: vi.fn()
}));
vi.mock('./terminals.ts', () => ({
	openTerminal: vi.fn(),
	closeTerminal: vi.fn(),
	resizeTerminal: vi.fn(),
	runningTerminals: () => [],
	scrollbackOf: () => null
}));

const tree = {
	path: '/trees/project/one',
	branch: 'main',
	adminDir: 'admin',
	commonDir: 'common',
	created: true
};
const open = {
	type: 'terminal.open',
	terminalId: 'term',
	repoPath: '/project',
	worktreeId: 'one',
	cols: 80,
	rows: 24,
	run: { job: 'web', command: 'serve' }
} as const;
const opened = vi.mocked(openTerminal);
beforeEach(() => {
	vi.clearAllMocks();
	vi.mocked(locateWorktree).mockResolvedValue(tree);
	vi.mocked(portTaken).mockResolvedValue(null);
});

function fixture() {
	const config: RepoConfig = {
		source: 'workspace',
		file: null,
		problem: null,
		ports: null,
		setup: { command: 'install', approved: true },
		teardown: null,
		tasks: [
			{
				name: 'web',
				command: 'serve',
				approved: true,
				ports: [{ name: 'http', port: 8010 }],
				href: null,
				needs: [],
				default: false
			}
		]
	};
	const configFor = vi.fn(async () => ({ config, env: {} }));
	const send = vi.fn();
	const { handle, runScript } = createTerminalCommands('/trees', configFor, send);
	return { handle, send, config, configFor, ...createScripts(configFor, runScript) };
}

it.each([
	{ command: 'changed', approved: true },
	{ command: 'serve', approved: false }
])('refuses a job after the configuration or approval changes (%o)', async (change) => {
	const t = fixture();
	Object.assign(t.config.tasks[0], change);
	await t.handle(open);
	expect(opened.mock.calls[0][2].command).toContain('not the command you agreed');
	expect(portTaken).not.toHaveBeenCalled();
});

it('reports an occupied port instead of starting the approved job', async () => {
	const t = fixture();
	vi.mocked(portTaken).mockResolvedValueOnce('8010 is busy');
	await t.handle(open);
	expect(opened.mock.calls[0][2]).toMatchObject({
		command: expect.stringContaining('$GEORDI_PORT_TAKEN'),
		env: { GEORDI_PORT_TAKEN: '8010 is busy' }
	});
});

it('discards a closed opening and applies resizes to its replacement while checking ports', async () => {
	const t = fixture();
	const checking = Promise.withResolvers<void>();
	const result = Promise.withResolvers<string | null>();
	vi.mocked(portTaken).mockImplementationOnce(() => {
		checking.resolve();
		return result.promise;
	});
	const first = t.handle(open);
	await checking.promise;
	t.handle({ type: 'terminal.close', terminalId: 'term' });
	const second = t.handle(open);
	t.handle({ type: 'terminal.resize', terminalId: 'term', cols: 110, rows: 44 });
	result.resolve(null);
	await Promise.all([first, second]);
	expect(opened).toHaveBeenCalledTimes(1);
	expect(opened.mock.calls[0][2]).toMatchObject({
		command: 'serve',
		cols: 110,
		rows: 44,
		env: { PORT: '8010' }
	});
	expect(t.send).not.toHaveBeenCalled();
});

it('ignores a failed lookup after the terminal closed', async () => {
	const t = fixture();
	vi.mocked(locateWorktree).mockRejectedValueOnce(new Error('gone'));
	const pending = t.handle(open);
	t.handle({ type: 'terminal.close', terminalId: 'term' });
	await pending;
	expect(opened).not.toHaveBeenCalled();
	expect(t.send).not.toHaveBeenCalled();
});

it('runs only the latest scheduled setup and keeps its result pending until the command ends', async () => {
	const t = fixture();
	t.setUp(tree, open);
	const stale = t.setups.get('one');
	t.setUp(tree, open);
	const note = t.setups.get('one')!;
	const finished = vi.fn();
	void note.then(finished);
	await inWorktree(tree.path, async () => {});
	expect(await stale).toBeNull();
	expect(t.configFor).toHaveBeenCalledTimes(1);
	expect(opened.mock.calls[0][2].command).toBe('install');
	expect(finished).not.toHaveBeenCalled();
	opened.mock.calls[0][2].onEnded!(2);
	expect(await note).toContain('failed, with status 2');
});

it.each([
	{ approved: false, created: true, base: undefined },
	{ approved: true, created: false, base: undefined },
	{ approved: true, created: true, base: 'feature' }
])(
	'does not automatically run setup in an unapproved or agent-written checkout (%o)',
	async ({ approved, created, base }) => {
		const t = fixture();
		t.config.setup!.approved = approved;
		t.setUp({ ...tree, created }, { ...open, base });
		expect(await t.setups.get('one')).toContain('did not run');
		expect(opened.mock.calls[0][2]).toMatchObject({
			command: expect.stringContaining('did not run'),
			skippedSetup: true
		});
	}
);

it('runs teardown only after approval and waits for it to finish', async () => {
	const t = fixture();
	t.config.teardown = { command: 'clean', approved: false };
	await t.tearDown(tree, open);
	expect(opened).not.toHaveBeenCalled();
	t.config.teardown.approved = true;
	const started = Promise.withResolvers<void>();
	opened.mockImplementationOnce(() => started.resolve());
	const finished = vi.fn();
	const done = t.tearDown(tree, open).then(finished);
	await started.promise;
	expect(finished).not.toHaveBeenCalled();
	expect(opened.mock.calls[0][2].command).toBe('clean');
	opened.mock.calls[0][2].onEnded!(0);
	await done;
});
