import { error } from '@sveltejs/kit';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';
import { createLive } from './live.ts';
import { views, workspace, type WorkspaceLive, type WorkspaceUpdate, type View } from './views.ts';
import type { SessionModel } from '@geordi/protocol';
import type { WorktreeStanding } from './standings.ts';
import * as app from './app.ts';
import { EventStore, type GeordiEvent } from './events/index.ts';
import { createRepos } from './repos.ts';
import { createWorkspaces } from './workspaces.ts';
import { createArtifactFolders } from './artifact-folders.ts';
import { applyWorkspaceUpdate } from '../workspace-update.ts';

vi.mock('./app.ts', () => ({
	workspaces: vi.fn(),
	repos: () => ({ list: () => [] }),
	standings: () => ({
		sidebar: () => standing,
		state: () => standing,
		look: vi.fn(),
		get: () => standing,
		address: () => undefined,
		reported: () => undefined,
		referencePulls: () => [],
		subscribe: () => () => {}
	}),
	jobs: () => ({ subscribe: () => () => {}, starting: () => [] }),
	pullStats: () => ({
		get: () => undefined,
		subscribe: (notify: () => void) => {
			statsListeners.add(notify);
			return () => statsListeners.delete(notify);
		}
	}),
	linkedIssues: () => ({
		describe: (issue: object) => ({ ...issue, ...lookedUp }),
		subscribe: (notify: (team: string) => void) => {
			issueListeners.add(notify);
			return () => issueListeners.delete(notify);
		}
	}),
	hub: () => ({
		background: (id: string) => background.get(id) ?? [],
		harnesses: () => harnesses,
		operations: () => [],
		subscribe: () => () => {},
		followOperations: () => () => {},
		sessionModel: (id: string) => sessionModels.get(id),
		followSession: (notify: (id: string) => void) => {
			sessionListeners.add(notify);
			return () => sessionListeners.delete(notify);
		}
	}),
	artifactFolders: () => artifactFolders,
	watchers: () => ({ watch: watchTree, isWatched: () => false, state: watchState }),
	terminals: () => ({
		reconciled: true,
		skippedSetup: () => false,
		subscribe: () => () => {},
		running: () => [],
		finished: () => ({})
	})
}));
const watchState = vi.fn<() => { missing?: boolean; config?: object; version?: number } | null>(
	() => null
);
const request = vi.fn<(asked: object) => Promise<unknown>>(async () => null);
const watching = new Set<() => void>();
const watchTree = (_id: string, changed: () => void) => {
	watching.add(changed);
	return () => watching.delete(changed);
};
const artifactFolders = createArtifactFolders(
	{ watch: watchTree, state: () => watchState() as never },
	(id, folder) => request({ id, folder }) as never
);
let standing: WorktreeStanding | null = null;
const statsListeners = new Set<() => void>();
const issueListeners = new Set<(team: string) => void>();
let lookedUp = {};
const sessionListeners = new Set<(id: string) => void>();
let harnesses: [] | null = [];
const background = new Map<string, { type: string; id: string; label: string }[]>();
const sessionModels = new Map<string, SessionModel>();

/** Lets what is on its way arrive. */
const settled = () => new Promise((resolve) => setTimeout(resolve, 30));

let live: ReturnType<typeof createLive> | undefined;
afterEach(() => live?.close());

async function setup(options?: Pick<Parameters<typeof createLive>[0], 'views' | 'values'>) {
	/** A view whose value we can change, and say so. */
	const state = { count: 1, changed: () => {}, following: 0 };
	const attached: string[] = [];
	const outputs = new Map<string, (data: string, replay: boolean) => void>();
	live = createLive({
		port: 0,
		host: '127.0.0.1',
		allowed: new Set(['127.0.0.1', 'localhost']),
		token: 'let-me-in',
		views: {
			counter: (key) => ({ read: () => ({ key, count: state.count }) }),
			missing: () => ({
				read: () => {
					error(404, 'Workspace not found');
				}
			})
		},
		async *values<T>(view: View<T>, signal: AbortSignal) {
			state.following++;
			try {
				while (!signal.aborted) {
					yield view.read();
					await new Promise<void>((resolve) => {
						state.changed = resolve;
						signal.addEventListener('abort', () => resolve(), { once: true });
					});
				}
			} finally {
				state.following--;
			}
		},
		terminal(at, listener) {
			const name = `${at.workspaceId}:${at.terminal}`;
			attached.push(name);
			outputs.set(name, listener);
			listener('before', true);
			return () => attached.splice(attached.indexOf(name), 1);
		},
		...options
	});
	await settled();
	const address = `ws://127.0.0.1:${live.port()}`;

	async function connect(
		origin: string | null = 'http://127.0.0.1:7717',
		token: string | null = 'let-me-in'
	) {
		const socket = new WebSocket(
			token === null ? address : `${address}/?token=${token}`,
			origin ? { origin } : {}
		);
		const got: Record<string, unknown>[] = [];
		socket.on('message', (raw) => got.push(JSON.parse(String(raw))));
		const opened = await new Promise<boolean>((resolve) => {
			socket.on('open', () => resolve(true));
			socket.on('error', () => resolve(false));
		});
		return { socket, got, opened, say: (message: object) => socket.send(JSON.stringify(message)) };
	}
	return { state, attached, outputs, connect };
}

describe('live', () => {
	it('turns away pages that are not our own', async () => {
		const { connect } = await setup();
		expect((await connect('http://evil.example')).opened).toBe(false);
		expect((await connect(null)).opened).toBe(false); // no page at all
		expect((await connect('http://localhost:5173')).opened).toBe(true);

		// a page from this machine that is not the forge's: it does not have the token
		expect((await connect('http://localhost:3000', null)).opened).toBe(false);
		expect((await connect('http://localhost:3000', 'a-guess')).opened).toBe(false);
		expect((await connect('http://localhost:3000', 'let-me-ix')).opened).toBe(false);
		// as many characters as the token, but not as many bytes: turned away, not fallen over
		expect((await connect('http://127.0.0.1:7717', 'let-me-%C3%AFn')).opened).toBe(false);
		expect((await connect()).opened).toBe(true);
	});

	it('sends a view now and whenever it is another, under the number it was asked by', async () => {
		const { connect, state } = await setup();
		const { got, say } = await connect();
		say({ follow: 7, view: 'counter', key: 'a' });
		await settled();
		expect(got).toEqual([{ id: 7, value: { key: 'a', count: 1 } }]);

		state.changed(); // something happened, but not to this
		await settled();
		expect(got).toHaveLength(1);

		state.count = 2;
		state.changed();
		await settled();
		expect(got.at(-1)).toEqual({ id: 7, value: { key: 'a', count: 2 } });
	});

	it('follows pull counts after restoring a classic workspace in place', () => {
		const store = new EventStore<GeordiEvent>(':memory:');
		const domain = createWorkspaces(store, createRepos(store), () => true);
		vi.mocked(app.workspaces).mockReturnValue(domain);
		store.append({
			type: 'workspace.created',
			stream: 'workspace:old',
			data: { id: 'old', repoId: 'repo', title: 'Classic', agent: 'claude' }
		});
		domain.archive('old');
		const view = workspace('old');
		const changed = vi.fn();
		const stop = view.also(changed);
		try {
			view.read();
			domain.restore('old');
			expect(view.read().chat?.legacy).toBe(true);
			changed.mockClear();
			for (const notify of statsListeners) notify();
			expect(changed).toHaveBeenCalledOnce();
		} finally {
			stop();
			store.close();
		}
		expect(statsListeners.has(changed)).toBe(false);
	});
	it.each([true, false])(
		'keeps an individually restored conversation active until its owner returns (team: %s)',
		(team) => {
			const store = new EventStore<GeordiEvent>(':memory:');
			const repos = createRepos(store);
			const domain = createWorkspaces(store, repos, () => true);
			vi.mocked(app.workspaces).mockReturnValue(domain);
			const repoId = 'example';
			store.append({
				type: 'repo.registered',
				stream: 'repo:example',
				data: { id: repoId, name: repoId, path: '/example' }
			});
			for (const id of ['lead', 'peer']) {
				store.append({
					type: 'workspace.created',
					stream: `workspace:${id}`,
					data: {
						id,
						repoId,
						title: id,
						agent: 'claude',
						...(!team && id === 'peer' && { worktreeId: 'lead' }),
						...(team && { team: { root: 'lead', name: id } })
					}
				});
			}
			domain.send('peer', 'Keep this conversation');
			domain.record('peer', { kind: 'turn.completed' });
			domain.archive('peer');
			domain.archive('lead');
			const view = workspace('peer');
			expect(view.read().archivedAt).toBeTruthy();
			domain.restore('peer');
			const solo = view.read();
			expect(solo.archivedAt).toBeNull();
			expect(solo.activeChatId).toBeUndefined();
			expect(solo.chat).toBeUndefined();
			expect(
				views
					.navigation()
					.read()
					.workspaces.map((w) => w.id)
			).toEqual(['peer']);
			domain.send('peer', 'Continue here');
			expect(domain.get('peer').transcript).toEqual(
				expect.arrayContaining([
					expect.objectContaining({ text: 'Keep this conversation' }),
					expect.objectContaining({ text: 'Continue here' })
				])
			);
			expect(domain.get('lead').archivedAt).toBeTruthy();
			const [event] = store.append({
				type: 'workspace.restored',
				stream: 'workspace:lead',
				data: { id: 'lead' }
			});
			expect(view.affects(event)).toBe(true);
			expect(view.read().activeChatId).toBe('lead');
			expect(domain.workspaceChat('lead')?.members.some((m) => m.id === 'peer')).toBe(true);
			store.close();
		}
	);

	it('lists the open folders of .context as files change, and lets go of folded ones', async () => {
		const store = new EventStore<GeordiEvent>(':memory:');
		const { connect } = await setup({
			views: { artifacts: views.artifacts },
			values: (view, signal) => store.live(view.read, view.also, signal, view.affects)
		});
		const connection = await connect();
		const disk: Record<string, object | Error> = {
			'': { folders: ['shots'], files: [], cut: false },
			'shots/dark': { folders: [], files: ['a.png'], cut: false }
		};
		request.mockImplementation(async (asked) => {
			const listing = disk[(asked as { folder: string }).folder];
			if (listing instanceof Error) throw listing;
			return structuredClone(listing);
		});
		let version = 1;
		watchState.mockImplementation(() => ({ version }));
		const change = async () => {
			version++;
			for (const changed of watching) changed();
			await settled();
		};
		connection.say({ follow: 1, view: 'artifacts', key: 'w' });
		connection.say({ follow: 2, view: 'artifacts', key: 'w/shots/dark' });
		await settled();
		expect(request).toHaveBeenCalledWith({ id: 'w', folder: 'shots/dark' });
		const of = (id: number) =>
			connection.got.filter((frame) => frame.id === id).map((frame) => frame.value);
		expect(of(1)).toEqual([null, disk['']]);
		expect(of(2)).toEqual([null, disk['shots/dark']]);

		// another window is shown what is known, without asking
		const other = await connect();
		other.say({ follow: 1, view: 'artifacts', key: 'w/shots/dark' });
		await settled();
		expect(other.got.map((frame) => frame.value)).toEqual([disk['shots/dark']]);
		expect(request).toHaveBeenCalledTimes(2);

		// told of a worktree whose files did not change, nobody is asked
		request.mockClear();
		for (const changed of watching) changed();
		await settled();
		expect(request).not.toHaveBeenCalled();
		// only what is in a file changed: nothing is sent
		await change();
		expect(request).toHaveBeenCalledTimes(2);
		expect(connection.got).toHaveLength(4);
		// nobody could say: what was known stays
		const before = disk['shots/dark'];
		disk['shots/dark'] = new Error('No daemon');
		await change();
		expect(connection.got).toHaveLength(4);
		disk['shots/dark'] = { ...before, files: ['a.png', 'b.png'] };
		await change();
		expect(of(1)).toHaveLength(2);
		expect(of(2).at(-1)).toEqual(disk['shots/dark']);

		// changed again while it was being listed: it is listed once more
		const slow = Promise.withResolvers<unknown>();
		request.mockClear();
		request.mockReturnValueOnce(slow.promise);
		await change();
		await change();
		expect(request).toHaveBeenCalledTimes(3);
		slow.resolve(disk['']);
		await settled();
		expect(request).toHaveBeenCalledTimes(4);

		connection.say({ drop: 2 });
		other.say({ drop: 1 });
		await settled();
		expect(watching.size).toBe(1);
		request.mockClear();
		await change();
		expect(request.mock.calls).toEqual([[{ id: 'w', folder: '' }]]);
		connection.say({ drop: 1 });
		await settled();
		expect(watching.size).toBe(0);
		watchState.mockImplementation(() => null);
		store.close();
	});

	it('shares Todo edits in the workspace view without sending them in navigation', () => {
		const store = new EventStore<GeordiEvent>(':memory:');
		const domain = createWorkspaces(store, createRepos(store), () => true);
		vi.mocked(app.workspaces).mockReturnValue(domain);
		store.append({
			type: 'workspace.created',
			stream: 'workspace:lead',
			data: {
				id: 'lead',
				repoId: 'server',
				title: 'Release',
				agent: 'claude',
				team: { root: 'lead', name: 'Ada' }
			}
		});
		const view = workspace('lead');
		expect(view.read().chat?.todos).toBeUndefined();
		const { id } = domain.changeTodo('lead', { kind: 'add', text: 'Write release notes' });
		const [event] = store.readType('workspace.todo');
		expect(view.affects(event)).toBe(true);
		expect(event.actor).toBe('person');
		const first = view.read().chat?.todos;
		domain.agents.changeTodo('lead', { kind: 'check', id, checked: true });
		expect(first?.items[0].checked).toBe(false);
		expect(view.read().chat?.todos?.items[0]).toMatchObject({ id, checked: true });
		expect(views.navigation().read().workspaces[0]).not.toHaveProperty('todos');
		store.close();
	});

	it('shows linked issues as they are looked up, and their numbers in navigation (FDR-031)', () => {
		const store = new EventStore<GeordiEvent>(':memory:');
		const domain = createWorkspaces(store, createRepos(store), () => true);
		vi.mocked(app.workspaces).mockReturnValue(domain);
		store.append({
			type: 'workspace.created',
			stream: 'workspace:lead',
			data: {
				id: 'lead',
				repoId: 'server',
				title: 'Release',
				agent: 'claude',
				team: { root: 'lead', name: 'Ada' }
			}
		});
		const view = workspace('lead');
		const row = () => views.navigation().read().workspaces[0];
		expect(view.read().chat).not.toHaveProperty('issues');
		expect(row()).not.toHaveProperty('issues');
		const link = { url: 'https://forge.test/a/b/issues/12', number: '12', repoId: 'server' };
		const [linked] = store.append({
			type: 'workspace.issueLinked',
			stream: 'workspace:lead',
			data: { id: 'lead', ...link }
		});
		expect(view.affects(linked)).toBe(true);
		expect(view.read().chat!.issues).toEqual([link]);
		expect(row().issues).toEqual([{ repoId: 'server', number: '12' }]);

		const changed = vi.fn();
		const stop = view.also(changed);
		lookedUp = { title: 'Slow', state: 'open' };
		for (const listener of issueListeners) listener('another');
		expect(changed).not.toHaveBeenCalled();
		for (const listener of issueListeners) listener('lead');
		expect(changed).toHaveBeenCalledOnce();
		expect(view.read().chat!.issues).toEqual([{ ...link, title: 'Slow', state: 'open' }]);
		stop();
		expect(issueListeners.size).toBe(0);
		lookedUp = {};

		store.append({
			type: 'workspace.issueUnlinked',
			stream: 'workspace:lead',
			data: { id: 'lead', url: link.url }
		});
		expect(view.read().chat).not.toHaveProperty('issues');
		expect(row()).not.toHaveProperty('issues');
		store.close();
	});

	it('groups work in another repository under the same team from the first live message', () => {
		const store = new EventStore<GeordiEvent>(':memory:');
		const domain = createWorkspaces(store, createRepos(store), () => true);
		vi.mocked(app.workspaces).mockReturnValue(domain);
		store.append({
			type: 'workspace.created',
			stream: 'workspace:lead',
			data: {
				id: 'lead',
				repoId: 'server',
				title: 'Release',
				agent: 'claude',
				team: { root: 'lead', name: 'Ada' }
			}
		});
		const view = workspace('lead');
		const nav = views.navigation();
		expect(view.read().chat!.members).toHaveLength(1);
		store.append(
			{
				type: 'workspace.created',
				stream: 'workspace:child',
				data: {
					id: 'child',
					repoId: 'client',
					title: 'Update client',
					agent: 'codex',
					parentId: 'lead'
				}
			},
			{ actor: 'lead' }
		);
		const [event] = store.append(
			{
				type: 'workspace.message',
				stream: 'workspace:child',
				data: { id: 'child', text: 'Update client' }
			},
			{ actor: 'lead' }
		);
		expect(view.affects(event)).toBe(true);
		expect(nav.read().workspaces).toMatchObject([{ id: 'lead', working: true }]);
		const chat = view.read().chat!;
		expect(chat.members).toMatchObject([
			{ id: 'lead' },
			{ id: 'child', repoId: 'client', status: 'running' }
		]);
		expect(chat.threads).toMatchObject([{ session: 'child', input: event.seq }]);
		store.close();
	});

	it('shows a team at work between turns for a subagent, not for a background command', () => {
		const store = new EventStore<GeordiEvent>(':memory:');
		const domain = createWorkspaces(store, createRepos(store), () => true);
		vi.mocked(app.workspaces).mockReturnValue(domain);
		for (const id of ['lead', 'reviewer', 'second'])
			store.append({
				type: 'workspace.created',
				stream: `workspace:${id}`,
				data: {
					id,
					repoId: 'r',
					title: id,
					agent: 'claude',
					team:
						id === 'second'
							? { root: 'lead', name: 'reviewer', memberId: 'reviewer' }
							: { root: 'lead', name: id },
					...(id === 'reviewer' && { worktreeId: 'lead' })
				}
			});
		const nav = views.navigation();
		const chat = workspace('lead');
		const navChanged = vi.fn();
		const chatChanged = vi.fn();
		const stopNav = nav.also(navChanged);
		const stopChat = chat.also(chatChanged);
		const reviewer = () => chat.read().chat!.members.find((m) => m.id === 'reviewer')!;
		const row = () => nav.read().workspaces.find((w) => w.id === 'lead')!;
		// Its work has landed everywhere: the team could be archived.
		standing = {
			changes: { branch: 'rooms', files: [], uncommitted: 0, unpushed: 0, landed: true },
			unavailable: null,
			missing: false,
			upstreamProblem: null,
			checking: false,
			version: 1,
			upstream: null
		};
		try {
			for (const session of ['reviewer', 'second']) {
				domain.record(session, { kind: 'turn.started' });
				background.set(session, [{ type: 'subagent', id: 'child', label: 'private task' }]);
				domain.record(session, { kind: 'turn.completed' });
				expect(row()).toMatchObject({ working: true, outcome: null, actions: [] });
				expect(reviewer()).toMatchObject({ status: 'idle', subagentCount: 1 });

				background.set(session, [{ type: 'terminal', id: 'terminal', label: 'private command' }]);
				for (const notify of sessionListeners) notify(session);
				// Nobody is at work, but the result will wake the agent: not told as finished yet.
				// Archiving would end the command, so it is not offered.
				expect(row()).toMatchObject({
					working: false,
					unfinished: true,
					outcome: null,
					actions: []
				});
				expect(row().standing).not.toBeNull();
				const active = reviewer();
				expect(active).toMatchObject({ status: 'idle', backgroundCount: 1 });
				expect(active.subagentCount).toBeUndefined();
				expect(active.sessionId ?? active.id).toBe(session);
				expect(JSON.stringify(active)).not.toContain('private command');

				// The daemon can clear its live snapshot without a new workspace event.
				navChanged.mockClear();
				chatChanged.mockClear();
				background.delete(session);
				for (const notify of sessionListeners) notify(session);
				expect(navChanged).toHaveBeenCalledOnce();
				expect(chatChanged).toHaveBeenCalledOnce();
				expect(row()).toMatchObject({
					working: false,
					outcome: 'completed',
					actions: [{ id: 'archive' }]
				});
				expect(row().unfinished).toBeUndefined();
				expect(reviewer().backgroundCount).toBeUndefined();
			}
		} finally {
			stopChat();
			stopNav();
			background.clear();
			standing = null;
			store.close();
		}
	});

	it('shows a team at work while one of its agents waits for an answer', () => {
		const store = new EventStore<GeordiEvent>(':memory:');
		const domain = createWorkspaces(store, createRepos(store), () => true);
		vi.mocked(app.workspaces).mockReturnValue(domain);
		store.append({
			type: 'repo.registered',
			stream: 'repo:r1',
			data: { id: 'r1', name: 'r1', path: '/r1' }
		});
		for (const id of ['lead', 'reviewer'])
			store.append({
				type: 'workspace.created',
				stream: `workspace:${id}`,
				data: {
					id,
					repoId: 'r1',
					title: id,
					agent: 'codex',
					team: { root: 'lead', name: id },
					...(id !== 'lead' && { parentId: 'lead', worktreeId: 'lead' })
				}
			});
		const row = () => views.navigation().read().workspaces[0];

		for (const id of ['lead', 'reviewer']) domain.record(id, { kind: 'turn.started' });
		domain.record('lead', { kind: 'question', id: 'q', questions: [] });
		expect(row()).toMatchObject({ working: true, outcome: 'asking' });

		domain.record('reviewer', { kind: 'turn.completed' });
		expect(row()).toMatchObject({
			working: false,
			unfinished: true,
			outcome: 'asking',
			actions: []
		});

		// A message no daemon has taken yet is no work either.
		domain.send('reviewer', 'Look again');
		expect(row().working).toBe(true);
		harnesses = null;
		try {
			expect(row()).toMatchObject({ working: false, unfinished: true, outcome: 'asking' });
		} finally {
			harnesses = [];
			store.close();
		}
	});

	it('reports task and terminal state only for the checkout owner, without agent output', () => {
		const store = new EventStore<GeordiEvent>(':memory:');
		const domain = createWorkspaces(store, createRepos(store), () => true);
		vi.mocked(app.workspaces).mockReturnValue(domain);
		for (const id of ['owner', 'aide'])
			store.append({
				type: 'workspace.created',
				stream: `workspace:${id}`,
				data: {
					id,
					repoId: 'r',
					title: id,
					agent: 'codex',
					...(id === 'aide' && { worktreeId: 'owner' })
				}
			});
		const view = views.worktreeRun('owner');
		watchState.mockReturnValueOnce({ missing: true });
		expect(view.read()).not.toHaveProperty('missing');
		expect(view.read().available).toBe(false);
		domain.record('owner', { kind: 'worktree', path: '/wt', branch: 'rooms' });
		domain.record('owner', { kind: 'turn.started' });
		domain.record('owner', { kind: 'text', text: 'Progress' });
		expect(view.read()).toEqual({
			available: true,
			branch: 'rooms',
			root: '/wt',
			repoId: 'r',
			base: null,
			config: null,
			release: null,
			terminalsReady: true,
			terminals: [],
			startingJobs: [],
			skippedSetup: false,
			finished: {}
		});
		watchState.mockReturnValueOnce({ missing: true });
		expect(view.read()).toMatchObject({ available: false, missing: true, branch: 'rooms' });
		// what Outline shows of a teammate's role
		const told = {
			presets: [{ name: 'lead', label: 'Lead', description: 'Leads', agent: 'codex' }],
			workflow: 'Review everything.'
		};
		watchState.mockReturnValueOnce({ config: { tasks: [], ...told } });
		expect(view.read().config).toMatchObject(told);
		domain.setBase('aide', 'release');
		expect(view.read().base).toBe('release');
		expect(views.worktreeRun('aide').read().available).toBe(false);
		domain.record('owner', { kind: 'worktree', path: '/wt', branch: 'next' });
		expect(view.read().branch).toBe('next');
		store.close();
	});

	it('says what the sessions of a team run on, in whichever checkout', () => {
		const store = new EventStore<GeordiEvent>(':memory:');
		const domain = createWorkspaces(store, createRepos(store), () => true);
		vi.mocked(app.workspaces).mockReturnValue(domain);
		for (const id of ['lead', 'own'])
			store.append({
				type: 'workspace.created',
				stream: `workspace:${id}`,
				data: {
					id,
					repoId: 'r',
					title: id,
					agent: 'opencode',
					team: { root: 'lead', name: id }
				}
			});
		const reported = { requested: {}, model: 'some/big', effort: 'high' };
		sessionModels.set('own', reported);
		const read = () => views.workspace('lead').read();
		expect(read().chat?.sessionModels).toEqual({ own: reported });
		expect(read().aides).toEqual([]);
		sessionModels.clear();
		store.close();
	});

	it('offers PR actions only for the current checkout and tracks work shared there', () => {
		const store = new EventStore<GeordiEvent>(':memory:');
		const domain = createWorkspaces(store, createRepos(store), () => true);
		vi.mocked(app.workspaces).mockReturnValue(domain);
		for (const id of ['leader', 'owner', 'aide'])
			store.append({
				type: 'workspace.created',
				stream: `workspace:${id}`,
				data: {
					id,
					repoId: 'r',
					title: id,
					agent: 'codex',
					team: { root: 'leader', name: id },
					...(id === 'aide' && { worktreeId: 'owner' })
				}
			});
		const view = views.pullActions('owner');
		expect(view.read()).toBeNull();
		const changes = { branch: 'rooms', files: [], uncommitted: 0, unpushed: 0, landed: false };
		standing = {
			changes,
			unavailable: null,
			missing: false,
			upstreamProblem: null,
			checking: false,
			version: 1,
			upstream: {
				forge: 'github',
				repo: 'app/chatto',
				repoUrl: null,
				branch: 'published',
				localBranch: 'rooms',
				createUrl: null,
				pushed: true,
				pull: {
					number: '42',
					title: 'Rooms',
					state: 'open',
					body: 'PR description',
					draft: false,
					review: null,
					checks: null,
					base: 'main',
					url: null
				}
			}
		};
		expect(view.read()).toMatchObject({
			id: 'owner',
			number: '42',
			branch: 'rooms',
			actions: [{ id: 'merge-pull', pullNumber: '42' }]
		});
		expect(JSON.stringify(view.read())).not.toContain('PR description');
		changes.uncommitted = 1;
		domain.record('leader', { kind: 'turn.started' });
		expect(view.read()?.actions.map((a) => a.id)).toEqual(['update-pull']);
		domain.record('aide', { kind: 'turn.started' });
		expect(view.read()?.actions).toEqual([]);
		const [message] = store.append({
			type: 'workspace.queued',
			stream: 'workspace:aide',
			data: { id: 'aide', text: 'Update it', action: 'update-pull' }
		});
		expect(view.affects(message)).toBe(true);
		expect(view.read()).toMatchObject({
			pending: ['update-pull'],
			actions: [{ id: 'update-pull' }]
		});
		changes.branch = 'different';
		expect(view.read()).toBeNull();
		standing = null;
		store.close();
	});

	it('sends scoped edits for owner and aides, and a fresh snapshot on reconnect', async () => {
		const store = new EventStore<GeordiEvent>(':memory:');
		const domain = createWorkspaces(store, createRepos(store), () => true);
		vi.mocked(app.workspaces).mockReturnValue(domain);
		for (const id of ['owner', 'elsewhere']) {
			store.append({
				type: 'workspace.created',
				stream: `workspace:${id}`,
				data: { id, repoId: 'r', title: id, agent: 'codex' }
			});
			domain.record(id, { kind: 'turn.started' });
		}
		const long = 'history'.repeat(10000);
		domain.record('owner', { kind: 'text', text: long });
		const read = vi.fn();
		const { connect } = await setup({
			views: { workspace },
			values: (view, signal) =>
				store.live(
					() => {
						read();
						return view.read();
					},
					view.also,
					signal,
					view.affects
				)
		});
		const connection = await connect();
		const follow = { follow: 1, view: 'workspace', key: 'owner' };
		connection.say(follow);
		let current: WorkspaceLive | undefined;
		let consumed = 0;
		async function consume() {
			await vi.waitFor(() => expect(connection.got.length).toBeGreaterThan(consumed));
			for (const frame of connection.got.slice(consumed)) {
				const update = frame.value as WorkspaceUpdate;
				if (current) expect(JSON.stringify(update)).not.toContain(long);
				current = applyWorkspaceUpdate(current, update);
			}
			consumed = connection.got.length;
			expect(current!.transcript).toEqual(domain.get('owner').transcript);
			for (const aide of current!.aides)
				expect(aide.transcript).toEqual(domain.get(aide.id).transcript);
		}
		await consume();
		domain.record('elsewhere', { kind: 'text', text: 'elsewhere' });
		await settled();
		expect(read).toHaveBeenCalledTimes(1);
		const plan = {
			kind: 'plan',
			id: 'plan',
			plan: { type: 'markdown', content: 'first' }
		} as const;
		domain.record('owner', plan);
		domain.record('owner', { kind: 'tool', id: 'tool', name: 'read', input: 'file' });
		await consume();
		domain.record('owner', { kind: 'tool.result', id: 'tool', output: 'ok', isError: false });
		domain.record('owner', { ...plan, plan: { ...plan.plan, content: 'revised' } });
		store.append({
			type: 'workspace.message',
			stream: 'workspace:owner',
			data: { id: 'owner', text: 'next' }
		});
		domain.record('owner', plan); // moves to the new exchange
		await consume();
		domain.record('owner', { ...plan, plan: null });
		store.append({
			type: 'workspace.created',
			stream: 'workspace:aide',
			data: { id: 'aide', repoId: 'r', title: 'aide', agent: 'claude', worktreeId: 'owner' }
		});
		domain.record('aide', { kind: 'turn.started' });
		domain.record('aide', { kind: 'question', id: 'q', questions: [] });
		await consume();
		domain.answer('aide', 'q', []);
		domain.record('aide', { kind: 'answer.received', id: 'q' });
		domain.record('aide', { kind: 'question', id: 'q2', questions: [] });
		domain.record('aide', { kind: 'turn.completed' });
		await consume();
		domain.archive('aide');
		await consume();
		expect(current!.aides).toEqual([]);
		// A child in its own worktree contributes only the forwarded form to the parent's view.
		store.append({
			type: 'workspace.created',
			stream: 'workspace:child',
			data: { id: 'child', repoId: 'r', parentId: 'owner', title: 'Tests', agent: 'claude' }
		});
		store.append(
			{
				type: 'workspace.message',
				stream: 'workspace:child',
				data: { id: 'child', text: 'Run the tests' }
			},
			{ actor: 'owner' }
		);
		domain.record('child', {
			kind: 'question',
			id: 'q',
			questions: [{ question: 'SQLite?', options: [], multiSelect: false }]
		});
		domain.agents.forwardQuestion('owner', 'child', 'q');
		await consume();
		expect(current!.forwardedQuestions).toMatchObject([
			{ id: 'q', workspaceId: 'child', title: 'Tests' }
		]);
		domain.answer('child', 'q', ['Yes']);
		await consume();
		expect(current!.forwardedQuestions).toEqual([]);
		connection.socket.close();
		domain.record('owner', { kind: 'text', text: 'while disconnected' });
		const next = await connect();
		next.say(follow);
		await vi.waitFor(() => expect(next.got).toHaveLength(1));
		const snapshot = next.got[0].value as WorkspaceUpdate;
		expect(Array.isArray(snapshot.transcript)).toBe(true);
		expect(applyWorkspaceUpdate(current, snapshot).transcript).toEqual(
			domain.get('owner').transcript
		);
	});

	it('updates delegation in open workspaces and shared-worktree tabs as supervisors change', () => {
		const store = new EventStore<GeordiEvent>(':memory:');
		const domain = createWorkspaces(store, createRepos(store), () => true);
		vi.mocked(app.workspaces).mockReturnValue(domain);
		for (const [id, parentId, worktreeId] of [
			['lead'],
			['other'],
			['review', 'lead'],
			['shared', 'lead', 'review'],
			['person', undefined, 'review']
		] as const) {
			store.append(
				{
					type: 'workspace.created',
					stream: `workspace:${id}`,
					data: { id, repoId: 'r', title: id, agent: 'codex', parentId, worktreeId }
				},
				{ actor: parentId ?? 'person' }
			);
		}
		const view = workspace('review');
		const first = view.read();
		expect(first.supervisor).toEqual({ id: 'lead', title: 'lead', viewId: 'lead' });
		expect(first.aides.find(({ id }) => id === 'shared')?.supervisor).toEqual(first.supervisor);
		const move = (id: string, parentId: string | null) => {
			const [event] = store.append({
				type: 'workspace.moved',
				stream: `workspace:${id}`,
				data: { id, parentId, before: null }
			});
			expect(view.affects(event)).toBe(true);
			return view.read();
		};
		expect(move('person', 'other').aides.find(({ id }) => id === 'person')?.supervisor).toBeNull();
		expect(move('review', 'other').supervisor).toEqual({
			id: 'other',
			title: 'other',
			viewId: 'other'
		});
		expect(move('shared', 'person').aides.find(({ id }) => id === 'shared')?.supervisor).toEqual({
			id: 'person',
			title: 'person',
			viewId: 'review'
		});
		expect(move('review', null).supervisor).toBeNull();
	});

	it('stops when told to, and when the window goes', async () => {
		const { connect, state } = await setup();
		const { socket, got, say } = await connect();
		say({ follow: 1, view: 'counter' });
		say({ follow: 2, view: 'counter' });
		await settled();
		expect(state.following).toBe(2);

		say({ drop: 1 });
		await settled();
		expect(state.following).toBe(1);
		const before = got.length;
		state.count = 5;
		state.changed();
		await settled();
		expect(got.slice(before)).toEqual([{ id: 2, value: { key: '', count: 5 } }]);

		socket.close();
		await settled();
		expect(state.following).toBe(0);
	});

	it('takes whatever is sent to it without falling over', async () => {
		const { connect } = await setup();
		const { socket, got, say } = await connect();
		for (const junk of ['null', '7', '[]', '"follow"', '{', '{"follow":"x"}', '{"drop":null}'])
			socket.send(junk);
		say({ follow: 1, view: 'counter' });
		await settled();
		expect(got).toEqual([{ id: 1, value: { key: '', count: 1 } }]);
	});

	it('says why there is nothing to send', async () => {
		const { connect } = await setup();
		const { got, say } = await connect();
		say({ follow: 1, view: 'missing' });
		say({ follow: 2, view: 'nothing-like-it' });
		say({ follow: 3, view: 'constructor' });
		await settled();
		expect(got).toEqual(
			expect.arrayContaining([
				{ id: 1, error: 'Workspace not found', status: 404 },
				{ id: 2, error: 'Nothing by that name', status: 404 },
				{ id: 3, error: 'Nothing by that name', status: 404 }
			])
		);
	});

	it("passes on a terminal's output, what it had put out before first", async () => {
		const { connect, attached, outputs } = await setup();
		const { got, say, socket } = await connect();
		say({ follow: 4, terminal: 'run-play', of: 'w' });
		say({ follow: 5, terminal: '../etc', of: 'w' });
		await settled();
		expect(attached).toEqual(['w:run-play']);
		expect(got).toEqual(
			expect.arrayContaining([
				{ id: 4, data: 'before', replay: true },
				{ id: 5, error: 'No such terminal', status: 404 }
			])
		);

		outputs.get('w:run-play')!('now', false);
		await settled();
		expect(got.at(-1)).toEqual({ id: 4, data: 'now', replay: false });

		socket.close();
		await settled();
		expect(attached).toEqual([]);
	});
});
