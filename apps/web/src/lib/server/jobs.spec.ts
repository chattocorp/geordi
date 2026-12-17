import type { DaemonRequest, ForgeMessage, RepoConfig, Task } from '@geordi/protocol';
import { expect, it, vi } from 'vitest';
import { createJobs } from './jobs.ts';
import { createTerminals } from './terminals.ts';

const task = (name: string, fields: Partial<Task>): Task => ({
	name,
	command: null,
	approved: true,
	ports: [],
	href: null,
	needs: [],
	default: false,
	...fields
});

function setup(tasks: Task[], before?: (request: DaemonRequest) => Promise<void> | undefined) {
	const ref = (worktreeId: string) => ({ worktreeId, repoPath: '/repo' });
	const started: string[] = [];
	const terminals = createTerminals(
		(message: ForgeMessage) => {
			if (message.type === 'terminal.open' && message.run) started.push(message.run.job);
			return true;
		},
		async () => null,
		ref
	);
	const config: RepoConfig = {
		tasks,
		ports: null,
		source: 'workspace',
		file: '.geordi.yml',
		problem: null,
		setup: null,
		teardown: null
	};
	const checked: number[] = [];
	const state = { reachable: true, output: '' };
	const reads: string[] = [];
	async function ask(request: DaemonRequest) {
		await before?.(request);
		if (request.kind === 'scrollback') {
			reads.push(request.terminalId);
			return { data: state.output, end: state.output.length };
		}
		if (request.kind === 'config') return config;
		if (request.kind === 'jobPort') return null;
		if (request.kind === 'portReady') {
			checked.push(request.port);
			return request.port < 21102 || state.reachable;
		}
		throw new Error(request.kind);
	}
	const jobs = createJobs(terminals, ask as Parameters<typeof createJobs>[1], ref);
	return { jobs, started, checked, state, terminals, reads };
}

it('waits for the command, not the shell, and returns its plain output only on completion', async () => {
	const { jobs, terminals, state, reads, started } = setup([task('test', { command: 'check' })]);
	await jobs.run('w', ['test'], { test: 'check' });
	state.output =
		'\x1b[31mTests failed\x1b[0m\r\n1 failure\r\n\x1b]7717;3\x07\r\n[press Enter to close]';
	const waiting = jobs.wait('w', 'test', 1_000);
	await jobs.list('w');
	terminals.reconcile(['w:run-test', 'other:run-test']);
	terminals.ended('other:run-test', 0);
	expect(reads).toEqual([]);
	terminals.ended('w:run-test', 3);
	const result = {
		name: 'test',
		status: 'finished',
		exitCode: 3,
		output: 'Tests failed\n1 failure'
	};
	expect(await waiting).toEqual(result);
	expect(terminals.running('w')).toEqual(['run-test']);
	expect(await jobs.wait('w', 'test', 0)).toEqual(result);
	expect(reads).toEqual(['w:run-test', 'w:run-test']);
	expect(started).toEqual(['test']);
});

it('reports a completed task after a forge restart and bounds both lines and characters', async () => {
	const { jobs, terminals, state } = setup([task('test', { command: 'check' })]);
	terminals.reconcile(['w:run-test'], { 'w:run-test': 0 });
	state.output = Array.from({ length: 55 }, (_, index) => String(index)).join('\n');
	expect(await jobs.wait('w', 'test', 1_000)).toMatchObject({
		status: 'finished',
		exitCode: 0,
		output: state.output.split('\n').slice(-40).join('\n')
	});
	state.output = 'old' + 'x'.repeat(4000);
	expect(await jobs.wait('w', 'test', 0)).toMatchObject({ output: 'x'.repeat(4000) });
});

it('keeps the exit code if the daemon loses the output', async () => {
	const { jobs, terminals } = setup([task('test', { command: 'check' })], async (request) => {
		if (request.kind === 'scrollback') throw new Error('Daemon disconnected');
	});
	terminals.reconcile(['w:run-test'], { 'w:run-test': 1 });
	expect(await jobs.wait('w', 'test', 0)).toEqual({
		name: 'test',
		status: 'finished',
		exitCode: 1,
		output: null
	});
});

it('returns on timeout or stop without restarting the task or leaving a listener behind', async () => {
	const { jobs, terminals, reads, started } = setup([task('test', { command: 'check' })]);
	const stopped = { name: 'test', status: 'stopped' };
	expect(await jobs.wait('w', 'test', 1_000)).toEqual(stopped);
	await jobs.run('w', ['test'], { test: 'check' });
	vi.useFakeTimers();
	try {
		const waiting = jobs.wait('w', 'test', 500);
		await vi.advanceTimersByTimeAsync(500);
		expect(await waiting).toEqual({ name: 'test', status: 'running' });
		const again = jobs.wait('w', 'test', 10_000);
		await jobs.stop('w', 'test');
		expect(await again).toEqual(stopped);
		expect(vi.getTimerCount()).toBe(0);
		terminals.reconcile(['w:run-test'], { 'w:run-test': 0 });
		expect(reads).toEqual([]);
		expect(started).toEqual(['test']);
	} finally {
		vi.useRealTimers();
	}
});

it('does not return an earlier exit code while a new task is starting', async () => {
	const checking = Promise.withResolvers<void>();
	const resume = Promise.withResolvers<void>();
	const { jobs, terminals } = setup([task('test', { command: 'check' })], (request) => {
		if (request.kind !== 'jobPort') return;
		checking.resolve();
		return resume.promise;
	});
	terminals.reconcile(['w:run-test'], { 'w:run-test': 0 });
	const run = jobs.run('w', ['test'], { test: 'check' });
	await checking.promise;
	expect(await jobs.wait('w', 'test', 0)).toEqual({ name: 'test', status: 'running' });
	const waiting = jobs.wait('w', 'test', 1_000);
	resume.resolve();
	await run;
	terminals.ended('w:run-test', 2);
	expect(await waiting).toMatchObject({ status: 'finished', exitCode: 2 });
});

it('rejects unknown tasks, scripts and links without reading a terminal', async () => {
	const { jobs, reads } = setup([task('site', { href: 'https://example.com' })]);
	for (const name of ['missing', 'setup', 'teardown', 'site']) {
		await expect(jobs.wait('w', name, 0)).rejects.toMatchObject({
			status: name === 'site' ? 400 : 404
		});
	}
	expect(reads).toEqual([]);
});

it('shares prerequisites, waits for all their ports, and opens the first link', async () => {
	const { jobs, started, checked, state } = setup([
		task('web', {
			command: 'web',
			ports: [
				{ name: 'http', port: 21100 },
				{ name: 'live', port: 21101 }
			]
		}),
		task('preview', {
			needs: ['web'],
			href: 'http://localhost:21102/preview'
		}),
		task('worker', { command: 'worker', needs: ['web'] })
	]);
	expect((await jobs.list('w')).tasks.every((task) => !task.running)).toBe(true);
	const seen = { web: 'web', worker: 'worker' };
	const run = () => jobs.run('w', ['preview', 'worker'], seen);
	expect(await run()).toEqual([
		{ name: 'preview', href: 'http://localhost:21102/preview' },
		{ name: 'worker' }
	]);
	expect(started).toEqual(['web', 'worker']);
	expect(
		(await jobs.list('w')).tasks.filter((task) => task.running).map((task) => task.name)
	).toEqual(['web', 'worker']);
	// web is up once both its ports answer; the worker, with none, at once
	expect(checked).toEqual([21100, 21101, 21102]);

	state.reachable = false;
	expect(await run()).toEqual([
		{ name: 'preview', problem: expect.stringContaining('21102') },
		{ name: 'worker' }
	]);
	expect(started).toEqual(['web', 'worker']); // what runs is reused
});

it('publishes dependency readiness before the requested task is up', async () => {
	const gates = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
	const checking = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
	const { jobs } = setup(
		[
			task('db', { command: 'db', ports: [{ name: 'db', port: 21100 }] }),
			task('web', { command: 'web', needs: ['db'], ports: [{ name: 'web', port: 21101 }] })
		],
		(request) => {
			if (request.kind !== 'portReady') return;
			const index = request.port - 21100;
			checking[index].resolve();
			return gates[index].promise;
		}
	);
	let starting: string[] = [];
	const unsubscribe = jobs.subscribe((id) => {
		starting = jobs.starting(id);
	});
	const run = jobs.run('w', ['web'], { db: 'db', web: 'web' });
	await checking[0].promise;
	expect(starting.sort()).toEqual(['db', 'web']);
	gates[0].resolve();
	await checking[1].promise;
	expect(starting).toEqual(['web']);
	gates[1].resolve();
	await run;
	expect(starting).toEqual([]);
	unsubscribe();
});

it('opens the URL of a task that runs, and of one that needs nothing at once', async () => {
	const { jobs, started } = setup([
		task('storybook', {
			command: 'storybook',
			ports: [{ name: 'http', port: 21100 }],
			href: 'http://localhost:21100/'
		}),
		task('storybook-docs', { href: 'http://localhost:21100/docs', needs: ['storybook'] }),
		task('handbook', { href: 'http://localhost:21101/' })
	]);
	expect(await jobs.run('w', ['storybook-docs', 'handbook'], { storybook: 'storybook' })).toEqual([
		{ name: 'storybook-docs', href: 'http://localhost:21100/docs' },
		{ name: 'handbook', href: 'http://localhost:21101/' }
	]);
	expect(started).toEqual(['storybook']);
});

it('opens a URL elsewhere than this machine without asking about its port', async () => {
	const { jobs, checked } = setup([
		task('mail', { href: 'https://mailpit.k8s.orb.local/' }),
		task('site', { href: 'http://example.com:21105/' })
	]);
	expect(await jobs.run('w', ['mail', 'site'], {})).toEqual([
		{ name: 'mail', href: 'https://mailpit.k8s.orb.local/' },
		{ name: 'site', href: 'http://example.com:21105/' }
	]);
	expect(checked).toEqual([]);
});

it('runs no command other than the one the person saw', async () => {
	const { jobs, started } = setup([task('web', { command: 'pnpm dev' })]);
	expect(await jobs.run('w', ['web'], { web: 'rm -rf /' })).toEqual([
		{ name: 'web', problem: expect.stringMatching(/^Review the command/) }
	]);
	expect(await jobs.run('w', ['gone'], {})).toEqual([
		{ name: 'gone', problem: 'There is no task "gone" any more' }
	]);
	expect(started).toEqual([]);
});

it.each(['jobPort', 'portReady'])('stops a launch during %s', async (kind) => {
	const checking = Promise.withResolvers<void>();
	const resume = Promise.withResolvers<void>();
	const { jobs, started } = setup(
		[
			task('web', { command: 'web', ports: [{ name: 'http', port: 21100 }] }),
			task('preview', { command: 'preview', needs: ['web'], href: 'http://localhost:21100/' })
		],
		(request) => {
			if (request.kind !== kind) return;
			checking.resolve();
			return resume.promise;
		}
	);
	const seen = { web: 'web', preview: 'preview' };
	const launch = jobs.run('w', ['preview'], seen);
	await checking.promise;
	await jobs.stop('w', 'web');
	expect(await launch).toEqual([{ name: 'preview', stopped: true }]);
	expect((await jobs.list('w')).tasks.every((task) => !task.running)).toBe(true);
	resume.resolve();
	expect(await jobs.run('w', ['preview'], seen)).toEqual([
		{ name: 'preview', href: 'http://localhost:21100/' }
	]);
	expect(started).toEqual(kind === 'jobPort' ? ['web', 'preview'] : ['web', 'web', 'preview']);
});

it('can still stop a prerequisite after canceling the task waiting for it', async () => {
	const checking = Promise.withResolvers<void>();
	const resume = Promise.withResolvers<void>();
	const { jobs, started } = setup(
		[task('web', { command: 'web' }), task('preview', { needs: ['web'], command: 'preview' })],
		(request) => {
			if (request.kind !== 'jobPort') return;
			checking.resolve();
			return resume.promise;
		}
	);
	const launch = jobs.run('w', ['preview'], { web: 'web', preview: 'preview' });
	await checking.promise;
	await jobs.stop('w', 'preview');
	expect(await launch).toEqual([{ name: 'preview', stopped: true }]);
	await jobs.stop('w', 'web');
	resume.resolve();
	await jobs.list('w');
	expect(started).toEqual([]);
});
