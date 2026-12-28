import { createHash } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import {
	CONFIG_SETTINGS,
	type Changes,
	type Harness,
	type Preset,
	type RepoConfig,
	type Upstream
} from '@geordi/protocol';
import { error } from '@sveltejs/kit';
import { describe, expect, it, vi } from 'vitest';
import { EventStore, type GeordiEvent } from './events/index.ts';
import { createLinkedIssues } from './linked-issues.ts';
import { handleMcp } from './mcp.ts';
import { createRepos } from './repos.ts';
import { createWorkspaces } from './workspaces.ts';

function gitRepository() {
	const repoPath = mkdtempSync(join(tmpdir(), 'geordi-repo-'));
	execFileSync('git', ['init', '-q', repoPath]);
	return repoPath;
}

function setup() {
	const repoPath = gitRepository();
	const store = new EventStore<GeordiEvent>(':memory:');
	const repos = createRepos(store);
	const workspaces = createWorkspaces(store, repos, () => true);
	const caller = workspaces.create({
		repoId: repos.register(repoPath).id,
		agent: 'claude',
		settings: { model: 'opus', effort: 'high' },
		prompt: 'Lead'
	});
	/** What a daemon would offer; `null` as if none were connected. */
	const offered: { current: Harness[] | null } = {
		current: [
			{
				agent: 'claude',
				models: [
					{ id: 'opus', name: 'Opus', efforts: ['low', 'medium', 'high'] },
					{ id: 'haiku', name: 'Haiku', efforts: ['low'] }
				],
				efforts: ['low', 'medium', 'high'],
				permissionModes: ['auto', 'sandboxed', 'full-access']
			},
			{
				agent: 'codex',
				models: [{ id: 'gpt-5', name: 'GPT-5', efforts: ['minimal', 'high'] }],
				efforts: ['high'],
				permissionModes: ['auto', 'sandboxed', 'full-access']
			}
		]
	};

	const config: { current: RepoConfig } = {
		current: {
			tasks: [
				{
					name: 'web',
					command: 'pnpm dev',
					approved: true,
					ports: [{ name: 'http', port: 20000 }],
					href: 'http://localhost:20000/',
					needs: [],
					default: true
				}
			],
			setup: { command: 'pnpm install', approved: true },
			teardown: null,
			ports: { first: 20000, count: 10 },
			problem: null,
			source: 'workspace',
			file: '.geordi.yml'
		}
	};
	/** The repository's agents, as a daemon would read them; set per test. */
	const presets: { current: Preset[] } = { current: [] };
	/** How worktrees stand, as a daemon would say; set per test. None: no daemon can say. */
	const standings = new Map<string, { changes: Changes; upstream: Upstream | null }>();
	/** Archiving needs a daemon in real life; here it just happens, and is noted. */
	const archived: string[] = [];
	const issues = createLinkedIssues({
		workspaces,
		locate: async (url) => {
			const [, repoUrl, number] = /^(https:\/\/forge\.test\/\w+)\/issues\/(\d+)$/.exec(url) ?? [];
			return repoUrl ? { kind: 'issue', number, url, repoUrl } : null;
		},
		/** Each repository is at its name there. */
		address: async (repoId) => `https://forge.test/${repos.get(repoId).id.replace(/\W/g, '')}`,
		load: async () => ({
			issue: { title: 'Slow', state: 'open' },
			refreshAfterMs: 60_000,
			staleAfterMs: 60_000
		}),
		budget: async () => ({ host: 'forge.test', atOnce: Infinity, perHour: Infinity })
	});
	const agents = {
		...workspaces.agents,
		linkedIssues: (actor: string, id?: string) =>
			workspaces.agents.linkedIssues(actor, id).map(issues.describe),
		linkIssue: (actor: string, url: string) => issues.link(actor, url, actor),
		unlinkIssue: (actor: string, url: string) => issues.unlink(actor, url, actor),
		jobs: {
			list: vi.fn(async () => ({
				tasks: config.current.tasks.map((task) => ({ ...task, running: false })),
				problem: null
			})),
			run: vi.fn(async () => [{ name: 'web' }]),
			wait: vi.fn(async () => ({
				name: 'web',
				status: 'finished' as const,
				exitCode: 0,
				output: 'Done'
			})),
			stop: vi.fn(async () => {})
		},
		archive: async (actor: string, id: string) => {
			workspaces.archive(id, actor);
			archived.push(id);
		},
		/** What a daemon would read; set per test. */
		configuration: async () => config.current,
		standing: async (worktreeId: string) => {
			const standing = standings.get(worktreeId);
			if (!standing) throw error(502, 'No daemon is connected');
			return standing;
		},
		harnesses: () => offered.current,
		continueWorkspace: vi.fn(async () => ({
			branch: 'next',
			baseRef: 'origin/main',
			baseSha: 'abc'
		})),
		// a daemon would say first whether there is such a branch
		setBase: async (id: string, base: string | null) => workspaces.setBase(id, base, id),
		presets: vi.fn<
			(
				repoId: string,
				base?: string,
				fresh?: boolean
			) => Promise<{ presets: Preset[]; problem: string | null }>
		>(async () => ({ presets: presets.current, problem: null }))
	};

	let next = 0;
	const rpcAs = (actor: string) => async (method: string, params?: unknown) =>
		(await handleMcp(agents, actor, {
			jsonrpc: '2.0',
			id: ++next,
			method,
			params
		})) as { result?: unknown; error?: { code: number } };
	/** Calls a tool as `actor`; returns its parsed result, or its error text. */
	const callAs =
		(actor: string) =>
		async (name: string, args: unknown = {}) => {
			const { content, isError } = (await rpcAs(actor)('tools/call', { name, arguments: args }))
				.result as { content: { text: string }[]; isError: boolean };
			return isError ? { error: content[0].text } : JSON.parse(content[0].text);
		};
	const rpc = rpcAs(caller);
	const call = callAs(caller);
	/** Calls a tool whose result is text to read. */
	const read = async (name: string) =>
		((await rpc('tools/call', { name, arguments: {} })).result as { content: { text: string }[] })
			.content[0].text;
	return {
		store,
		repos,
		workspaces,
		agents,
		archived,
		caller,
		rpc,
		rpcAs,
		call,
		callAs,
		read,
		config,
		offered,
		presets,
		standings
	};
}

describe('preconfigured agents (FDR-026)', () => {
	const reviewer: Preset = {
		name: 'reviewer',
		label: 'Reviewer',
		description: 'Reviews a branch.',
		agent: 'codex',
		model: 'gpt-5',
		effort: 'high',
		instructions: 'Change nothing.'
	};

	it('lists them without their instructions', async () => {
		const { call, presets, agents, workspaces, caller } = setup();
		expect(await call('list_presets')).toEqual({ presets: [] });
		presets.current = [reviewer];
		const { instructions: _, ...listed } = reviewer;
		expect(await call('list_presets')).toEqual({ presets: [listed] });
		expect(agents.presets).toHaveBeenLastCalledWith(workspaces.get(caller).repoId);
		expect((await call('list_presets', { repository: 'nope' })).error).toMatch(/nope/);
	});

	it('starts one with its own agent, model and effort', async () => {
		const { call, presets, workspaces } = setup();
		presets.current = [reviewer];
		const child = await call('start_agent', { prompt: 'Review', preset: 'reviewer' });
		const started = workspaces.get(child.id);
		expect(started).toMatchObject({
			agent: 'codex',
			preset: { name: 'reviewer', label: 'Reviewer' },
			settings: { model: 'gpt-5', effort: 'high' }
		});
	});

	it('refuses an agent it does not know, or settings it decides', async () => {
		const { call, presets } = setup();
		expect((await call('start_agent', { prompt: 'x', preset: 'reviewer' })).error).toMatch(
			/the repository has none/
		);
		presets.current = [reviewer];
		expect((await call('start_agent', { prompt: 'x', preset: 'docs' })).error).toMatch(
			/no agent docs; the repository has reviewer/
		);
		expect(
			(await call('start_agent', { prompt: 'x', preset: 'reviewer', model: 'opus' })).error
		).toMatch(/decides agent, model and effort/);
	});
});

it('continues only the authenticated workspace and reports the new comparison base', async () => {
	const { call, caller, agents } = setup();
	expect((await call('continue_workspace', { workspace_id: 'other' })).error).toBeTruthy();
	expect(agents.continueWorkspace).not.toHaveBeenCalled();
	expect(await call('continue_workspace')).toEqual({
		branch: 'next',
		baseRef: 'origin/main',
		baseSha: 'abc'
	});
	expect(agents.continueWorkspace).toHaveBeenCalledWith(caller);
});

describe('setting the base', () => {
	it('lets an agent say which branch its work is compared with', async () => {
		const { workspaces, store, caller, rpc } = setup();
		const text = async (args: unknown) =>
			(
				(await rpc('tools/call', { name: 'set_base', arguments: args })).result as {
					content: { text: string }[];
				}
			).content[0].text;

		expect(await text({ branch: 'release/2' })).toMatch(/compared with release\/2/);
		expect(workspaces.get(caller).base).toBe('release/2');
		expect(store.readStream(`workspace:${caller}`).at(-1)).toMatchObject({
			type: 'workspace.based',
			actor: caller
		});

		expect(workspaces.get(caller).transcript.at(-1)).toMatchObject({
			kind: 'note',
			text: 'Base branch is now release/2, as Lead said'
		});

		expect(await text({})).toMatch(/main branch/);
		expect(workspaces.get(caller).base).toBeNull();
		expect(await text({ branch: '--force' })).toMatch(/not a branch name/);
	});
});

describe('naming workspaces', () => {
	it('rejects an empty cleaned title without using the naming opportunity', async () => {
		const { call } = setup();
		expect((await call('name_workspace', { title: ' "..." ' })).error).toMatch(/workspace name/);
		expect(await call('name_workspace', { title: 'FF-185' })).toEqual({ title: 'FF-185' });
	});

	it('lets an agent name its own workspace only once', async () => {
		const { workspaces, caller, call } = setup();
		expect(await call('name_workspace', { title: '  "Speed up the test suite."  ' })).toEqual({
			title: 'Speed up the test suite'
		});
		expect(workspaces.get(caller)).toMatchObject({ title: 'Speed up the test suite', named: true });

		expect((await call('name_workspace', { title: 'Second thoughts' })).error).toMatch(/already/);
		expect(workspaces.get(caller).title).toBe('Speed up the test suite');
	});

	it('lets an agent name the agents it starts', async () => {
		const { workspaces, caller, call } = setup();
		workspaces.record(caller, { kind: 'worktree', path: '/wt', branch: 'geordi/lead' });
		const named = await call('start_agent', {
			prompt: 'Look through the fixtures for anything that takes long to set up.',
			title: 'Find slow fixtures'
		});
		expect(workspaces.get(named.id)).toMatchObject({ title: 'Find slow fixtures', named: true });
		expect(() => workspaces.agents.name(named.id, 'Another name')).toThrow();
		workspaces.continued(named.id, 'next', named.id);
		expect(() => workspaces.agents.name(named.id, 'Speed up fixtures')).toThrow();

		// without one, it is named after its task, until someone knows better
		const unnamed = await call('start_agent', { prompt: 'Review the changes' });
		expect(workspaces.get(unnamed.id)).toMatchObject({ title: 'Review the changes', named: false });
	});
});

describe('choosing what an agent runs', () => {
	const begun = () => {
		const it = setup();
		it.workspaces.record(it.caller, { kind: 'worktree', path: '/wt', branch: 'geordi/lead' });
		const settingsOf = async (args: object) => {
			const started = await it.call('start_agent', { prompt: 'Review', ...args });
			return started.error ?? it.workspaces.get(started.id).settings;
		};
		return { ...it, settingsOf };
	};

	it('lists the models and effort levels on offer, per agent', async () => {
		const { rpc, offered } = begun();
		const describe = async () =>
			(
				(await rpc('tools/call', { name: 'list_models', arguments: {} })).result as {
					content: { text: string }[];
				}
			).content[0].text;
		const description = await describe();
		expect(description).toContain('- claude:\n  - opus (Opus): low, medium, high');
		expect(description).toContain('- codex:\n  - gpt-5 (GPT-5): minimal, high');

		offered.current = null;
		expect(await describe()).toMatch(/no daemon is connected/);
	});

	it('can start with only Codex installed and reports a missing provider before starting', async () => {
		const { settingsOf, offered } = begun();
		offered.current = offered.current!.filter((offer) => offer.agent === 'codex');
		expect(await settingsOf({})).toEqual({});
		expect(await settingsOf({ agent: 'claude' })).toBe('Provider claude is unavailable');
		offered.current = [];
		expect(await settingsOf({})).toBe('No providers are available');
	});

	it('runs an agent of the same kind as its parent, but for what was asked', async () => {
		const { settingsOf } = begun();
		expect(await settingsOf({})).toEqual({ model: 'opus', effort: 'high' });
		expect(await settingsOf({ effort: 'medium' })).toEqual({ model: 'opus', effort: 'medium' });
		// the parent's effort goes with another model only if it offers it
		expect(await settingsOf({ model: 'haiku' })).toEqual({ model: 'haiku' });
		// another kind inherits nothing
		expect(await settingsOf({ agent: 'codex' })).toEqual({});
		expect(await settingsOf({ agent: 'codex', model: 'gpt-5', effort: 'minimal' })).toEqual({
			model: 'gpt-5',
			effort: 'minimal'
		});
	});

	it('refuses an effort the model does not offer, and says what it does', async () => {
		const { settingsOf, offered } = begun();
		expect(await settingsOf({ model: 'haiku', effort: 'high' })).toBe(
			'haiku (claude) offers no effort high; it offers low'
		);
		expect(await settingsOf({ effort: 'max; rm -rf /' })).toMatch(/not an effort level/);
		// what is not known is not checked
		offered.current = null;
		expect(await settingsOf({ model: 'haiku', effort: 'high' })).toEqual({
			model: 'haiku',
			effort: 'high'
		});
	});
	it('lets a supervisor change its agent’s model and effort for its next turn', async () => {
		const { call, callAs, workspaces, caller } = begun();
		const child = await call('start_agent', { prompt: 'Build' });
		const send = (args: object) =>
			call('send_message', { workspace_id: child.id, message: 'Go on', ...args });

		// while it works, the change waits for its next turn, and so does the message
		expect((await send({ model: 'haiku', interrupt: true })).error).toMatch(/next turn/);
		await send({ model: 'haiku' });
		// the effort it had goes, since that model doesn't offer it
		expect(workspaces.get(child.id)).toMatchObject({
			settings: { model: 'haiku' },
			status: 'running',
			queue: ['Go on']
		});
		expect((await send({ effort: 'high' })).error).toMatch(/offers no effort high/);

		// idle, it starts a turn with the new settings
		workspaces.record(child.id, { kind: 'turn.completed' });
		workspaces.record(child.id, { kind: 'turn.completed' });
		await send({ model: 'opus', effort: 'low' });
		expect(workspaces.get(child.id).settings).toEqual({ model: 'opus', effort: 'low' });

		// an agent doesn't choose the model of the one it reports to
		expect(
			(
				await callAs(child.id)('send_message', {
					workspace_id: caller,
					message: 'Hi',
					model: 'haiku'
				})
			).error
		).toMatch(/only of agents that report to you/);
	});
});

describe('configuring the repository', () => {
	it('explains every setting there is, as plain text', async () => {
		const { read } = setup();
		const reference = await read('configuration_reference');
		expect(reference).toContain('# .geordi.yml');
		expect(reference).toContain('```yaml');
		for (const [key, { example }] of Object.entries(CONFIG_SETTINGS)) {
			expect(reference).toContain(`\`${key}\``);
			expect(reference).toContain(example);
		}
		expect(reference).toContain('check_configuration');
	});

	it('says which file applies, what it sets, and what is wrong with it', async () => {
		const { call, config } = setup();
		expect(await call('check_configuration')).toEqual({
			applies: 'the .geordi.yml in your working directory',
			problem: null,
			spare_ports: { first: 20000, count: 10 },
			tasks: [
				{
					name: 'web',
					command: 'pnpm dev',
					ports: [{ name: 'http', port: 20000 }],
					url: 'http://localhost:20000/',
					needs: [],
					default: true
				}
			],
			setup: 'pnpm install',
			teardown: null
		});

		// a command nobody has agreed to yet: the agent is told that it can't do that itself
		config.current.tasks[0].approved = false;
		expect((await call('check_configuration')).note).toMatch(/cannot agree/);

		const none = { tasks: [], setup: null, teardown: null, ports: { first: 20000, count: 10 } };
		// one by the old name says so
		config.current = {
			...none,
			problem: '.geordi.toml is no longer read: write its settings as YAML in .geordi.yml',
			source: 'workspace',
			file: '.geordi.toml'
		};
		expect(await call('check_configuration')).toMatchObject({
			applies: 'the .geordi.toml in your working directory',
			problem: expect.stringMatching(/no longer read/),
			tasks: []
		});

		config.current = { ...none, problem: null, source: null, file: null };
		expect((await call('check_configuration')).applies).toMatch(/^none/);

		// the sections, where there are any
		expect(await call('check_configuration')).not.toHaveProperty('sections');
		config.current = { ...config.current, sections: [{ path: 'docs', title: 'Docs' }] };
		expect((await call('check_configuration')).sections).toEqual([{ path: 'docs', title: 'Docs' }]);
	});

	it('shows the repository’s agents, and what of them is not on offer', async () => {
		const { call, config } = setup();
		const agent = { label: 'A', description: 'Does a.' };
		config.current = {
			...config.current,
			presets: [
				{
					...agent,
					name: 'fine',
					agent: 'claude',
					model: 'opus',
					effort: 'high',
					instructions: 'Hi.'
				},
				{ ...agent, name: 'guessed', agent: 'claude', model: 'claude-opus-4' },
				{ ...agent, name: 'harder', agent: 'claude', model: 'haiku', effort: 'high' },
				{ ...agent, name: 'elsewhere', agent: 'opencode' }
			]
		};
		const checked = await call('check_configuration');
		expect(checked.agents[0]).toEqual({
			name: 'fine',
			label: 'A',
			description: 'Does a.',
			provider: 'claude',
			model: 'opus',
			effort: 'high',
			instructions: '3 characters'
		});
		expect(checked.agent_problems).toEqual([
			'agents.guessed.model: claude offers no model claude-opus-4; it offers opus, haiku',
			'agents.harder.effort: haiku offers no effort high; it offers low',
			'agents.elsewhere: opencode is not available on this computer'
		]);
	});
});

describe('the agent API as an MCP server', () => {
	it('uses the shared worktree for task discovery and control', async () => {
		const { call, callAs, agents, caller } = setup();
		const child = await call('start_agent', { prompt: 'Check tasks', worktree: 'shared' });
		const act = callAs(child.id);
		expect((await act('list_tasks')).tasks[0].name).toBe('web');
		expect(agents.jobs.list).toHaveBeenCalledWith(caller);
		expect(await act('run_task', { name: 'web' })).toEqual({ name: 'web' });
		expect(agents.jobs.run).toHaveBeenCalledWith(caller, ['web'], { web: 'pnpm dev' });
		expect(await act('wait_for_task', { name: 'web' })).toEqual({
			name: 'web',
			status: 'finished',
			exitCode: 0,
			output: 'Done'
		});
		expect(agents.jobs.wait).toHaveBeenCalledWith(caller, 'web', 45_000);
		expect(await act('stop_task', { name: 'setup' })).toHaveProperty('error');
		expect(await act('stop_task', { name: 'web' })).toEqual({ stopped: 'web' });
		expect(agents.jobs.stop).toHaveBeenCalledWith(caller, 'web');
	});

	it('bounds task waits and only accepts a task name and timeout', async () => {
		const { agents, call, caller } = setup();
		for (const [seconds, ms] of [
			[0, 0],
			[1.5, 1500],
			[600, 45000]
		]) {
			await call('wait_for_task', { name: 'web', timeout_seconds: seconds });
			expect(agents.jobs.wait).toHaveBeenLastCalledWith(caller, 'web', ms);
		}
		for (const invalid of [
			{},
			{ name: 'web', workspace_id: 'other' },
			{ name: 'web', timeout_seconds: -1 },
			{ name: 'web', timeout_seconds: 601 }
		]) {
			expect(await call('wait_for_task', invalid)).toHaveProperty('error');
		}
		expect(agents.jobs.wait).toHaveBeenCalledTimes(3);
		expect(agents.jobs.run).not.toHaveBeenCalled();
	});

	it('introduces itself and lists its tools with JSON schemas', async () => {
		const { rpc } = setup();
		const init = await rpc('initialize', { protocolVersion: '2025-03-26' });
		expect(init.result).toMatchObject({
			protocolVersion: '2025-03-26',
			capabilities: { tools: {} },
			serverInfo: { name: 'geordi' }
		});

		const { tools } = (await rpc('tools/list')).result as {
			tools: { name: string; inputSchema: Record<string, unknown> }[];
		};
		expect(tools.find((tool) => tool.name === 'continue_workspace')).toMatchObject({
			description: expect.not.stringContaining('name_workspace')
		});
		expect(tools.map((tool) => tool.name)).toEqual([
			'start_agent',
			'list_presets',
			'list_models',
			'list_todos',
			'add_todo',
			'edit_todo',
			'check_todo',
			'move_todo',
			'remove_todo',
			'link_issue',
			'unlink_issue',
			'name_workspace',
			'continue_workspace',
			'set_base',
			'wait_for_agent',
			'list_agents',
			'list_repositories',
			'list_workspaces',
			'read_workspace',
			'answer_question',
			'forward_question',
			'send_message',
			'archive_agent',
			'list_tasks',
			'run_task',
			'wait_for_task',
			'stop_task',
			'configuration_reference',
			'check_configuration',
			'workspace_status',
			'stop_agent'
		]);
		for (const { inputSchema } of tools)
			expect(inputSchema.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
		expect(tools[0].inputSchema).toMatchObject({
			type: 'object',
			required: ['prompt'],
			properties: {
				worktree: { enum: ['own', 'shared'] },
				agent: { enum: ['claude', 'codex', 'opencode'] }
			}
		});
	});

	it('advertises the start locations and supervision scope available to each caller', async () => {
		const { caller, rpcAs, workspaces } = setup();
		const token = workspaces.access.issue('Client', [workspaces.get(caller).repoId!]);
		const external = workspaces.agents.authenticate(token)!;
		const catalog = async (actor: string) => {
			const { tools } = (await rpcAs(actor)('tools/list')).result as {
				tools: {
					name: string;
					description: string;
					inputSchema: { required?: string[]; properties: Record<string, unknown> };
				}[];
			};
			return Object.fromEntries(tools.map((tool) => [tool.name, tool]));
		};
		const repoTools = await catalog(caller);
		const clientTools = await catalog(external);
		for (const name of [
			'list_tasks',
			'run_task',
			'wait_for_task',
			'stop_task',
			'list_todos',
			'add_todo',
			'edit_todo',
			'check_todo',
			'move_todo',
			'remove_todo',
			'link_issue',
			'unlink_issue',
			'continue_workspace'
		]) {
			expect(clientTools).not.toHaveProperty(name);
		}
		expect(repoTools.start_agent.inputSchema.properties).toHaveProperty('repository');
		expect(repoTools.start_agent.inputSchema.properties).toHaveProperty('workspace');
		expect(clientTools.start_agent.inputSchema.required).toContain('repository');
		expect(clientTools.start_agent.inputSchema.properties.worktree).toMatchObject({ const: 'own' });
		expect(clientTools.start_agent.inputSchema.properties).not.toHaveProperty('workspace');
		expect(clientTools.send_message.description).toContain(
			'only your own direct or indirect descendants'
		);
		expect(repoTools.send_message.description).toContain('or to the agent you report to');
		expect(repoTools.archive_agent.description).toContain('earlier workspaces stay archived');
		expect(clientTools.workspace_status.inputSchema.required).toContain('workspace_id');
		expect(repoTools.workspace_status.inputSchema.required ?? []).not.toContain('workspace_id');
	});

	it('ignores notifications and rejects unknown methods', async () => {
		const { agents, caller, rpc } = setup();
		const notification = { jsonrpc: '2.0', method: 'notifications/initialized' } as const;
		expect(await handleMcp(agents, caller, notification)).toBeNull();
		expect(await rpc('resources/list')).toMatchObject({ error: { code: -32601 } });
	});

	it('starts, lists and waits for agents through tools', async () => {
		const { workspaces, caller, call } = setup();
		workspaces.record(caller, { kind: 'worktree', path: '/wt', branch: 'geordi/lead' });
		const child = await call('start_agent', { prompt: 'Review', worktree: 'shared' });
		expect(child).toMatchObject({ parentId: caller, sharesWorktree: true, status: 'running' });

		workspaces.record(child.id, { kind: 'text', text: 'LGTM' });
		workspaces.record(child.id, { kind: 'turn.completed' });
		expect(await call('wait_for_agent', { workspace_id: child.id })).toMatchObject({
			status: 'idle',
			reply: 'LGTM'
		});
		expect(await call('list_agents')).toHaveLength(1);
	});

	it('answers and forwards child requests by ID through the agent API', async () => {
		const { workspaces, caller, call } = setup();
		const child = await call('start_agent', { prompt: 'Run tests' });
		const request = {
			kind: 'question' as const,
			questions: [{ question: 'Which database?', options: [], multiSelect: false }]
		};
		for (const id of ['first', 'second']) workspaces.record(child.id, { ...request, id });
		const report = await call('wait_for_agent', { workspace_id: child.id });
		const [first, second] = report.parentQuestions;
		expect(
			await call('answer_question', {
				workspace_id: child.id,
				question_id: first.id,
				answers: ['SQLite']
			})
		).toMatchObject({ status: 'answered' });
		expect(
			await call('forward_question', { workspace_id: child.id, question_id: second.id })
		).toMatchObject({ status: 'forwarded' });
		expect(workspaces.forwardedQuestions(caller)).toMatchObject([
			{ workspaceId: child.id, id: 'second' }
		]);

		// the person may answer the parent in chat, which relays it
		expect(
			await call('answer_question', {
				workspace_id: child.id,
				question_id: second.id,
				answers: ['Postgres']
			})
		).toMatchObject({ status: 'answered' });
		expect(workspaces.forwardedQuestions(caller)).toEqual([]);
	});

	it('lets an agent archive the agents it started, and no others', async () => {
		const { workspaces, archived, caller, call } = setup();
		workspaces.record(caller, { kind: 'worktree', path: '/wt', branch: 'geordi/lead' });
		const child = await call('start_agent', { prompt: 'Build', worktree: 'own' });

		// still working
		expect((await call('archive_agent', { workspace_id: child.id })).error).toMatch(
			/Stop the agent/
		);
		workspaces.record(child.id, { kind: 'turn.completed' });
		expect(await call('archive_agent', { workspace_id: child.id })).toEqual({ archived: child.id });
		expect(archived).toEqual([child.id]);
		expect(await call('list_agents')).toEqual([]);

		// not its own, and not itself
		expect((await call('archive_agent', { workspace_id: caller })).error).toMatch(
			/not one of yours/
		);
	});

	it('reports problems as tool errors the agent can read', async () => {
		const { call } = setup();
		// a shared worktree has its own base already
		expect(
			await call('start_agent', { prompt: 'Build', worktree: 'shared', base: 'main' })
		).toEqual({ error: 'A base is for a new worktree; a shared one keeps its own' });
		expect((await call('start_agent', {})).error).toBe('Invalid input: Missing parameter prompt');
		expect((await call('read_workspace', { workspace_id: 7 })).error).toMatch(
			/^Invalid input: workspace_id: Invalid type/
		);
		// a misspelt parameter is refused, not quietly dropped
		expect(await call('start_agent', { prompt: 'Build', kind: 'codex' })).toEqual({
			error: 'Invalid input: Unknown parameter kind'
		});
		expect((await call('wait_for_agent', { workspace_id: 'nope' })).error).toMatch(/not found/);
		expect((await call('send_message', { workspace_id: 'nope', message: 'Hi' })).error).toMatch(
			/not found/
		);
		expect((await call('launch_missiles')).error).toMatch(/Unknown tool/);
	});
});

describe('workspace status', () => {
	const changes = (over: Partial<Changes> = {}): Changes => ({
		files: [],
		uncommitted: 0,
		branch: 'geordi/lead',
		unpushed: 0,
		landed: false,
		...over
	});
	const upstream = (pull: Partial<NonNullable<Upstream['pull']>> | null): Upstream => ({
		forge: 'github',
		repo: 'acme/app',
		repoUrl: 'https://github.com/acme/app',
		branch: 'geordi/lead',
		pushed: true,
		createUrl: null,
		pull: pull && {
			number: '7',
			title: 'Speed up the tests',
			url: 'https://github.com/acme/app/pull/7',
			state: 'open',
			draft: false,
			base: 'main',
			checks: null,
			review: null,
			...pull
		}
	});
	const file = { path: 'a.ts', status: 'modified' } as Changes['files'][number];

	it("says how the caller's own workspace stands, and what to do next", async () => {
		const { caller, call, standings } = setup();
		standings.set(caller, {
			changes: changes({ files: [file] }),
			upstream: upstream({
				checks: { state: 'failure', total: 3, failed: 1, url: null }
			})
		});
		const status = await call('workspace_status');
		expect(status).toMatchObject({
			id: caller,
			branch: 'geordi/lead',
			standing: 'Checks failing',
			changes: { files: 1, uncommitted: 0 },
			upstream: { pull: { number: '7', checks: { state: 'failure', total: 3, failed: 1 } } }
		});
		expect(status.next.map((step: { id: string }) => step.id)).toEqual(['fix-checks']);
		expect(status.next[0].prompt).toMatch(/checks on pull request #7 are failing/);
	});

	it('leaves out the prompt of a step the person takes', async () => {
		const { caller, call, standings } = setup();
		standings.set(caller, { changes: changes({ files: [file] }), upstream: upstream({}) });
		expect(await call('workspace_status')).toMatchObject({
			standing: 'Ready to merge',
			next: [{ id: 'merge-pull', label: 'Merge PR' }]
		});
		expect((await call('workspace_status')).next[0]).not.toHaveProperty('prompt');
	});

	it('says whether the person put a workspace aside, there and in the list', async () => {
		const { workspaces, caller, call, standings } = setup();
		standings.set(caller, { changes: changes({}), upstream: null });
		expect(await call('workspace_status')).toMatchObject({ inactive: false });
		workspaces.setSnooze(caller, 'indefinitely');
		expect(await call('workspace_status')).toMatchObject({
			inactive: true,
			snoozedUntil: 'indefinitely'
		});
		expect(await call('list_workspaces')).toContainEqual(
			expect.objectContaining({ id: caller, inactive: true })
		);
	});

	it('reports standings across the repository', async () => {
		const { workspaces, caller, call, standings } = setup();
		workspaces.record(caller, { kind: 'worktree', path: '/wt', branch: 'geordi/lead' });
		const child = await call('start_agent', { prompt: 'Review', worktree: 'shared' });
		// it works in the caller's worktree: how that stands is how it stands
		standings.set(caller, { changes: changes({ uncommitted: 2 }), upstream: null });
		expect(await call('workspace_status', { workspace_id: child.id })).toMatchObject({
			id: child.id,
			standing: 'Uncommitted changes',
			upstream: null,
			next: [{ id: 'commit' }]
		});

		const stranger = workspaces.create({
			repoId: workspaces.get(caller).repoId,
			agent: 'claude',
			settings: {},
			prompt: 'Unrelated'
		});
		standings.set(stranger, { changes: changes({ uncommitted: 1 }), upstream: null });
		expect(await call('workspace_status', { workspace_id: stranger })).toMatchObject({
			id: stranger
		});
	});

	it('says so when no daemon can tell', async () => {
		const { call } = setup();
		expect((await call('workspace_status')).error).toMatch(/No daemon/);
	});
});

describe('installation-wide workspace access', () => {
	it('lets agents read and wait on peers across repositories, but not message them', async () => {
		const { repos, workspaces, caller, call } = setup();
		const repoId = repos.register(gitRepository()).id;
		const peer = workspaces.create({ repoId, agent: 'codex', prompt: 'Review the change' });
		expect(await call('list_workspaces')).toEqual(
			expect.arrayContaining([expect.objectContaining({ id: peer, repoId })])
		);
		expect((await call('read_workspace', { workspace_id: peer })).turns.at(-1)).toMatchObject({
			message: 'Review the change',
			reply: ''
		});
		workspaces.record(peer, { kind: 'turn.completed' });
		expect(await call('wait_for_agent', { workspace_id: peer })).toMatchObject({ status: 'idle' });

		expect(
			(await call('send_message', { workspace_id: peer, message: 'Which version?' })).error
		).toMatch(/only the agents that report to you/);
		expect(workspaces.get(peer).status).toBe('idle');
		expect((await call('send_message', { workspace_id: caller, message: 'Me' })).error).toMatch(
			/only the agents that report to you/
		);
		expect((await call('start_agent', { workspace: peer, prompt: 'Review' })).error).toMatch(
			/not one of yours/
		);
		expect((await call('stop_agent', { workspace_id: peer })).error).toBeTruthy();
		expect((await call('archive_agent', { workspace_id: peer })).error).toBeTruthy();
	});

	it('lets agents message along their own line: descendants down, their parent up', async () => {
		const { workspaces, caller, call, callAs } = setup();
		workspaces.record(caller, { kind: 'worktree', path: '/wt', branch: 'geordi/lead' });
		const child = await call('start_agent', { prompt: 'Split the work', worktree: 'shared' });
		const grandchild = await callAs(child.id)('start_agent', {
			prompt: 'Do a part',
			workspace: child.id
		});
		const sibling = await call('start_agent', { prompt: 'Other work', worktree: 'shared' });
		for (const { id } of [child, grandchild, sibling])
			workspaces.record(id, { kind: 'turn.completed' });

		expect(
			await call('send_message', { workspace_id: grandchild.id, message: 'Also the docs' })
		).toMatchObject({ status: 'running' });
		expect(workspaces.get(grandchild.id).transcript.at(-1)).toMatchObject({
			from: caller,
			text: 'Also the docs'
		});

		const fromChild = callAs(child.id);
		expect(
			(await fromChild('send_message', { workspace_id: sibling.id, message: 'Hi' })).error
		).toMatch(/only the agents that report to you/);
		await fromChild('send_message', { workspace_id: caller, message: 'Which approach?' });
		expect(workspaces.get(caller).childSenders?.[child.id]).toBe(workspaces.get(child.id).title);
		expect(workspaces.get(caller).transcript.at(-1)).toMatchObject({
			from: child.id,
			text: 'Which approach?'
		});
		await fromChild('send_message', {
			workspace_id: caller,
			message: 'Next task',
			interrupt: false
		});
		expect(workspaces.get(caller).queue).toEqual(['Next task']);

		const fromGrandchild = callAs(grandchild.id);
		expect(
			(await fromGrandchild('send_message', { workspace_id: caller, message: 'Hi' })).error
		).toMatch(/only the agents that report to you/);
	});

	it('starts a child from the target repository base in its own worktree', async () => {
		const { store, repos, workspaces, caller, call } = setup();
		const repo = repos.register(gitRepository());
		const task = { prompt: 'Update the client', repository: repo.id };
		expect((await call('start_agent', { ...task, worktree: 'shared' })).error).toMatch(/shared/);
		const child = await call('start_agent', task);
		expect(workspaces.get(child.id)).toMatchObject({
			parentId: caller,
			repoId: repo.id,
			worktreeId: child.id,
			base: null
		});
		const reviewer = await call('start_agent', {
			workspace: child.id,
			prompt: 'Review the client changes'
		});
		expect(reviewer).toMatchObject({ parentId: caller, sharesWorktree: true });
		const replay = createWorkspaces(store, repos, () => true);
		expect(replay.ref(reviewer.id)).toEqual(replay.ref(child.id));
		expect(replay.ref(child.id)).toEqual({
			repoPath: repo.path,
			worktreeParent: repo.id,
			worktreeId: child.id
		});
		expect(replay.agents.get(caller, child.id)).toMatchObject({ parentId: caller });
	});

	it('reads archived pages without restarting the agent', async () => {
		const { workspaces, caller, call } = setup();
		workspaces.record(caller, { kind: 'worktree', path: '/wt', branch: 'geordi/lead' });
		const { id: peer } = await call('start_agent', { prompt: 'First', worktree: 'shared' });
		workspaces.record(peer, { kind: 'turn.completed' });
		for (let i = 0; i < 50; i++) {
			workspaces.agents.send(caller, peer, `Again ${i}`, false);
			workspaces.record(peer, { kind: 'text', text: 'Thinking' });
			workspaces.record(peer, { kind: 'text', text: `Done ${i}` });
			workspaces.record(peer, { kind: 'turn.completed' });
		}
		workspaces.archive(peer);
		expect((await call('list_workspaces')).map((w: { id: string }) => w.id)).not.toContain(peer);
		expect(await call('list_workspaces', { include_archived: true })).toContainEqual(
			expect.objectContaining({ id: peer, archivedAt: expect.any(String) })
		);
		const latest = await call('read_workspace', { workspace_id: peer });
		expect(latest.turns).toHaveLength(50);
		expect(latest.turns.at(-1)).toMatchObject({ message: 'Again 49', reply: 'Done 49' });
		expect(
			(await call('read_workspace', { workspace_id: peer, before: latest.before })).turns
		).toMatchObject([{ message: 'First', reply: '' }]);
	});

	it('uses one external token across the repositories it was granted, retains it on replay, and honors revocation', async () => {
		const { store, repos, workspaces, agents, rpcAs, callAs, caller } = setup();
		const otherRepo = repos.register(gitRepository()).id;
		const hiddenRepo = repos.register(gitRepository()).id;
		const token = workspaces.access.issue('Release assistant', [
			workspaces.get(caller).repoId!,
			otherRepo
		]);
		const other = workspaces.create({ repoId: otherRepo, agent: 'codex', prompt: 'Test it' });
		const hidden = workspaces.create({ repoId: hiddenRepo, agent: 'codex', prompt: 'Secret' });
		const later = repos.register(gitRepository()).id;
		const actor = agents.authenticate(token)!;
		expect(actor).toBeTruthy();
		const call = callAs(actor);
		const { result } = (await rpcAs(actor)('tools/list')) as {
			result: { tools: { name: string }[] };
		};
		expect(await call('wait_for_task', { name: 'web' })).toEqual({
			error: 'Unknown tool: wait_for_task'
		});
		expect(result.tools.map((tool) => tool.name)).not.toEqual(
			expect.arrayContaining(['name_workspace'])
		);
		const listed = JSON.stringify(await call('list_workspaces'));
		for (const id of [caller, other]) {
			expect(listed).toContain(id);
			expect(await call('read_workspace', { workspace_id: id })).not.toHaveProperty('error');
		}

		// a repository it was not granted, or that was added later, doesn't exist for it
		expect(listed).not.toContain(hidden);
		const repoIds = (await call('list_repositories')).map((repo: { id: string }) => repo.id);
		expect(repoIds).toEqual(expect.arrayContaining([otherRepo]));
		expect(repoIds).not.toEqual(expect.arrayContaining([hiddenRepo]));
		expect(repoIds).not.toEqual(expect.arrayContaining([later]));
		for (const [tool, input] of [
			['read_workspace', { workspace_id: hidden }],
			['workspace_status', { workspace_id: hidden }],
			['wait_for_agent', { workspace_id: hidden, timeout_seconds: 0 }],
			['send_message', { workspace_id: hidden, message: 'Hi' }],
			['start_agent', { prompt: 'Fix it', repository: later }]
		] as const)
			expect((await call(tool, input)).error).toMatch(/not found|access to/);
		expect(workspaces.get(hidden).queue).toEqual([]);

		expect((await call('workspace_status')).error).toMatch(/Say which workspace/);
		expect((await call('stop_agent', { workspace_id: other })).error).toBeTruthy();

		// a person's agent at work is not turned around; the message waits for its turn to end
		expect(
			(await call('send_message', { workspace_id: other, message: 'Now', interrupt: true })).error
		).toMatch(/only interrupt agents you started/);
		await call('send_message', { workspace_id: other, message: 'Check the build' });
		expect(workspaces.get(other).queue).toEqual(['Check the build']);
		workspaces.record(other, { kind: 'turn.completed' });

		const replay = createWorkspaces(store, repos, () => true);
		expect(replay.agents.authenticate(token)).toBe(actor);
		expect(replay.get(other).transcript.at(-1)).toMatchObject({
			from: actor,
			senderName: 'Release assistant'
		});
		expect(JSON.stringify(store.readAll())).not.toContain(token);
		replay.access.revoke(actor);
		expect(replay.agents.authenticate(token)).toBeNull();
		expect(() => replay.access.revoke(actor)).toThrow();
	});

	it('lets an external client start agents in a repository, and supervise those', async () => {
		const { repos, workspaces, agents, archived, callAs } = setup();
		const repoId = repos.register(gitRepository()).id;
		const actor = agents.authenticate(workspaces.access.issue('Desktop', [repoId]))!;
		const call = callAs(actor);

		expect(await call('list_repositories')).toContainEqual(expect.objectContaining({ id: repoId }));
		expect((await call('start_agent', { prompt: 'Fix it' })).error).toMatch(/which repository/);
		expect(
			(await call('start_agent', { prompt: 'Fix it', repository: repoId, worktree: 'shared' }))
				.error
		).toMatch(/share/);

		const started = await call('start_agent', {
			prompt: 'Fix the flaky test',
			repository: repoId,
			agent: 'claude',
			model: 'haiku',
			title: 'Flaky test'
		});
		expect(started).toMatchObject({ parentId: null, status: 'running', title: 'Flaky test' });
		expect(workspaces.get(started.id)).toMatchObject({
			repoId,
			startedBy: actor,
			settings: { model: 'haiku' }
		});
		expect(workspaces.get(started.id).transcript[0]).toMatchObject({ senderName: 'Desktop' });
		expect((await call('list_agents')).map((agent: { id: string }) => agent.id)).toEqual([
			started.id
		]);

		await call('send_message', {
			workspace_id: started.id,
			message: 'Also the docs',
			interrupt: true
		});
		expect(workspaces.get(started.id).transcript.at(-1)).toMatchObject({ text: 'Also the docs' });
		await call('stop_agent', { workspace_id: started.id });
		workspaces.record(started.id, { kind: 'turn.failed', error: 'Stopped' });
		expect(await call('archive_agent', { workspace_id: started.id })).toEqual({
			archived: started.id
		});
		expect(archived).toEqual([started.id]);
	});
});

it('requires a fresh token for an older client, for one repository or all of them', () => {
	const { store, workspaces, caller } = setup();
	for (const repoId of [workspaces.get(caller).repoId, undefined]) {
		const id = `external:old-${repoId}`;
		const token = id + '.test';
		store.append({
			type: 'access.granted',
			stream: `access:${id}`,
			data: {
				id,
				name: 'Old client',
				...(repoId && { repoId }),
				digest: createHash('sha256').update(token).digest('hex')
			}
		});
		expect(workspaces.agents.authenticate(token)).toBeNull();
	}
	expect(workspaces.access.list()).toEqual([]);
});

it('issues tokens only for repositories that exist', () => {
	const { workspaces, caller } = setup();
	expect(() => workspaces.access.issue('None', [])).toThrow(
		expect.objectContaining({ status: 400 })
	);
	expect(() => workspaces.access.issue('Unknown', ['made-up'])).toThrow();
	const repoId = workspaces.get(caller).repoId!;
	workspaces.access.issue('Twice', [repoId, repoId]);
	expect(workspaces.access.list()).toEqual([
		expect.objectContaining({ name: 'Twice', repoIds: [repoId] })
	]);
});

it('keeps the agents an external client started to its repositories', async () => {
	const { repos, workspaces, agents, callAs, caller } = setup();
	const repoId = repos.register(gitRepository()).id;
	const actor = agents.authenticate(workspaces.access.issue('Desktop', [repoId]))!;
	const started = await callAs(actor)('start_agent', { prompt: 'Look around', repository: repoId });
	const child = callAs(started.id);
	expect(
		(await child('start_agent', { prompt: 'Build', repository: workspaces.get(caller).repoId }))
			.error
	).toMatch(/access to/);
	expect((await child('send_message', { workspace_id: caller, message: 'Hi' })).error).toMatch(
		/not found/
	);
	expect(JSON.stringify(await child('list_workspaces'))).not.toContain(caller);
	expect((await child('read_workspace', { workspace_id: caller })).error).toMatch(/not found/);
	expect(await child('read_workspace', { workspace_id: started.id })).not.toHaveProperty('error');
});

it('forgets a removed repository for good, though its ID is used again', () => {
	const { repos, workspaces, agents } = setup();
	const path = gitRepository();
	const repoId = repos.register(path).id;
	const actor = agents.authenticate(workspaces.access.issue('Desktop', [repoId]))!;
	repos.remove(repoId);
	expect(repos.register(path).id).toBe(repoId);
	expect(workspaces.access.reaches(actor, repoId)).toBe(false);
});

function setupTeam() {
	const context = setup();
	const { workspaces, caller } = context;
	const repoId = workspaces.summary(caller).repoId;
	const lead = workspaces.create({
		teamChat: true,
		repoId,
		agent: 'claude',
		roster: [
			{ name: 'lead', label: 'Lead', description: 'Plans work', agent: 'claude' },
			{ name: 'reviewer', label: 'Reviewer', description: 'Reviews work', agent: 'codex' }
		],
		prompt: 'Hello'
	});
	const peer = workspaces.teamChat(lead)!.members[1].id;
	return { ...context, repoId, lead, peer };
}

it('only lets the lead recruit, starts an assignment and retains it on removal', async () => {
	const { workspaces: w, lead, peer, callAs, call, config, store, repos } = setupTeam();
	const input = { prompt: 'Review the patch', preset: 'reviewer' };
	config.current.presets = [
		{
			name: 'reviewer',
			label: 'Reviewer',
			agent: 'codex',
			model: 'gpt-5',
			effort: 'high',
			description: 'Checks code'
		}
	];
	const before = store.readAll().length;
	expect((await callAs(peer)('add_agent', input)).error).toMatch(/Unknown tool/);
	expect((await call('add_agent', input)).error).toMatch(/Unknown tool/);
	expect((await callAs(lead)('add_agent', { ...input, worktree: 'own' })).error).toBeTruthy();
	expect((await callAs(lead)('add_agent', { ...input, preset: 'missing' })).error).toBeTruthy();
	expect(store.readAll()).toHaveLength(before);
	const { added } = await callAs(lead)('add_agent', input);
	expect(added.worktreeId).toBe(lead);
	expect(added.name).not.toBe('Reviewer');
	expect(w.get(added.id)).toMatchObject({
		parentId: lead,
		worktreeId: lead,
		agent: 'codex',
		settings: { model: 'gpt-5', effort: 'high' },
		status: 'running'
	});
	expect(w.teamChat(lead)?.threads?.some((t) => t.session === added.id)).toBe(true);
	expect(() => w.removeMember(lead, added.id, () => false)).toThrow();
	expect(() => w.removeMember(lead, lead, () => false)).toThrow();
	const first = store.readAll().findLast((e) => e.type === 'workspace.message');
	if (first?.type !== 'workspace.message' || !first.data.deliveryId)
		throw new Error('Missing delivery');
	w.record(added.id, { kind: 'message.received', id: first.data.deliveryId });
	w.record(added.id, { kind: 'turn.completed' });
	expect(() => w.removeMember(lead, added.id, () => true)).toThrow();
	w.removeMember(lead, added.id, () => false);
	const restored = createWorkspaces(store, repos, () => true);
	expect(restored.agents.readChat(lead).members.map((m) => m.id)).not.toContain(added.id);
	expect(restored.teamChat(lead)?.posts.at(-1)?.text).toBe(input.prompt);
	expect(restored.get(added.id).archivedAt).toBeTruthy();
	expect(restored.teamChat(lead)?.threads?.some((t) => t.session === added.id)).toBe(true);
	expect(
		restored
			.get(added.id)
			.transcript.some((item) => item.kind === 'user' && item.text.endsWith(input.prompt))
	).toBe(true);
	expect(() => restored.postToTeam(lead, 'Try again', [added.id])).toThrow();
});

it('creates an invited reviewer in the selected checkout only after validating every recipient', async () => {
	const { workspaces: w, lead, peer, callAs, agents } = setupTeam();
	const { worktreeId } = await callAs(lead)('post_message', {
		text: 'Develop',
		mentions: [peer],
		worktree: 'own'
	});
	const recruit = {
		choice: { agent: 'codex' as const, name: 'Ada', model: 'gpt-5' },
		offered: agents.harnesses()
	};
	const options = { recruit, reference: { worktree: worktreeId, branch: 'feature' } };
	expect(() => w.postToTeam(lead, 'Review', ['new:agent', 'missing'], options)).toThrow();
	expect(w.teamChat(lead)?.members).toHaveLength(2);
	w.postToTeam(lead, '@Ada Review', ['new:agent'], options);
	const member = w.teamChat(lead)!.members.find((m) => m.name === 'Ada')!;
	expect(member.worktreeId).toBe(worktreeId);
	expect(w.teamChat(lead)?.posts.at(-1)?.mentions).toEqual([member.id]);
	expect(() => w.postToTeam(lead, '@Ada Review', ['new:agent'], options)).toThrow();
	expect(w.teamChat(lead)?.members).toHaveLength(3);
	expect(() => w.removeMember(lead, peer, () => false)).toThrow();
});

it('keeps assignments in the team, including calls from other sessions and older clients', async () => {
	const { workspaces, store, repos, agents, callAs, repoId, lead, peer } = setupTeam();
	const other = repos.register(gitRepository());
	const { worktreeId } = await callAs(lead)('post_message', {
		text: 'Check the release',
		mentions: [peer],
		worktree: 'own'
	});
	const before = store.readAll().length;
	for (const target of [
		{},
		{ worktree: 'shared' },
		{ repository: repoId, worktree: 'own' },
		{ workspace: lead },
		{ workspace: peer, repository: other.id },
		{ preset: 'reviewer' },
		{ preset: 'reviewer', workspace: worktreeId, repository: other.id }
	]) {
		const result = await callAs(lead)('start_agent', { prompt: 'Review', ...target });
		expect(result.error).toMatch(/another repository.*post_message/);
	}
	for (const caller of [peer, worktreeId]) {
		expect((await callAs(caller)('start_agent', { prompt: 'Help' })).error).toMatch(/post_message/);
	}
	expect(agents.presets).not.toHaveBeenCalled();
	expect(store.readAll()).toHaveLength(before);
	expect(workspaces.teamChat(lead)?.members.map((m) => m.name)).toEqual(['Lead', 'Reviewer']);
	expect(await callAs(lead)('list_presets')).toEqual({ presets: [] });
	await callAs(lead)('list_presets', { repository: repoId });
	expect(agents.presets).toHaveBeenCalledWith(repoId);
});

it('shows cross-repository assignments as threads without giving the agent team tools', async () => {
	const { workspaces, repos, store, agents, presets, callAs, lead } = setupTeam();
	const call = callAs(lead);
	const repo = repos.register(gitRepository());
	expect(await call('list_repositories')).toContainEqual(expect.objectContaining({ id: repo.id }));
	presets.current = [
		{ name: 'reviewer', label: 'Reviewer', agent: 'codex', description: 'Review' }
	];
	const task = { prompt: 'Review the client', repository: repo.id };
	expect((await call('start_agent', { ...task, worktree: 'shared' })).error).toMatch(/shared/);
	const child = await call('start_agent', { ...task, preset: 'reviewer', base: 'release' });
	expect(agents.presets).toHaveBeenCalledWith(repo.id, 'release', true);
	expect(child).toMatchObject({ parentId: lead, sharesWorktree: false, agent: 'codex' });
	expect(workspaces.get(child.id)).toMatchObject({
		repoId: repo.id,
		worktreeId: child.id,
		base: 'release'
	});
	workspaces.record(child.id, { kind: 'text', text: 'Ready' });
	workspaces.record(child.id, { kind: 'turn.completed' });
	expect(await call('wait_for_agent', { workspace_id: child.id })).toMatchObject({
		status: 'idle',
		reply: 'Ready'
	});
	const replay = createWorkspaces(store, repos, () => true);
	expect(replay.agents.get(lead, child.id).parentId).toBe(lead);
	expect(replay.agents.inTeam(child.id)).toBe(false);
	expect(replay.agents.readChat(lead).members).toHaveLength(2);
	expect(() => replay.agents.readChat(child.id)).toThrow(expect.objectContaining({ status: 409 }));
	expect(() => replay.agents.postMessage(lead, 'Try', [child.id])).toThrow(
		expect.objectContaining({ status: 400 })
	);
	expect(() => replay.agents.postMessage(lead, 'Try', [lead], { worktree: child.id })).toThrow(
		expect.objectContaining({ status: 400 })
	);
	const chat = replay.teamChat(lead)!;
	expect(chat.members).toHaveLength(3);
	expect(chat.members).toContainEqual(
		expect.objectContaining({ id: child.id, repoId: repo.id, worktreeId: child.id })
	);
	expect(chat.handoffs).toMatchObject([{ author: lead, mentions: [child.id], text: task.prompt }]);
	expect(chat.threads).toContainEqual(
		expect.objectContaining({ session: child.id, post: chat.handoffs![0].seq })
	);
	replay.replyInThread(child.id, chat.handoffs![0].seq, 'Please check again');
	expect(replay.get(child.id).status).toBe('running');
});

describe('starting in another repository (FDR-026)', () => {
	const boss: Preset = {
		name: 'boss',
		label: 'Boss',
		description: 'Leads',
		agent: 'codex',
		model: 'gpt-5',
		effort: 'high'
	};
	const reviewer: Preset = { ...boss, name: 'reviewer', label: 'Reviewer', effort: 'minimal' };

	function elsewhere() {
		const context = setupTeam();
		const { repos, workspaces, agents, presets, caller, lead } = context;
		const repo = repos.register(gitRepository());
		const token = workspaces.access.issue('Desktop', [repo.id]);
		presets.current = [boss, reviewer];
		return {
			...context,
			repo,
			task: { prompt: 'Update the client', repository: repo.id },
			callers: { team: lead, classic: caller, external: agents.authenticate(token)! }
		};
	}

	it.each(['team', 'classic', 'external'] as const)(
		'gives the task of a %s caller to the lead agent on the branch work starts from',
		async (who) => {
			const { workspaces, agents, callAs, callers, repo, task } = elsewhere();
			const child = await callAs(callers[who])('start_agent', { ...task, base: 'release' });
			expect(agents.presets).toHaveBeenCalledExactlyOnceWith(repo.id, 'release', true);
			expect(workspaces.get(child.id)).toMatchObject({
				repoId: repo.id,
				base: 'release',
				agent: 'codex',
				preset: { name: 'boss', label: 'Boss' },
				settings: { model: 'gpt-5', effort: 'high' }
			});
		}
	);

	it('lets the caller choose another agent, or a model without a role', async () => {
		const { workspaces, agents, callAs, callers, task } = elsewhere();
		const call = callAs(callers.team);
		const reviewing = await call('start_agent', { ...task, preset: 'reviewer' });
		expect(workspaces.get(reviewing.id).preset?.name).toBe('reviewer');
		agents.presets.mockClear();
		for (const choice of [{ agent: 'claude' }, { model: 'haiku' }, { effort: 'low' }]) {
			const child = await call('start_agent', { ...task, ...choice });
			expect(workspaces.get(child.id).preset).toBeUndefined();
		}
		expect(agents.presets).not.toHaveBeenCalled();
	});

	it('leaves starts in the caller’s own repository and in existing workspaces alone', async () => {
		const { workspaces, agents, callAs, callers, repoId, task } = elsewhere();
		const call = callAs(callers.classic);
		const child = await call('start_agent', { ...task, model: 'haiku' });
		for (const target of [{}, { repository: repoId }, { workspace: child.id }]) {
			const started = await call('start_agent', { prompt: 'Review', ...target });
			expect(workspaces.get(started.id).preset).toBeUndefined();
		}
		expect(agents.presets).not.toHaveBeenCalled();
	});

	it('looks an agent up afresh only for a new worktree', async () => {
		const { workspaces, agents, callAs, callers, repoId, task } = elsewhere();
		const call = callAs(callers.classic);
		const child = await call('start_agent', { ...task, model: 'haiku' });
		for (const [target, repo, fresh] of [
			[{}, repoId, true],
			[{ worktree: 'shared' }, repoId, false],
			[{ workspace: child.id }, task.repository, false]
		] as const) {
			const started = await call('start_agent', {
				prompt: 'Review',
				preset: 'reviewer',
				...target
			});
			expect(workspaces.get(started.id).preset?.name).toBe('reviewer');
			expect(agents.presets).toHaveBeenLastCalledWith(repo, undefined, fresh);
		}
	});

	it.each([null, '.geordi.yml does not parse'])(
		'starts an agent like the caller where there is no lead (problem: %s)',
		async (problem) => {
			const { workspaces, agents, callAs, callers, task } = elsewhere();
			agents.presets.mockResolvedValue({ presets: [], problem });
			const child = await callAs(callers.team)('start_agent', task);
			expect(workspaces.get(child.id)).toMatchObject({ agent: 'claude', status: 'running' });
			expect(workspaces.get(child.id).preset).toBeUndefined();
		}
	);

	it('starts nothing when the agents cannot be looked up, or the repository is out of reach', async () => {
		const { store, repos, agents, callAs, callers, task } = elsewhere();
		const hidden = repos.register(gitRepository());
		const before = store.readAll().length;
		const call = callAs(callers.external);
		expect((await call('start_agent', { ...task, repository: hidden.id })).error).toMatch(
			/no repository/
		);
		expect(agents.presets).not.toHaveBeenCalled();
		agents.presets.mockImplementation(async () => error(502, 'No daemon is connected'));
		expect((await call('start_agent', task)).error).toMatch(/No daemon/);
		expect(store.readAll()).toHaveLength(before);
	});
});

it('serves the team tool catalogue and posts a public answer', async () => {
	const { lead: id, peer, caller, rpcAs, callAs } = setupTeam();
	const { tools } = (await rpcAs(id)('tools/list')).result as {
		tools: {
			name: string;
			description: string;
			inputSchema: { required?: string[]; properties: Record<string, unknown> };
		}[];
	};
	expect(tools.map((t) => t.name)).toEqual(expect.arrayContaining(['post_message', 'read_chat']));
	const start = tools.find((t) => t.name === 'start_agent')!;
	expect(start.description).toMatch(/only for another repository.*use post_message/);
	expect(start.inputSchema.required).toContain('repository');
	expect(start.inputSchema.properties.worktree).toMatchObject({ const: 'own' });
	expect(start.inputSchema.properties).not.toHaveProperty('workspace');
	expect(await callAs(id)('post_message', { text: 'Hello again' })).toEqual({
		posted: true,
		pinged: []
	});
	expect((await callAs(id)('read_chat')).messages.at(-1)).toMatchObject({
		author: id,
		text: 'Hello again'
	});
	const url = 'https://github.com/acme/demo/pull/42';
	await callAs(id)('post_message', { text: 'Opened ' + url, created_pulls: [url] });
	expect((await callAs(id)('read_chat')).messages.at(-1)).toMatchObject({
		author: id,
		createdPulls: [url]
	});
	const handoff = { text: 'Review the worktree and run tests', mentions: [peer] };
	for (const summary of ['   ', 'first\nsecond', 'a'.repeat(141)])
		expect(await callAs(id)('post_message', { ...handoff, summary })).toHaveProperty('error');
	await callAs(id)('post_message', { ...handoff, summary: '  Check the changes  ' });
	expect((await callAs(peer)('read_chat')).messages.at(-1)).toMatchObject({
		...handoff,
		author: id,
		summary: 'Check the changes'
	});
	const second = await callAs(id)('post_message', { ...handoff, worktree: 'own', base: 'topic' });
	expect(second).toMatchObject({ posted: true, worktreeId: expect.any(String) });
	const again = await callAs(id)('post_message', { ...handoff, worktree: second.worktreeId });
	expect(again.sessions).toEqual(second.sessions);
	expect(await callAs(second.sessions[0])('read_chat')).toMatchObject({
		you: peer,
		worktreeId: second.worktreeId,
		sessionId: second.sessions[0]
	});
	expect(await callAs(caller)('read_chat')).toHaveProperty('error');
});

it('lets a team link the issues it works on, and shows them to who may see them (FDR-031)', async () => {
	const { workspaces, repos, agents, callAs, standings, call: classic } = setup();
	const repoId = repos.list()[0].id;
	const url = (repo: string, number: number) =>
		`https://forge.test/${repo.replace(/\W/g, '')}/issues/${number}`;
	const lead = workspaces.create({
		repoId,
		agent: 'claude',
		teamChat: true,
		prompt: '',
		roster: ['Ada', 'Linus'].map((label) => ({
			name: label.toLowerCase(),
			label,
			agent: 'claude',
			description: label
		}))
	});
	const member = workspaces.teamChat(lead)!.members[1].id;
	standings.set(lead, { changes: { files: [] } as unknown as Changes, upstream: null });
	expect(await callAs(member)('link_issue', { url: url(repoId, 12) })).toMatchObject([
		{ url: url(repoId, 12), number: '12', repoId }
	]);
	expect(await callAs(lead)('link_issue', { issue: 12 })).toMatchObject({
		error: expect.stringMatching(/Unknown parameter issue|Missing parameter url/)
	});
	expect((await callAs(lead)('link_issue', { url: '#12' })).error).toMatch(/not the URL/);
	expect((await callAs(lead)('link_issue', { url: url('other', 1) })).error).toMatch(
		/not in a repository/
	);

	// an agent of the team in another repository brings in that one's issues, but links none itself
	const siteRepo = repos.register(gitRepository()).id;
	const child = await callAs(lead)('start_agent', {
		prompt: 'Update the site',
		repository: siteRepo,
		agent: 'claude'
	});
	expect((await callAs(child.id)('link_issue', { url: url(siteRepo, 3) })).error).toBeTruthy();
	expect(await callAs(lead)('link_issue', { url: url(siteRepo, 3) })).toHaveLength(2);
	expect((await callAs(member)('workspace_status')).issues).toMatchObject([
		{ number: '12', title: 'Slow', state: 'open' },
		{ number: '3', repoId: siteRepo }
	]);

	// a client sees those of the repositories it was granted, and changes none
	const token = workspaces.access.issue('Client', [repoId]);
	const client = callAs(agents.authenticate(token)!);
	expect((await client('workspace_status', { workspace_id: lead })).issues).toMatchObject([
		{ number: '12' }
	]);
	expect((await client('link_issue', { url: url(repoId, 1) })).error).toMatch(/Unknown tool/);
	expect((await client('unlink_issue', { url: url(repoId, 12) })).error).toMatch(/Unknown tool/);

	expect(await callAs(lead)('unlink_issue', { url: url(repoId, 12) })).toMatchObject([
		{ number: '3' }
	]);
	// a classic workspace has issues of its own
	expect(await classic('link_issue', { url: url(repoId, 5) })).toMatchObject([{ number: '5' }]);
});

it('shares a nested Todo outline across team sessions and replays edits in order', async () => {
	const { lead, peer, callAs, call, store, repos, workspaces } = setupTeam();
	const owner = callAs(lead),
		member = callAs(peer);
	expect(await owner('list_todos')).toEqual({ items: [], version: 0 });
	const [a] = (await owner('add_todo', { text: 'Plan' })).items;
	const [, b] = (await member('add_todo', { text: 'Review' })).items;
	const [, , c] = (await owner('add_todo', { parentId: a.id, text: 'Draft' })).items;
	await member('edit_todo', { id: c.id, text: 'Write' });
	await member('check_todo', { id: a.id, checked: true });
	const moved = await owner('move_todo', { id: b.id, parentId: a.id, beforeId: c.id });
	expect(moved.items).toMatchObject([
		{ ...a, checked: true },
		{ ...b, parentId: a.id },
		{ ...c, text: 'Write' }
	]);
	expect(await call('list_todos')).toEqual({ items: [], version: 0 });
	expect(await call('check_todo', { id: a.id, checked: false })).toHaveProperty('error');
	expect(await member('move_todo', { id: a.id, parentId: c.id })).toHaveProperty('error');
	expect(await owner('move_todo', { id: b.id, beforeId: c.id })).toHaveProperty('error');
	expect(await member('add_todo', { text: '   ' })).toHaveProperty('error');
	expect(await owner('edit_todo', { id: c.id, text: 'New', previous: 'Draft' })).toHaveProperty(
		'error'
	);
	expect(await owner('remove_todo', { id: a.id })).toHaveProperty('error');
	expect(moved.id).toBe(b.id);
	expect(workspaces.workspaceChat(lead)?.todos).toEqual({
		items: moved.items,
		version: moved.version
	});

	expect(store.readType('workspace.todo')).toHaveLength(6);
	expect((await owner('move_todo', { id: b.id, beforeId: a.id })).items[0]).toEqual(b);
	expect((await member('remove_todo', { id: a.id, subtree: true })).items).toEqual([b]);
	expect(createWorkspaces(store, repos, () => true).workspaceChat(lead)?.todos?.items).toEqual([b]);
});

it('edits todo descriptions independently of single-line titles', async () => {
	const { call, store, repos, caller } = setup();
	const { id } = await call('add_todo', { text: 'Plan', description: 'First line\nSecond line' });
	const renamed = await call('edit_todo', { id, text: 'Release' });
	expect(renamed.items[0].description).toBe('First line\nSecond line');
	expect(
		await call('edit_todo', { id, description: 'New', previousDescription: 'Old' })
	).toHaveProperty('error');
	expect(await call('edit_todo', { id, text: 'Two\nlines' })).toHaveProperty('error');
	expect(await call('edit_todo', { id })).toHaveProperty('error');
	expect((await call('edit_todo', { id, description: '' })).items[0]).not.toHaveProperty(
		'description'
	);
	await call('edit_todo', { id, description: 'Updated' });
	expect(
		createWorkspaces(store, repos, () => true).workspaceChat(caller)?.todos?.items[0]
	).toMatchObject({ text: 'Release', description: 'Updated' });
});
