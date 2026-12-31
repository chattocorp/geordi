import { createArchiver } from './archive.ts';
import { teamConversation } from '../components/workspace/team-conversation.ts';
import { groupWork, teamRoster } from '../components/workspace/team-work.ts';
import { teamWork as workOf } from './team-work.ts';
import type { ReportedPull, Standing } from './standings.ts';
import { createImages } from './images.ts';
import {
	cpSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	renameSync,
	statSync
} from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import type { Agent, AgentEvent, Changes, ForgeMessage, Harness } from '@geordi/protocol';
import { describe, expect, it, vi } from 'vitest';
import { sidebarRows } from '#lib/family.ts';
import { subagents } from '#lib/transcript.ts';
import { rosterFor } from '#lib/available-presets.ts';
import { EventStore, type GeordiEvent } from './events/index.ts';
import { createRepos } from './repos.ts';
import { createWorkspaces } from './workspaces.ts';
import { RESUME, RETRY } from '@geordi/ui/actions';

type Team = Parameters<typeof workOf>[0];
/** `reported`: what was looked up by address and number. Every repository is on `address`. */
const teamWork = (
	team: Team,
	get: (id: string) => Standing | null | undefined,
	{ address, reported = {} }: { address?: string | null; reported?: Record<string, unknown> } = {}
) =>
	workOf(team, {
		get,
		address: () => address,
		reported: (origin, number) => reported[`${origin}/pull/${number}`] as ReportedPull | null
	});

function conversation(domain: ReturnType<typeof createWorkspaces>, lead: string) {
	const { transcript } = domain.get(lead);
	const chat = teamWork(domain.teamChat(lead)!, () => null);
	const { blocks, entries } = teamConversation(lead, transcript, chat);
	return blocks.flatMap((block): string[] => {
		if (block.kind === 'insert') {
			const entry = entries.get(block.seq);
			return entry && 'text' in entry ? [entry.text] : [];
		}
		if (block.kind === 'user') return [block.text];
		if (block.kind === 'agent')
			return block.parts.flatMap((p) => (p.kind === 'text' ? [p.text] : []));
		return [];
	});
}

function setup({ connected = true, database = ':memory:' } = {}) {
	const repoPath = mkdtempSync(join(tmpdir(), 'geordi-repo-'));
	execFileSync('git', ['init', '-q', repoPath]);

	const store = new EventStore<GeordiEvent>(database);
	const repos = createRepos(store);
	const sent: ForgeMessage[] = [];
	const dispatch = (message: ForgeMessage) => (sent.push(message), connected);
	const workspaces = createWorkspaces(store, repos, dispatch);
	const repo = repos.register(repoPath);
	const create = (prompt: string, agent: Agent = 'claude') =>
		workspaces.create({ repoId: repo.id, agent, prompt });
	const createTeam = (prompt = '', labels = ['Ada', 'Linus']) => {
		const root = workspaces.create({
			repoId: repo.id,
			agent: 'claude',
			teamChat: true,
			prompt,
			roster: labels.map((label) => ({
				name: label.toLowerCase(),
				label,
				agent: 'claude',
				description: label
			}))
		});
		return workspaces.teamChat(root)!.members.map((m) => m.id);
	};
	// Older chats can contain a separate member created by start_agent on its own branch.
	const legacyMember = (root: string, title: string) => {
		const id = crypto.randomUUID();
		store.append(
			{
				type: 'workspace.created',
				stream: `workspace:${id}`,
				data: {
					id,
					repoId: repo.id,
					parentId: root,
					worktreeParent: repo.id,
					title,
					agent: 'claude',
					team: { root, name: title }
				}
			},
			{ actor: root }
		);
		return id;
	};
	return { store, repos, workspaces, sent, repo, create, createTeam, legacyMember, dispatch };
}

function acknowledgePrompt(
	workspaces: ReturnType<typeof createWorkspaces>,
	command: ForgeMessage | undefined
) {
	if (command?.type !== 'agent.message' || !command.deliveryId) throw new Error('Missing delivery');
	workspaces.record(command.workspaceId, { kind: 'message.received', id: command.deliveryId });
}

/** The agent has read all it was told: its host confirms that before the turn can end. */
function readsAll(
	workspaces: ReturnType<typeof createWorkspaces>,
	sent: ForgeMessage[],
	id: string
) {
	for (const message of [...sent])
		if (message.type === 'agent.message' && message.workspaceId === id)
			acknowledgePrompt(workspaces, message);
}

const tokenOf = (message: ForgeMessage | undefined) =>
	(message as Extract<ForgeMessage, { type: 'agent.message' }>).apiToken;

/** Matches the error a refused request throws, by its message. */
const refusal = (message: RegExp) =>
	expect.objectContaining({
		body: expect.objectContaining({ message: expect.stringMatching(message) })
	});

describe('workspace views', () => {
	it('lists idle teams, classic chats and archived usage without reading any transcripts', () => {
		const { store, repos, repo, dispatch, workspaces: w, create, createTeam, sent } = setup();
		const [lead, dev] = createTeam('Plan');
		w.agents.postMessage(lead, 'Build', [dev]);
		const classic = create('Review');
		const usage = { totalTokens: 7, inputTokens: 5, outputTokens: 2 };
		for (const id of [lead, dev, classic]) {
			readsAll(w, sent, id);
			w.record(id, { kind: 'turn.completed', usage });
		}
		w.archive(dev);
		const replay = createWorkspaces(store, repos, dispatch);
		const read = vi.spyOn(store, 'readStream');
		expect(replay.workspaceChat(classic)?.legacy).toBe(true);
		expect(replay.teamChat(classic)).toBeNull();
		expect(replay.workspaceChat(lead)?.members).toHaveLength(2);
		expect(replay.agents.readChat(lead).members).toHaveLength(1);
		expect(replay.workspaceTokenUsage(lead)?.totalTokens).toBe(14);
		expect(replay.archived()).toMatchObject([{ id: dev, tokenUsage: usage }]);
		expect(replay.all().map((w) => w.id)).toEqual([classic, lead]);
		expect(replay.list(repo.id, true).map((w) => w.id)).toEqual([classic, dev, lead]);
		expect(read).not.toHaveBeenCalled();
		replay.get(classic);
		expect(read).toHaveBeenCalledTimes(1);
	});

	it('keeps live usage local to its session and flushes once on failure', () => {
		const { store, repos, dispatch, workspaces: w, create, sent } = setup();
		const id = create('Check');
		acknowledgePrompt(w, sent.at(-1));
		const other = create('Build');
		const listener = vi.fn();
		const stop = w.followUsage(listener);
		w.measure(id, { used: 1, size: 10 });
		stop();
		const latest = { used: 2, size: 10 };
		w.measure(id, latest);
		expect(listener.mock.calls).toEqual([[id]]);
		expect(w.summary(other).usage).toBeNull();
		expect(w.summary(id).usage).toEqual(latest);
		expect(createWorkspaces(store, repos, dispatch).summary(id).usage).toBeNull();
		w.record(id, { kind: 'turn.failed', error: 'Stopped' }, 'host/12');
		const replay = createWorkspaces(store, repos, dispatch);
		replay.record(id, { kind: 'turn.failed', error: 'Stopped' }, 'host/12');
		replay.measure(id, latest);
		expect(replay.summary(id).usage).toEqual(latest);
		expect(store.readAll().filter((e) => e.type === 'workspace.usage')).toHaveLength(1);
	});

	it('selects the busy session without exposing its private delivery to the original session', () => {
		const { workspaces: w, createTeam, repos, store, dispatch } = setup();
		const [lead, dev, third] = createTeam('Plan', ['Lead', 'Dev', 'Third']);
		const other = w.agents.postMessage(lead, 'Separate review', [dev], {
			worktree: 'own'
		}).worktreeId!;
		for (const domain of [w, createWorkspaces(store, repos, dispatch)]) {
			const chat = domain.workspaceChat(lead)!;
			expect(chat.members.find((m) => m.id === dev)).toMatchObject({
				sessionId: other,
				worktreeId: other
			});
			expect(chat.posts.map((p) => p.text)).toContain('Separate review');
			const messages = (id: string) => domain.agents.readChat(id).messages.map((p) => p.text);
			expect(messages(other)).toContain('Separate review');
			expect(messages(dev)).not.toContain('Separate review');
			expect(messages(third)).not.toContain('Separate review');
		}
	});

	it('keeps transcript edits independent for followers with different read schedules', () => {
		const { workspaces: w, create } = setup();
		const id = create('Plan');
		const first = w.followTranscript(id);
		const second = w.followTranscript(id);
		expect(first.read()).toEqual(second.read());
		w.record(id, { kind: 'text', id: 'reply', text: 'Starting' });
		const initial = first.read();
		expect(first.read()).toEqual({ edits: [] });
		w.record(id, { kind: 'text', id: 'reply', text: 'Done' });
		const update = first.read();
		const both = second.read();
		expect(both).toEqual({
			edits: [initial, update].flatMap((batch) => ('edits' in batch ? batch.edits : []))
		});
		expect(both).toMatchObject({ edits: [expect.anything(), expect.anything()] });
		first.close();
		second.close();
	});
});

describe('workspace settings, naming and access across replay', () => {
	it('keeps only supported inherited settings and refuses invalid explicit efforts before creation', () => {
		const { workspaces: w, create, store, repos, dispatch } = setup();
		const root = create('Delegate');
		w.configure(root, { model: 'large', effort: 'high', permissionMode: 'sandboxed' });
		const offered: Harness[] = [
			{
				agent: 'claude',
				efforts: ['low', 'high'],
				permissionModes: ['sandboxed'],
				models: [{ id: 'small', name: 'Small', efforts: ['low'] }]
			}
		];
		const task = { worktree: 'own', prompt: 'Build', model: 'small' } as const;
		const before = store.readAll().length;
		expect(() => w.agents.start(root, { ...task, effort: 'high' }, offered)).toThrow(
			refusal(/offers no effort high/)
		);
		expect(store.readAll()).toHaveLength(before);
		const child = w.agents.start(root, task, offered).id;
		const preset = w.agents.start(
			root,
			{
				worktree: 'own',
				prompt: 'Check',
				preset: { name: 'review', label: 'Review', description: 'Reviewer', agent: 'claude' }
			},
			offered
		).id;
		for (const domain of [w, createWorkspaces(store, repos, dispatch)]) {
			expect(domain.summary(child).settings).toStrictEqual({
				model: 'small',
				permissionMode: 'sandboxed'
			});
			expect(domain.summary(preset).settings).toStrictEqual({ permissionMode: 'sandboxed' });
		}
	});

	it('preserves a deliberate choice of the current title after an echoed prompt and restart', () => {
		const { workspaces: w, create, store, repos, dispatch } = setup();
		const id = create('');
		w.send(id, 'Check the build\nInclude the tests');
		w.record(id, { kind: 'title', title: 'Check the build Include…' });
		expect(w.summary(id).title).toBe('Check the build');
		w.record(id, { kind: 'title', title: 'Build verification' });
		expect(w.summary(id).title).toBe('Build verification');
		w.rename(id, 'Build verification');
		const replay = createWorkspaces(store, repos, dispatch);
		expect(() => replay.agents.name(id, 'Replace it')).toThrow(refusal(/person chose/));
		replay.record(id, { kind: 'title', title: 'Late title' });
		expect(replay.summary(id)).toMatchObject({ title: 'Build verification', manuallyNamed: true });
	});

	it('archives a reviewer with the checkout owner while only its supervisor can control it', () => {
		const { workspaces: w, create, store, repos, dispatch } = setup();
		const lead = create('Plan');
		const owner = w.agents.start(lead, { worktree: 'own', prompt: 'Build' }).id;
		const reviewer = w.agents.start(lead, {
			worktree: 'shared',
			workspace: owner,
			prompt: 'Review'
		}).id;
		for (const domain of [w, createWorkspaces(store, repos, dispatch)]) {
			expect(domain.ancestors(reviewer).map((w) => w.id)).toEqual([lead]);
			expect(domain.sharing(owner).map((w) => w.id)).toEqual([owner, reviewer]);
			expect(domain.worktreeInUse(owner)).toBe(true);
			expect(domain.children(owner)).toEqual([]);
			expect(domain.descendants(owner)).toEqual([reviewer]);
			expect(domain.descendants(lead)).toEqual([owner, reviewer]);
			expect(domain.agents.get(lead, reviewer).id).toBe(reviewer);
			expect(domain.agents.workspace(owner, reviewer).id).toBe(reviewer);
			expect(() => domain.agents.stop(owner, reviewer)).toThrow(refusal(/supervise/));
			expect(() => domain.agents.send(owner, reviewer, 'Stop')).toThrow(refusal(/report to/));
		}
	});

	it('keeps a reviewer in the purge set after it leaves the active worktree and supervision lists', () => {
		const { workspaces: w, create, store, repos, dispatch } = setup();
		const root = create('Plan');
		const owner = w.agents.start(root, { worktree: 'own', prompt: 'Build' }).id;
		const reviewer = w.agents.start(root, {
			workspace: owner,
			worktree: 'shared',
			prompt: 'Review'
		}).id;
		for (const id of [reviewer, owner]) {
			w.record(id, { kind: 'turn.completed' });
			w.archive(id);
		}
		const replay = createWorkspaces(store, repos, dispatch);
		expect(replay.sharing(owner)).toEqual([]);
		expect(replay.children(root)).toEqual([]);
		expect(replay.purge([owner]).purged).toBe(2);
		const after = createWorkspaces(store, repos, dispatch);
		expect(after.summary(root).id).toBe(root);
		expect(() => after.summary(reviewer)).toThrow(refusal(/not found/));
	});

	it('checks an external grant through every generation, including after revocation', () => {
		const { workspaces: w, repo, store, repos, dispatch } = setup();
		const token = w.access.issue('Client', [repo.id]);
		const client = w.agents.authenticate(token)!;
		const lead = w.agents.start(client, {
			repository: repo.id,
			worktree: 'own',
			prompt: 'Plan'
		}).id;
		const child = w.agents.start(lead, { worktree: 'shared', prompt: 'Build' }).id;
		const other = w.agents.start(child, { worktree: 'own', prompt: 'Review' }).id;
		const later = mkdtempSync(join(tmpdir(), 'geordi-later-'));
		execFileSync('git', ['init', '-q', later]);
		const repo2 = repos.register(later);
		const hidden = w.create({ repoId: repo2.id, agent: 'claude', prompt: '' });
		const replay = createWorkspaces(store, repos, dispatch);
		expect(replay.agents.listRepositories(other).map((r) => r.id)).toEqual([repo.id]);
		expect(replay.agents.workspace(other, lead).id).toBe(lead);
		expect(() => replay.agents.workspace(other, hidden)).toThrow(refusal(/not found/));
		replay.access.revoke(client);
		for (const domain of [replay, createWorkspaces(store, repos, dispatch)]) {
			expect(domain.agents.authenticate(token)).toBeNull();
			expect(domain.agents.listRepositories(other)).toEqual([]);
			expect(() => domain.agents.workspace(other, lead)).toThrow(refusal(/not found/));
		}
	});
});

describe('message and question delivery', () => {
	it('checks every recipient before creating a session and delivers once per member in mention order', () => {
		const { workspaces: w, createTeam, sent, store, repos, dispatch } = setup();
		const [lead, dev, reviewer] = createTeam('Plan', ['Lead', 'Dev', 'Reviewer']);
		const tree = w.agents.postMessage(lead, 'Build', [dev], { worktree: 'own' }).worktreeId!;
		const before = store.readAll().length;
		const count = sent.length;
		expect(() =>
			w.agents.postMessage(lead, 'Check', [reviewer, 'missing'], { worktree: tree })
		).toThrow(refusal(/Unknown team member/));
		expect(store.readAll()).toHaveLength(before);
		expect(sent).toHaveLength(count);
		const result = w.agents.postMessage(lead, 'Check', [reviewer, dev, reviewer], {
			worktree: tree
		});
		const [extra] = result.sessions!;
		expect(result.sessions).toEqual([extra, tree]);
		expect(
			sent
				.slice(count)
				.filter((m) => m.type === 'agent.message')
				.map((m) => m.workspaceId)
		).toEqual([extra, tree]);
		const replay = createWorkspaces(store, repos, dispatch);
		expect(replay.workspaceChat(lead)?.posts.at(-1)).toMatchObject({
			mentions: [reviewer, dev],
			recipientSessions: [extra, tree]
		});
		expect(replay.agents.readChat(reviewer).messages.some((p) => p.text === 'Check')).toBe(false);
	});

	it('retries an unacknowledged branch delivery with its original settings and the lead scratchpad', () => {
		const { workspaces: w, createTeam, sent, store, repos, dispatch } = setup();
		const [lead, dev] = createTeam('Plan');
		readsAll(w, sent, lead);
		w.configure(dev, { model: 'large', effort: 'high' });
		const tree = w.agents.postMessage(lead, 'Build', [dev], { worktree: 'own' }).worktreeId!;
		const original = sent.find((m) => m.type === 'agent.message' && m.workspaceId === tree);
		if (original?.type !== 'agent.message') throw new Error('Missing delivery');
		w.configure(tree, { model: 'small' });
		const replay = createWorkspaces(store, repos, dispatch);
		sent.length = 0;
		replay.reconcile([lead, tree]);
		expect(sent).toMatchObject([
			{
				type: 'agent.message',
				workspaceId: tree,
				worktreeId: tree,
				deliveryId: original.deliveryId,
				settings: { model: 'large', effort: 'high' },
				scratchpad: { worktreeId: lead },
				prompt: original.prompt
			}
		]);
		acknowledgePrompt(replay, sent[0]);
		sent.length = 0;
		replay.reconcile([lead, tree]);
		expect(sent).toEqual([]);
	});

	it('keeps a queued review private through restart and publishes its reference once', () => {
		const { workspaces: w, createTeam, sent, store, repos, dispatch } = setup();
		const [lead, peer] = createTeam('First');
		readsAll(w, sent, lead);
		const reference = { worktree: lead, branch: 'main', path: 'src/main.ts' };
		w.postToTeam(lead, 'Check this', [lead], { reference, queue: true });
		const replay = createWorkspaces(store, repos, dispatch);
		expect(replay.workspaceChat(lead)?.posts.map((p) => p.text)).toEqual(['First']);
		replay.record(lead, { kind: 'turn.completed' }, 'host/11');
		const restored = createWorkspaces(store, repos, dispatch);
		restored.record(lead, { kind: 'turn.completed' }, 'host/11');
		expect(
			restored.workspaceChat(lead)?.posts.filter((p) => p.text === 'Check this')
		).toMatchObject([{ reference, mentions: [lead] }]);
		expect(restored.agents.readChat(peer).messages.map((p) => p.text)).toEqual(['First']);
	});

	it('retries only the unacknowledged answer when siblings use the same question ID', () => {
		const { workspaces: w, create, sent, store, repos, dispatch } = setup();
		const root = create('Plan');
		const children = ['One', 'Two'].map(
			(prompt) => w.agents.start(root, { worktree: 'own', prompt }).id
		);
		for (const id of [root, ...children]) readsAll(w, sent, id);
		for (const id of children)
			w.record(id, {
				kind: 'question',
				id: 'choice',
				questions: [
					{
						question: 'Pick',
						multiSelect: true,
						options: [{ label: 'A (Recommended)' }, { label: 'B' }]
					}
				]
			});
		const [first, second] = children;
		w.agents.forwardQuestion(root, first, 'choice');
		w.answer(first, 'choice', ['B']);
		w.record(first, { kind: 'answer.received', id: 'choice' });
		w.agents.answerQuestion(root, second, 'choice', ['A\nB']);
		const replay = createWorkspaces(store, repos, dispatch);
		sent.length = 0;
		replay.reconcile([root, ...children]);
		expect(sent).toEqual([
			{
				type: 'agent.answer',
				workspaceId: second,
				questionId: 'choice',
				answers: ['A (Recommended)\nB']
			}
		]);
		replay.record(second, { kind: 'answer.received', id: 'choice' });
		sent.length = 0;
		createWorkspaces(store, repos, dispatch).reconcile([root, ...children]);
		expect(sent).toEqual([]);
		expect(store.readAll().filter((e) => e.type === 'workspace.answered')).toHaveLength(2);
	});
});

describe('workspaces', () => {
	it('finds idle workspaces whose worktree it never heard of, and records each once', () => {
		const { workspaces, sent, create, store } = setup();
		const id = create('Hello');
		acknowledgePrompt(workspaces, sent.at(-1));
		workspaces.record(id, { kind: 'turn.started' });
		workspaces.record(id, { kind: 'resume', id: 'session' });
		expect(workspaces.unplaced()).toEqual([]); // at work: its turn may be making it
		workspaces.record(id, { kind: 'turn.completed' });
		expect(workspaces.unplaced()).toEqual([id]);

		const worktree = { kind: 'worktree', path: '/wt', branch: 'geordi/x' } as const;
		workspaces.record(id, worktree);
		const recorded = store.readAll().length;
		workspaces.record(id, worktree);
		expect(store.readAll().length).toBe(recorded);
		expect(workspaces.unplaced()).toEqual([]);
	});

	it('reads one archived transcript for concurrent file requests and forgets a purged workspace', async () => {
		const { workspaces, store, create } = setup();
		const id = create('Review');
		const blobs = { old: '1234567', new: '2345678' };
		workspaces.record(id, {
			kind: 'turn.completed',
			diff: {
				added: 2,
				removed: 2,
				files: [
					{ path: 'a', operation: 'modify', blobs },
					{ path: 'b', operation: 'modify' }
				],
				patch:
					'diff --git a/b b/b\nindex abcd123..efab456 100644\n--- a/b\n+++ b/b\n@@ -1 +1 @@\n-old\n+new\n'
			}
		});
		workspaces.archive(id);
		const reads = vi.spyOn(store, 'readStream');
		expect(
			await Promise.all(['a', 'b', 'unlisted'].map((path) => workspaces.turnBlobs(id, 1, path)))
		).toEqual([blobs, { old: 'abcd123', new: 'efab456' }, undefined]);
		expect(reads.mock.calls.filter(([stream]) => stream === `workspace:${id}`)).toHaveLength(1);
		workspaces.purge([id]);
		await expect(workspaces.turnBlobs(id, 1, 'a')).rejects.toThrow();
	});

	it('replays an older worktree without assigning it a new parent directory', () => {
		const { repo, store, repos, dispatch } = setup();
		store.append({
			type: 'workspace.created',
			stream: 'workspace:old',
			data: { id: 'old', repoId: repo.id, title: 'Old workspace', agent: 'codex' }
		});
		const replay = createWorkspaces(store, repos, dispatch);
		expect(replay.ref('old')).toEqual({ repoPath: repo.path, worktreeId: 'old' });
	});

	it('replays archived conversations that contain records from a removed feature', () => {
		const { store, repos, dispatch, workspaces, create, sent } = setup();
		const id = create('Review the changes');
		acknowledgePrompt(workspaces, sent.at(-1));
		store.append({
			type: 'workflow.noted',
			stream: `workspace:${id}`,
			data: { id, step: 0, title: 'Review', text: 'Approve this step' }
		} as never);
		workspaces.record(id, { kind: 'text', text: 'Reviewed the changes' });
		workspaces.record(id, { kind: 'turn.completed' });
		workspaces.archive(id);

		const replay = createWorkspaces(store, repos, dispatch);
		expect(replay.get(id).transcript).toMatchObject([
			{ kind: 'user', text: 'Review the changes' },
			{ kind: 'text', text: 'Reviewed the changes' },
			{ kind: 'turn' }
		]);
	});

	it('keeps a message whole when tools start while it is written, also after a restart', () => {
		const { store, repos, dispatch, workspaces, create, sent } = setup();
		const id = create('Check it');
		acknowledgePrompt(workspaces, sent.at(-1));
		const tool = (id: string) => ({ kind: 'tool' as const, id, name: 'shell', input: '' });
		workspaces.record(id, { kind: 'text', id: 'm1', text: 'Ich prü' });
		const { at } = workspaces.get(id).transcript.at(-1)!;
		workspaces.record(id, tool('a'));
		const follower = workspaces.followTranscript(id);
		follower.read();
		workspaces.record(id, { kind: 'text', id: 'm1', text: 'Ich prüfe jetzt' });
		expect(follower.read()).toEqual({
			edits: [[1, 1, { kind: 'text', id: 'm1', text: 'Ich prüfe jetzt', at }]]
		});
		follower.close();

		// the forge restarts in the middle of the message
		const restarted = createWorkspaces(store, repos, dispatch);
		restarted.steer(id, 'Hurry');
		restarted.record(id, { kind: 'text', id: 'm1', text: 'Ich prüfe jetzt alles.' });
		restarted.record(id, { kind: 'text', id: 'm2', text: 'Done.' });
		restarted.record(id, { kind: 'turn.completed' });

		const whole = [
			{ kind: 'user', text: 'Check it' },
			{ kind: 'text', text: 'Ich prüfe jetzt alles.', at },
			{ kind: 'tool', id: 'a' },
			{ kind: 'user', text: 'Hurry' },
			{ kind: 'text', text: 'Done.' },
			{ kind: 'turn' }
		];
		expect(restarted.get(id).transcript).toMatchObject(whole);
		expect(createWorkspaces(store, repos, dispatch).get(id).transcript).toMatchObject(whole);
	});

	it('adds text without an id, or with one from an earlier turn, as a message of its own', () => {
		const { workspaces, create, sent } = setup();
		const id = create('Check it');
		acknowledgePrompt(workspaces, sent.at(-1));
		workspaces.record(id, { kind: 'text', text: 'Old' });
		workspaces.record(id, { kind: 'text', text: ' event' });
		workspaces.record(id, { kind: 'text', id: 'm1', text: 'First' });
		workspaces.record(id, { kind: 'turn.completed' });
		workspaces.record(id, { kind: 'turn.started' });
		workspaces.record(id, { kind: 'text', id: 'm1', text: 'Second' });
		expect(
			workspaces.get(id).transcript.flatMap((item) => (item.kind === 'text' ? [item.text] : []))
		).toEqual(['Old', ' event', 'First', 'Second']);
	});

	it('publishes nested reviewer edits without changing earlier snapshots', () => {
		const { workspaces, create } = setup();
		const id = create('Review');
		const follower = workspaces.followTranscript(id);
		expect(follower.read()).toMatchObject([{ kind: 'user' }]);
		const path = ['lead', 'reviewer'];
		workspaces.record(id, { kind: 'subagent', path, update: { kind: 'info', state: 'running' } });
		const first = follower.read();
		workspaces.record(id, { kind: 'subagent', path, update: { kind: 'info', state: 'done' } });
		expect(first).toMatchObject({
			edits: [[1, 0, { id: 'lead', items: [{ id: 'reviewer', state: 'running' }] }]]
		});
		expect(follower.read()).toMatchObject({
			edits: [[1, 1, { id: 'lead', items: [{ id: 'reviewer', state: 'done' }] }]]
		});
		follower.close();
	});

	it('keeps parallel and nested ACP sessions on their original turn across replay', () => {
		const { workspaces, create, store, repos, dispatch } = setup();
		const id = create('Review the changes');
		for (const path of [['daemon'], ['ui'], ['ui', 'design']]) {
			workspaces.record(id, {
				kind: 'subagent',
				path,
				update: { kind: 'info', state: 'running', title: path.at(-1) }
			});
			workspaces.record(id, {
				kind: 'subagent',
				path,
				update: { kind: 'tool', id: 'same', name: 'Read' }
			});
		}
		workspaces.record(id, { kind: 'turn.completed' });
		const next = createWorkspaces(store, repos, dispatch);
		for (const path of [['ui', 'design'], ['ui'], ['daemon']]) {
			next.record(id, {
				kind: 'subagent',
				path,
				update: { kind: 'tool', id: 'same', output: path.join('/') }
			});
			next.record(id, { kind: 'subagent', path, update: { kind: 'info', state: 'done' } });
		}
		next.send(id, 'Continue');
		next.record(id, {
			kind: 'subagent',
			path: ['daemon'],
			update: { kind: 'message', id: 'report', text: 'Finished.', incoming: false }
		});
		const replay = createWorkspaces(store, repos, dispatch);
		expect(replay.get(id).transcript).toMatchObject([
			{ kind: 'user' },
			{ title: 'daemon', state: 'done', items: [{ output: '' }, { text: 'Finished.' }] },
			{
				title: 'ui',
				state: 'done',
				items: [{ output: '' }, { title: 'design', items: [{ output: '' }] }]
			},
			{ kind: 'turn' },
			{ kind: 'user' }
		]);
		// each names its own output in the log
		const outputs = [...subagents(replay.get(id).transcript)].flatMap(({ child }) =>
			child.items.flatMap((item) =>
				item.kind === 'tool' ? [replay.details(item.source!)?.output] : []
			)
		);
		expect(outputs).toEqual(['daemon', 'ui', 'ui/design']);
	});

	it('loads idle transcripts only on demand and keeps them while followed or running', () => {
		const { store, repos, dispatch, workspaces, create, sent } = setup();
		const id = create('Review');
		acknowledgePrompt(workspaces, sent.at(-1));
		workspaces.record(id, { kind: 'text', text: 'Ready' });
		workspaces.record(id, { kind: 'turn.completed' });
		const expected = workspaces.get(id).transcript;
		const replay = createWorkspaces(store, repos, dispatch);
		const read = vi.spyOn(store, 'readStream');
		vi.useFakeTimers();
		try {
			expect(replay.all()[0]).not.toHaveProperty('transcript');
			replay.summary(id);
			replay.reconcile([]);
			replay.record(id, { kind: 'worktree', path: '/repo', branch: 'main' });
			expect(read).not.toHaveBeenCalled();

			const follower = replay.followTranscript(id);
			expect(follower.read()).toEqual(expected);
			vi.advanceTimersByTime(60_000);
			expect(replay.get(id).transcript).toEqual(expected);
			follower.close();
			vi.advanceTimersByTime(20_000);
			expect(replay.get(id).transcript).toEqual(expected);
			vi.advanceTimersByTime(20_000);
			expect(replay.get(id).transcript).toEqual(expected);
			expect(read).toHaveBeenCalledTimes(1);

			vi.advanceTimersByTime(31_000);
			expect(replay.get(id).transcript).toEqual(expected);
			expect(read).toHaveBeenCalledTimes(2);
			replay.record(id, { kind: 'turn.started' });
			vi.advanceTimersByTime(60_000);
			replay.record(id, { kind: 'text', text: 'More' });
			expect(replay.get(id).transcript.at(-1)).toMatchObject({ text: 'More' });
			expect(read).toHaveBeenCalledTimes(2);
			replay.record(id, { kind: 'turn.completed' });
			vi.advanceTimersByTime(31_000);
			expect(replay.get(id).transcript.at(-2)).toMatchObject({ text: 'More' });
			expect(read).toHaveBeenCalledTimes(3);
		} finally {
			vi.useRealTimers();
			store.close();
		}
	});

	it('rebuilds only the prefix before applying a batch to an unloaded conversation', () => {
		const { store, repos, dispatch, workspaces, create } = setup();
		const id = create('Check');
		workspaces.record(id, { kind: 'turn.completed' });
		const before = workspaces.get(id).transcript;
		const replay = createWorkspaces(store, repos, dispatch);
		const output = (event: AgentEvent): GeordiEvent => ({
			type: 'workspace.output',
			stream: `workspace:${id}`,
			data: { id, event }
		});
		store.append([
			output({ kind: 'turn.started' }),
			output({ kind: 'text', text: 'One reply' }),
			output({ kind: 'turn.completed' })
		]);
		expect(replay.get(id).transcript).toMatchObject([
			...before,
			{ kind: 'text', text: 'One reply' },
			{ kind: 'turn' }
		]);
	});

	it('restores a team checkpoint and replays only the events after it', async () => {
		const database = join(mkdtempSync(join(tmpdir(), 'geordi-checkpoint-')), 'events.db');
		const { store, workspaces, createTeam, dispatch, sent } = setup({ database });
		const db = new DatabaseSync(database);
		vi.useFakeTimers();
		try {
			// Cross the checkpoint interval without generating ten thousand events.
			db.exec("UPDATE sqlite_sequence SET seq = 10000 WHERE name = 'events'");
			const [lead, dev] = createTeam('Plan');
			workspaces.agents.postMessage(lead, 'Build', [dev]);
			workspaces.postToTeam(lead, 'How is it going?', [dev]);
			readsAll(workspaces, sent, dev);
			workspaces.record(dev, { kind: 'text', id: 'a', text: 'Starting' });
			vi.advanceTimersByTime(5000);
			// An update during compression must not advance the saved sequence.
			workspaces.record(dev, { kind: 'text', id: 'a', text: 'Finished' });
			workspaces.record(dev, { kind: 'turn.completed' });
			await vi.waitFor(() => expect(db.prepare('SELECT 1 FROM checkpoints').get()).toBeTruthy());
			const expected = workspaces.teamChat(lead);
			const transcript = workspaces.get(dev).transcript;
			store.close();
			const fresh = new EventStore<GeordiEvent>(database);
			const parse = vi.spyOn(JSON, 'parse');
			const replay = createWorkspaces(fresh, createRepos(fresh), dispatch);
			const parsed = parse.mock.calls.map(([json]) => json);
			parse.mockRestore();
			expect(parsed.some((json) => json.includes('Starting'))).toBe(false);
			expect(parsed.some((json) => json.includes('Finished'))).toBe(true);
			expect(replay.get(dev).transcript).toEqual(transcript);
			expect(replay.teamChat(lead)).toEqual(expected);
			expect(expected?.threads?.at(-1)?.answer?.text).toBe('Finished');
			fresh.close();
		} finally {
			db.close();
			vi.useRealTimers();
		}
	});

	it('counts each team session once across branches, archive and replay', () => {
		const { workspaces: w, createTeam, store, repos, dispatch } = setup();
		const [lead, dev] = createTeam('Plan');
		w.agents.postMessage(lead, 'Build', [dev]);
		const other = w.agents.postMessage(lead, 'Review', [dev], { worktree: 'own' }).worktreeId!;
		expect(w.workspaceTokenUsage(lead)).toBeUndefined();
		const usage = { totalTokens: 30, inputTokens: 20, outputTokens: 10 };
		const review = { totalTokens: 41, inputTokens: 35, outputTokens: 6, cachedReadTokens: 11 };
		w.record(dev, { kind: 'turn.completed', usage });
		w.record(other, { kind: 'turn.failed', error: 'Stopped', usage: review });
		w.record(lead, { kind: 'turn.completed', usage });
		const total = { totalTokens: 101, inputTokens: 75, outputTokens: 26, cachedReadTokens: 11 };
		expect(w.workspaceTokenUsage(lead)).toEqual(total);
		expect(w.workspaceTokenUsage(other)).toEqual(review);
		expect(
			w
				.workspaceChat(lead)!
				.members.find((m) => m.id === dev)
				?.sessions?.map((s) => s.tokenUsage)
		).toEqual([usage, review]);
		expect(w.teamChat(lead)!.members[0]).not.toHaveProperty('tokenUsage');
		w.archive(lead);
		const replay = createWorkspaces(store, repos, dispatch);
		expect(replay.workspaceTokenUsage(lead)).toEqual(total);
		expect(replay.archived().find((entry) => entry.id === lead)?.tokenUsage).toEqual(total);
	});

	it('totals reported tokens by conversation and worktree across archive and replay', () => {
		const { workspaces, create, sent, store, repos, dispatch } = setup();
		const root = create('Build');
		const aide = workspaces.agents.start(root, { worktree: 'shared', prompt: 'Review' }).id;
		const separate = workspaces.agents.start(root, { worktree: 'own', prompt: 'Explore' }).id;
		const usage = { totalTokens: 361, inputTokens: 8, outputTokens: 353 };
		const review = { totalTokens: 120, inputTokens: 15, outputTokens: 5, cachedReadTokens: 100 };
		const total = { totalTokens: 481, inputTokens: 23, outputTokens: 358, cachedReadTokens: 100 };

		expect(workspaces.workspaceTokenUsage(root)).toBeUndefined();
		workspaces.record(aide, { kind: 'turn.failed', error: 'Stopped', usage: review });
		workspaces.record(separate, { kind: 'turn.completed', usage });
		readsAll(workspaces, sent, root);
		workspaces.record(root, { kind: 'turn.completed', usage });
		workspaces.record(root, { kind: 'turn.completed', usage });
		expect(workspaces.summary(root).tokenUsage).toEqual(usage);
		expect(workspaces.workspaceTokenUsage(root)).toEqual(total);

		workspaces.archive(aide);
		expect(workspaces.workspaceTokenUsage(root)).toEqual(total);
		workspaces.archive(root);
		const replay = createWorkspaces(store, repos, dispatch);
		expect(replay.archived()).toEqual(
			expect.arrayContaining([
				expect.objectContaining({ id: root, tokenUsage: total }),
				expect.objectContaining({ id: aide, tokenUsage: review })
			])
		);
		replay.restore(root);
		expect(replay.workspaceTokenUsage(root)).toEqual(total);
		expect(replay.get(root).tokenUsage).toEqual(usage);
	});

	it('records when a turn began and what it used with its end, and keeps it across a restart', () => {
		const { workspaces, create, store, repos, dispatch } = setup();
		const id = create('Count');
		const usage = { totalTokens: 361, inputTokens: 8, outputTokens: 353 };
		workspaces.record(id, { kind: 'text', text: 'Counted.' });
		workspaces.record(id, { kind: 'turn.completed', usage });
		workspaces.send(id, 'Again');
		workspaces.record(id, { kind: 'turn.failed', error: 'Stopped', usage });
		workspaces.send(id, 'Once more');
		// as recorded before turns said what they used
		workspaces.record(id, { kind: 'turn.completed' });
		const replay = createWorkspaces(store, repos, dispatch);
		const transcript = replay.get(id).transcript;
		expect(transcript.map((item) => item.kind)).toEqual([
			'user',
			'text',
			'turn',
			'user',
			'error',
			'turn',
			'user',
			'turn'
		]);
		expect(transcript[2]).toMatchObject({ kind: 'turn', usage, startedAt: transcript[0].at });
		expect(transcript[7]).toEqual({
			kind: 'turn',
			agent: 'claude',
			startedAt: transcript[6].at,
			at: expect.any(String)
		});
	});

	it('keeps a compaction where it began, and ends one left running with its turn', () => {
		const { workspaces, create, store, repos, dispatch } = setup();
		const id = create('Keep going');
		workspaces.record(id, { kind: 'compaction', id: 'c1', status: 'running' });
		workspaces.record(id, { kind: 'text', text: 'Carrying on.' });
		const began = workspaces.get(id).transcript[1].at;
		workspaces.record(id, {
			kind: 'compaction',
			id: 'c1',
			status: 'completed',
			tokensBefore: 183000,
			tokensAfter: 21000
		});
		workspaces.record(id, { kind: 'compaction', id: 'c2', status: 'running' });
		workspaces.record(id, { kind: 'turn.completed' });
		const replay = createWorkspaces(store, repos, dispatch);
		expect(replay.get(id).transcript).toMatchObject([
			{ kind: 'user' },
			{ kind: 'compaction', id: 'c1', status: 'completed', tokensAfter: 21000, at: began },
			{ kind: 'text' },
			{ kind: 'compaction', id: 'c2', status: 'cancelled' },
			{ kind: 'turn' }
		]);
	});

	it('updates a plan in place and restores each plan when the forge restarts', () => {
		const { workspaces, create, store, repos, dispatch } = setup();
		const id = create('Plan the change');
		const written = {
			kind: 'plan',
			id: 'review',
			plan: { type: 'markdown', content: 'Draft' }
		} as const;
		workspaces.record(id, written);
		workspaces.record(id, { kind: 'text', text: 'Checking the details.' });
		const checklist = {
			kind: 'plan',
			id: 'tasks',
			plan: { type: 'items', entries: [{ content: 'Check', status: 'in_progress' }] }
		} satisfies AgentEvent;
		workspaces.record(id, checklist);
		const restarted = createWorkspaces(store, repos, dispatch);
		const revised = { ...written, plan: { ...written.plan, content: 'Revised' } };
		restarted.record(id, revised, 'host/25');
		restarted.record(id, revised, 'host/25');
		expect(restarted.get(id).transcript).toMatchObject([
			{ kind: 'user' },
			revised,
			{ kind: 'text' },
			checklist
		]);
		restarted.record(id, { kind: 'plan', id: 'review', plan: null });
		restarted.record(id, { kind: 'turn.completed' });
		const next = createWorkspaces(store, repos, dispatch);
		expect(next.get(id).transcript).toMatchObject([
			{ kind: 'user' },
			{ kind: 'text' },
			checklist,
			{ kind: 'turn' }
		]);
		next.send(id, 'Continue the plan');
		next.record(id, checklist);
		expect(next.get(id).transcript.map((item) => item.kind)).toEqual([
			'user',
			'text',
			'turn',
			'user',
			'plan'
		]);
	});

	it('replays a steer after reconnect until the host receives it, and stores replayed output once', () => {
		const { workspaces, sent, create, store, repos, dispatch } = setup();
		const id = create('First');
		acknowledgePrompt(workspaces, sent.at(-1));
		workspaces.steer(id, 'Adjust');
		const message = sent.at(-1);
		if (message?.type !== 'agent.message' || !message.deliveryId) throw new Error('Missing steer');
		const restarted = createWorkspaces(store, repos, dispatch);
		restarted.reconcile([id]);
		expect(sent.at(-1)).toMatchObject({
			type: 'agent.message',
			deliveryId: message.deliveryId,
			prompt: 'Adjust'
		});
		restarted.record(id, { kind: 'message.received', id: message.deliveryId }, 'host/10');
		restarted.record(id, { kind: 'text', text: 'Once' }, 'host/20');
		restarted.record(id, { kind: 'text', text: 'Once' }, 'host/20');
		const count = sent.length;
		restarted.reconcile([id]);
		expect(sent).toHaveLength(count);
		expect(restarted.get(id).transcript.filter((item) => item.kind === 'text')).toHaveLength(1);
	});
	it('can be started without a word, and is told what Geordi is with its first message', () => {
		const { workspaces, sent, repo } = setup();
		const id = workspaces.create({ repoId: repo.id, agent: 'claude', prompt: '' });
		expect(sent).toEqual([]); // no turn: there is nothing to do yet
		expect(workspaces.get(id)).toMatchObject({
			title: 'New workspace',
			status: 'idle',
			transcript: []
		});

		workspaces.send(id, 'Fix the flaky login test\nIt times out on CI');
		expect(sent.at(-1)).toMatchObject({
			type: 'agent.message',
			resumeId: null,
			instructions: expect.stringContaining('inside Geordi'),
			prompt: 'Fix the flaky login test\nIt times out on CI'
		});
		// and is named after it, as one started with a prompt is
		expect(workspaces.get(id).title).toBe('Fix the flaky login test');
	});

	it('notes a branch its agent renamed, and brings the worktree back from that', () => {
		const { store, workspaces, create } = setup();
		const id = create('Fix the bug');
		workspaces.record(id, { kind: 'worktree', path: '/wt/abc', branch: 'geordi/abc' });

		workspaces.onBranch(id, 'geordi/fix-the-bug');
		expect(workspaces.get(id).worktree).toEqual({ path: '/wt/abc', branch: 'geordi/fix-the-bug' });
		expect(workspaces.ref(id)).toMatchObject({ branch: 'geordi/fix-the-bug' });

		// nothing new, or nothing to go by (a detached HEAD), is not news
		const events = store.readAll().length;
		workspaces.onBranch(id, 'geordi/fix-the-bug');
		workspaces.onBranch(id, null);
		expect(store.readAll()).toHaveLength(events);
	});

	it('records an agent continuing during its turn without repeating the briefing next turn', () => {
		const { workspaces, store, create, sent } = setup();
		const id = create('Fix the bug');
		workspaces.record(id, { kind: 'worktree', path: '/wt/abc', branch: 'old' });
		workspaces.continued(id, 'next', id);
		expect(store.readStream(`workspace:${id}`).at(-1)).toMatchObject({
			type: 'workspace.continued',
			actor: id
		});
		expect(workspaces.get(id).status).toBe('running');
		workspaces.record(id, { kind: 'turn.completed' });
		workspaces.send(id, 'Review it');
		expect(sent.at(-1)).toMatchObject({ prompt: 'Review it' });
	});

	it('carries on in a workspace on a new branch, and tells its agent with the next message', () => {
		const { workspaces, sent, create } = setup();
		const id = create('Fix the bug');
		workspaces.record(id, { kind: 'worktree', path: '/wt/abc', branch: 'geordi/abc' });
		workspaces.record(id, { kind: 'turn.completed' });

		workspaces.continued(id, 'geordi/abc-2');
		const workspace = workspaces.get(id);
		expect(workspace.worktree).toEqual({ path: '/wt/abc', branch: 'geordi/abc-2' });
		// the conversation is as it was, with a word about what happened
		expect(workspace.transcript.map((item) => item.kind)).toEqual(['user', 'turn', 'note']);
		// a daemon asked to bring the worktree back would bring back this branch
		expect(workspaces.ref(id)).toMatchObject({ branch: 'geordi/abc-2' });

		workspaces.send(id, 'Now the next thing');
		const turn = sent.at(-1) as Extract<ForgeMessage, { type: 'agent.message' }>;
		expect(turn.prompt).not.toContain('name_workspace');
		expect(turn.prompt).toMatch(
			/^\(A note from Geordi.*geordi\/abc-2[\s\S]*\n\nNow the next thing$/
		);
		// said once: the message after that is just the message
		expect(workspaces.get(id).transcript.at(-1)).toMatchObject({
			kind: 'user',
			text: 'Now the next thing'
		});
		workspaces.record(id, { kind: 'turn.completed' });
		workspaces.send(id, 'And another');
		expect((sent.at(-1) as typeof turn).prompt).toBe('And another');
	});

	it('tells Claude that Geordi started it only once that was chosen, and after a restart', () => {
		const { workspaces, sent, create, store, repos, dispatch } = setup();
		create('Off by default');
		expect(sent.at(-1)).not.toHaveProperty('identify');

		workspaces.preferences.set({ identifyClaude: true });
		create('Now on');
		expect(sent.at(-1)).toMatchObject({ agent: 'claude', identify: true });
		create('Not Claude', 'codex');
		expect(sent.at(-1)).not.toHaveProperty('identify');

		const replayed = createWorkspaces(store, repos, dispatch);
		expect(replayed.preferences.get()).toMatchObject({ identifyClaude: true });
		replayed.preferences.set({ identifyClaude: false });
		expect(replayed.preferences.get()).toMatchObject({ identifyClaude: false });
	});

	it('starts a new provider with recent history once, even across a forge restart', () => {
		const { workspaces, sent, create, store, repos, dispatch } = setup();
		const id = create('Fix the bug');
		acknowledgePrompt(workspaces, sent.at(-1));
		workspaces.record(id, { kind: 'resume', id: 'claude-session' });
		workspaces.configure(id, { permissionMode: 'auto', effort: 'high' });
		expect(() => workspaces.configure(id, {}, null, 'codex')).toThrow();
		workspaces.record(id, { kind: 'text', text: 'Fixed the parser.' });
		workspaces.record(id, { kind: 'turn.completed' });
		workspaces.configure(id, { model: 'gpt' }, null, 'codex');
		const restarted = createWorkspaces(store, repos, dispatch);
		restarted.send(id, 'Test it');
		expect(sent.at(-1)).toMatchObject({
			agent: 'codex',
			resumeId: null,
			settings: { model: 'gpt', permissionMode: 'auto' },
			prompt: expect.stringMatching(/Fix the bug.*Fixed the parser.*Test it$/s)
		});
		expect(restarted.get(id).transcript.at(-1)).toMatchObject({ kind: 'user', text: 'Test it' });
		acknowledgePrompt(restarted, sent.at(-1));
		restarted.record(id, { kind: 'resume', id: 'codex-session' });
		restarted.record(id, { kind: 'turn.completed' });
		restarted.send(id, 'Continue');
		expect(sent.at(-1)).toMatchObject({ resumeId: 'codex-session', prompt: 'Continue' });
	});

	it('runs the next turn with the model and effort chosen since', () => {
		const { workspaces, sent, create, store } = setup();
		const id = create('Fix the bug');
		workspaces.record(id, { kind: 'turn.completed' });

		workspaces.configure(id, { model: 'opus', effort: 'high' });
		workspaces.configure(id, { model: 'opus', effort: 'high' }); // nothing new: nothing recorded
		expect(store.readAll().filter((event) => event.type === 'workspace.configured')).toHaveLength(
			1
		);
		expect(() => workspaces.configure(id, { model: '--evil' })).toThrow();

		workspaces.send(id, 'And the other one');
		expect(sent.at(-1)).toMatchObject({ settings: { model: 'opus', effort: 'high' } });

		// taking a choice back leaves it to the agent's CLI again
		workspaces.configure(id, { model: 'opus' });
		expect(workspaces.get(id).settings).toEqual({ model: 'opus' });
	});

	it('says what a turn runs with when the settings change meanwhile', () => {
		const { workspaces, repo, sent, store, repos, dispatch } = setup();
		let w = workspaces;
		const started = { model: 'opus', permissionMode: 'full-access' } as const;
		const id = w.create({
			repoId: repo.id,
			teamChat: true,
			agent: 'claude',
			settings: started,
			prompt: 'Go'
		});
		const member = () => {
			const before = w.workspaceChat(id)!.members[0];
			// Every state survives a restart of the forge.
			w = createWorkspaces(store, repos, dispatch);
			expect(w.workspaceChat(id)!.members[0]).toEqual(before);
			return before;
		};
		expect(member()).not.toHaveProperty('runningSettings');

		w.configure(id, { ...started, permissionMode: 'sandboxed' });
		expect(member()).toMatchObject({ permissionMode: 'sandboxed', runningSettings: started });
		w.configure(id, { model: 'haiku', permissionMode: 'sandboxed' });
		w.steer(id, 'And this');
		w.record(id, { kind: 'turn.started' });
		expect(member()).toMatchObject({ model: 'haiku', runningSettings: started });
		w.configure(id, started);
		expect(member()).not.toHaveProperty('runningSettings');

		w.configure(id, { ...started, permissionMode: 'sandboxed' });
		readsAll(w, sent, id);
		w.record(id, { kind: 'turn.completed' });
		expect(member()).not.toHaveProperty('runningSettings');
	});

	it.each([
		['sandboxed', 'full-access'],
		['full-access', 'sandboxed']
	] as const)(
		'sends a first message again with what its turn began with (%s, then %s)',
		(before, after) => {
			const { workspaces: original, sent, repo, store, repos, dispatch } = setup();
			const id = original.create({
				repoId: repo.id,
				teamChat: true,
				agent: 'claude',
				settings: { permissionMode: before },
				prompt: 'Go'
			});
			original.configure(id, { permissionMode: after });
			// The daemon never said that it got the message, and knows of no turn.
			const w = createWorkspaces(store, repos, dispatch);
			const running = () => w.workspaceChat(id)!.members[0].runningSettings;
			sent.length = 0;
			w.reconcile([]);
			expect(sent).toMatchObject([{ prompt: 'Go', settings: { permissionMode: before } }]);
			const received = (cursor: string) => {
				const message = sent.at(-1);
				if (message?.type !== 'agent.message') throw new Error('Missing message');
				w.record(id, { kind: 'message.received', id: message.deliveryId! }, cursor);
			};
			received('first/10');
			expect(running()).toEqual({ permissionMode: before });

			// What waited is a turn of its own, and so is taking up one that was cut off.
			w.send(id, 'Next');
			w.record(id, { kind: 'turn.completed' });
			expect(sent.at(-1)).toMatchObject({ prompt: 'Next', settings: { permissionMode: after } });
			received('next/10');
			expect(running()).toBeUndefined();
			w.configure(id, { permissionMode: before });
			w.record(id, { kind: 'turn.failed', error: 'Lost', interrupted: true });
			w.send(id, RESUME.prompt, 'person', [], RESUME.id);
			expect(sent.at(-1)).toMatchObject({ settings: { permissionMode: before } });
			expect(running()).toBeUndefined();
		}
	);

	it.each([
		['a new CLI', 'new/10', undefined],
		['the old CLI', 'old/90', { permissionMode: 'full-access' }]
	] as const)(
		'steers with the settings chosen since, and follows a late one into %s',
		(_, cursor, still) => {
			const { workspaces: w, sent, repo } = setup();
			const id = w.create({
				repoId: repo.id,
				teamChat: true,
				agent: 'claude',
				settings: { permissionMode: 'full-access' },
				prompt: 'Go'
			});
			const received = (index: number, at: string) => {
				const message = sent[index];
				if (message?.type !== 'agent.message') throw new Error('Missing message');
				w.record(id, { kind: 'message.received', id: message.deliveryId! }, at);
			};
			const running = () => w.workspaceChat(id)!.members[0].runningSettings;
			received(0, 'old/10');
			w.configure(id, { permissionMode: 'auto' });
			w.send(id, 'Afterwards');
			w.steer(id, 'Hurry');
			expect(sent.at(-1)).toMatchObject({
				prompt: 'Hurry',
				settings: { permissionMode: 'auto' }
			});
			expect(running()).toEqual({ permissionMode: 'full-access' });

			// The turn ends before the agent has the steering message: which CLI gets it is open.
			// It has a turn to come, which what is queued waits for.
			w.record(id, { kind: 'turn.completed' }, 'old/80');
			expect(sent.at(-1)).toMatchObject({ prompt: 'Hurry' });
			expect(w.get(id)).toMatchObject({ status: 'running', queue: ['Afterwards'] });
			expect(running()).toEqual({ permissionMode: 'full-access' });
			received(1, cursor);
			w.record(id, { kind: 'turn.started' }, cursor + '0');
			expect(running()).toEqual(still);
			w.record(id, { kind: 'turn.completed' }, cursor + '00');
			expect(sent.at(-1)).toMatchObject({
				prompt: 'Afterwards',
				settings: { permissionMode: 'auto' }
			});
			received(2, 'last/10');
			expect(running()).toBeUndefined();
			w.record(id, { kind: 'turn.completed' }, 'last/20');
			w.send(id, 'Next');
			expect(running()).toBeUndefined();
		}
	);

	it('keeps the queue waiting for a late steering message across a restart of the forge', () => {
		const { workspaces, sent, create, store, repos, dispatch } = setup();
		const id = create('Go');
		readsAll(workspaces, sent, id);
		workspaces.send(id, 'Afterwards');
		workspaces.steer(id, 'Hurry');
		const late = sent.at(-1);
		workspaces.record(id, { kind: 'turn.completed' }, 'cli/80');
		const waits = { status: 'running', queue: ['Afterwards'] };

		// It is said again for as long as nothing confirms it.
		let w = createWorkspaces(store, repos, dispatch);
		w.reconcile([id]);
		expect(sent.at(-1)).toMatchObject({ prompt: 'Hurry' });
		expect(w.get(id)).toMatchObject(waits);

		// Confirmed, but its turn was not heard of yet.
		acknowledgePrompt(w, late);
		w = createWorkspaces(store, repos, dispatch);
		w.reconcile([id]);
		w.record(id, { kind: 'turn.started' }, 'cli/90');
		expect(w.get(id)).toMatchObject(waits);

		w.record(id, { kind: 'turn.completed' }, 'cli/99');
		expect(sent.at(-1)).toMatchObject({ prompt: 'Afterwards' });
	});

	it('goes on with the queue if the forge went away right after it recorded a turn’s end', () => {
		const { workspaces, sent, create, store, repos, dispatch } = setup();
		const id = create('Go');
		readsAll(workspaces, sent, id);
		workspaces.send(id, 'Afterwards');
		store.append({
			type: 'workspace.output',
			stream: `workspace:${id}`,
			data: { id, event: { kind: 'turn.completed' }, cursor: 'cli/80' }
		});
		const w = createWorkspaces(store, repos, dispatch);
		w.record(id, { kind: 'turn.completed' }, 'cli/80'); // said again: it had no answer
		w.record(id, { kind: 'turn.completed' }, 'cli/80');
		expect(sent.filter((m) => m.type === 'agent.message').map((m) => m.prompt)).toEqual([
			'Go',
			'Afterwards'
		]);
	});

	it.each([
		['a new CLI', 'new', undefined],
		['the old CLI', 'old', { permissionMode: 'full-access' }]
	] as const)('follows a message that waited for the turn’s end into %s', (_, cli, still) => {
		const { workspaces, sent, repo, store, repos, dispatch } = setup();
		let w = workspaces;
		const id = w.create({
			repoId: repo.id,
			teamChat: true,
			agent: 'claude',
			settings: { permissionMode: 'full-access' },
			prompt: 'Go'
		});
		const received = (cursor: string) => {
			const message = sent.at(-1);
			if (message?.type !== 'agent.message') throw new Error('Missing message');
			w.record(id, { kind: 'message.received', id: message.deliveryId! }, cursor);
		};
		const running = () => {
			// Every state survives a restart of the forge.
			w = createWorkspaces(store, repos, dispatch);
			return w.workspaceChat(id)!.members[0].runningSettings;
		};
		received('old/10');
		w.configure(id, { permissionMode: 'auto' });
		w.send(id, 'Afterwards');
		w.record(id, { kind: 'turn.completed' }, 'old/80');
		expect(sent.at(-1)).toMatchObject({
			prompt: 'Afterwards',
			settings: { permissionMode: 'auto' }
		});
		expect(running()).toEqual({ permissionMode: 'full-access' });
		received(cli + '/90');
		expect(running()).toEqual(still);

		w.record(id, { kind: 'turn.completed' }, cli + '/95');
		w.send(id, 'Next');
		expect(sent.at(-1)).toMatchObject({ settings: { permissionMode: 'auto' } });
		expect(running()).toBeUndefined();
		received('next/10');
		expect(running()).toBeUndefined();
	});

	it('keeps what an idle agent’s background work runs with until the next message', () => {
		const { workspaces: w, sent, repo } = setup();
		const id = w.create({
			repoId: repo.id,
			teamChat: true,
			agent: 'claude',
			settings: { permissionMode: 'full-access' },
			prompt: 'Go'
		});
		const running = (tasks = 0) =>
			w.workspaceChat(id, () => Array(tasks).fill({ type: 'terminal' }))!.members[0]
				.runningSettings;
		acknowledgePrompt(w, sent.at(-1));
		w.record(id, { kind: 'turn.completed' });
		w.configure(id, { permissionMode: 'sandboxed' });
		expect(running()).toBeUndefined();
		expect(running(1)).toEqual({ permissionMode: 'full-access' });
		w.record(id, { kind: 'turn.started' });
		expect(running()).toEqual({ permissionMode: 'full-access' });
		w.record(id, { kind: 'turn.completed' });
		// The daemon starts the CLI anew for this one.
		w.send(id, 'Go on');
		expect(running()).toBeUndefined();
	});

	it('keeps Auto Mode when only the model changes and sends a mode-only change on the next turn', () => {
		const { workspaces, sent, create } = setup();
		const id = create('Start');
		workspaces.configure(id, { permissionMode: 'auto' });
		workspaces.configure(id, { model: 'opus' });
		expect(workspaces.get(id).settings).toEqual({ model: 'opus', permissionMode: 'auto' });
		workspaces.configure(id, { model: 'opus', permissionMode: 'full-access' });
		workspaces.record(id, { kind: 'turn.completed' });
		workspaces.send(id, 'Continue');
		expect(sent.at(-1)).toMatchObject({
			settings: { model: 'opus', permissionMode: 'full-access' }
		});
	});

	it('starts a turn on creation and records daemon output', () => {
		const { workspaces, sent, repo, create } = setup();
		const id = create('Fix the bug\nplease');

		expect(sent).toEqual([
			{
				type: 'agent.message',
				workspaceId: id,
				worktreeId: id,
				agent: 'claude',
				settings: {},
				repoPath: repo.path,
				worktreeParent: repo.id,
				apiToken: expect.any(String),
				resumeId: null,
				instructions: expect.stringContaining('inside Geordi'),
				offerPresets: true,
				prompt: 'Fix the bug\nplease',
				deliveryId: expect.any(String)
			}
		]);
		expect(workspaces.get(id)).toMatchObject({
			title: 'Fix the bug',
			status: 'running',
			parentId: null,
			worktreeId: id
		});

		workspaces.record(id, { kind: 'worktree', path: '/wt', branch: 'geordi/x' });
		workspaces.record(id, { kind: 'resume', id: 'cli-session' });
		workspaces.record(id, { kind: 'tool', id: 't1', name: 'Read', input: '{}' });
		workspaces.record(id, { kind: 'tool.result', id: 't1', output: 'contents', isError: false });
		workspaces.record(id, { kind: 'text', text: 'Done.' });
		workspaces.record(id, { kind: 'turn.completed' });

		const workspace = workspaces.get(id);
		expect(workspace).toMatchObject({
			status: 'idle',
			resumeId: 'cli-session',
			worktree: { path: '/wt', branch: 'geordi/x' }
		});
		expect(workspace.transcript.map((item) => item.kind)).toEqual(['user', 'tool', 'text', 'turn']);
		expect(workspace.transcript[1]).toMatchObject({ output: '', isError: false });
	});

	it('shortens a long title that is also the name of a tool, between characters', () => {
		const { workspaces: w, create } = setup();
		const id = create('Run it');
		const title = 'x'.repeat(298) + '😀'.repeat(5000);
		w.record(id, { kind: 'tool', id: 'a', name: title, input: '{}', title });
		w.record(id, { kind: 'tool.result', id: 'a', output: '', isError: false });
		const short = 'x'.repeat(298) + '…';
		expect(w.get(id).transcript[1]).toMatchObject({ name: short, title: short });
	});

	it('leaves what tools and turns hold in the log, for whoever opens them', () => {
		const { workspaces: w, create, store, repos, dispatch } = setup();
		const id = create('Edit it');
		const follower = w.followTranscript(id);
		follower.read();
		const input = JSON.stringify({ command: 'x'.repeat(5000) });
		const patch = 'diff --git a/a b/a\n';
		const files = [{ operation: 'modify', path: 'a' }];
		w.record(id, { kind: 'tool', id: 'a', name: 'Bash', input: '{}', title: 'Bash' });
		w.record(id, { kind: 'tool.update', id: 'a', input, title: 'y'.repeat(5000) });
		// one that runs is shown live, with its input
		expect(w.get(id).transcript[1]).toMatchObject({ input, output: null });
		w.record(id, {
			kind: 'tool.result',
			id: 'a',
			output: 'long output',
			isError: false,
			diff: { files, patch }
		});
		w.record(id, { kind: 'tool', id: 'b', name: 'Read', input: '{"file_path":"/wt/a.txt"}' });
		w.record(id, { kind: 'tool.result', id: 'b', output: 'failed', isError: true });
		const blobs = { old: '1', new: '2' };
		const turn = { files: [{ ...files[0], blobs }], added: 1, removed: 2, patch };
		w.record(id, { kind: 'turn.completed', diff: turn });

		const { edits } = follower.read() as { edits: unknown[] };
		follower.close();
		const whole = w.get(id).transcript;
		expect(JSON.stringify(edits.slice(-3))).not.toMatch(/long output|xxx|diff --git|blobs/);
		expect(edits.at(-1)).toEqual([3, 0, whole[3]]);
		const [a, b, end] = whole.slice(1);
		if (a.kind !== 'tool' || b.kind !== 'tool' || end.kind !== 'turn') throw new Error('kinds');
		expect(a).toMatchObject({ input: '', output: '' });
		expect(a.title).toHaveLength(300);
		expect(a.diff).toBeUndefined();
		// what names a row without a title stays
		expect(b).toMatchObject({ input: '/wt/a.txt', output: '', isError: true });
		expect(end.diff).toEqual({ files, added: 1, removed: 2 });

		w.archive(id);
		const replay = createWorkspaces(store, repos, dispatch);
		expect(replay.get(id).transcript).toEqual(whole);
		const reads = vi.spyOn(store, 'readStream');
		const event = vi.spyOn(store, 'readEvent');
		expect(replay.details(a.source!)).toEqual({
			input,
			output: 'long output',
			diff: { files, patch }
		});
		// its output and diff are in one event
		expect(event).toHaveBeenCalledTimes(2);
		expect(replay.details(b.source!)).toEqual({
			input: '{"file_path":"/wt/a.txt"}',
			output: 'failed'
		});
		expect(replay.details(end.source!)).toEqual({ diff: turn });
		expect(reads).not.toHaveBeenCalled();
		// only what agents said is served
		expect(replay.details({ output: 1 })).toBeUndefined();
		expect(replay.details({ diff: b.source!.output })).toBeUndefined();
		expect(replay.details({ ...b.source, diff: undefined })?.output).toBe('failed');
		replay.purge([id]);
		expect(replay.details(a.source!)).toBeUndefined();
	});

	it('completes a tool call with what later updates say of it', () => {
		const { workspaces, create } = setup();
		const id = create('Read a file');
		workspaces.record(id, {
			kind: 'tool',
			id: 't1',
			name: 'Read',
			input: '{}',
			title: 'Read File'
		});
		workspaces.record(id, {
			kind: 'tool.update',
			id: 't1',
			input: '{"file_path":"/wt/a.txt"}',
			title: 'Read a.txt',
			toolKind: 'read',
			locations: [{ path: '/wt/a.txt', line: 1 }]
		});
		workspaces.record(id, { kind: 'tool.update', id: 'unknown', title: 'Nothing' });
		expect(workspaces.get(id).transcript.filter((item) => item.kind === 'tool')).toEqual([
			{
				kind: 'tool',
				id: 't1',
				name: 'Read',
				input: '{"file_path":"/wt/a.txt"}',
				title: 'Read a.txt',
				toolKind: 'read',
				locations: [{ path: '/wt/a.txt', line: 1 }],
				output: null,
				isError: false,
				source: { input: expect.any(Number) },
				at: expect.any(String)
			}
		]);
	});

	it('records a late result once on its original tool after a forge restart', () => {
		const { workspaces, create, store, repos, dispatch, sent } = setup();
		const id = create('Run a command in the background');
		const tool = { kind: 'tool', id: 'cmd', name: 'exec_command', input: './probe-task' } as const;
		workspaces.record(id, tool);
		workspaces.record(id, { kind: 'text', text: 'WAITING' });
		workspaces.record(id, { kind: 'turn.completed' });
		const restarted = createWorkspaces(store, repos, dispatch);
		const before = store.readAll().length;
		const commands = sent.length;
		const result = { kind: 'tool.result', id: 'cmd', output: '', isError: true } as const;

		// The detached host can repeat the tool announcement before its late result.
		restarted.record(id, { ...tool, input: '' });
		restarted.record(id, { ...result, id: 'unknown' });
		restarted.record(id, result, 'host/50');
		restarted.record(id, result, 'host/50');
		restarted.record(id, { ...result, output: 'duplicate' }, 'host/60');

		expect(store.readAll()).toHaveLength(before + 1);
		expect(sent).toHaveLength(commands);
		expect(createWorkspaces(store, repos, dispatch).get(id)).toMatchObject({
			status: 'idle',
			lastTurn: 'completed',
			transcript: [
				{ kind: 'user' },
				{ ...tool, output: '', isError: true },
				{ kind: 'text', text: 'WAITING' },
				{ kind: 'turn' }
			]
		});
	});

	it('starts a child from the repository’s base, or from the branch it is given', () => {
		const { workspaces, repo } = setup();
		const id = workspaces.create({ repoId: repo.id, agent: 'claude', prompt: 'Go' });
		const fresh = workspaces.agents.start(id, { worktree: 'own', prompt: 'Help' });
		expect(workspaces.ref(fresh.id)).not.toHaveProperty('base');

		workspaces.record(id, { kind: 'worktree', path: '/wt', branch: 'geordi/lead' });
		const built = workspaces.agents.start(id, {
			worktree: 'own',
			base: 'geordi/lead',
			prompt: 'Build on it'
		});
		expect(workspaces.ref(built.id)).toMatchObject({ base: 'geordi/lead' });
		// one base, as it was given: the comparison never moves to another branch
		workspaces.onBranch(id, 'perf/renamed');
		expect(workspaces.ref(built.id)).toMatchObject({ base: 'geordi/lead' });
	});

	it('starts a workspace from a branch a person chose, and refuses what is no branch name', () => {
		const { workspaces, repo } = setup();
		const id = workspaces.create({ repoId: repo.id, agent: 'claude', prompt: 'Go', base: 'dev' });
		expect(workspaces.ref(id)).toMatchObject({ base: 'dev' });
		expect(() =>
			workspaces.create({ repoId: repo.id, agent: 'claude', prompt: 'Go', base: '-x' })
		).toThrow(refusal(/not a branch name/));
	});

	it('compares a worktree with another base from then on, for everyone working in it', () => {
		const { workspaces, repo, store, repos, dispatch } = setup();
		const id = workspaces.create({ repoId: repo.id, agent: 'claude', prompt: 'Go', base: 'dev' });
		const aide = workspaces.join(id);

		// a reviewer working there moves it for the worktree's owner
		workspaces.setBase(aide, 'release/2', 'person');
		expect(workspaces.ref(id)).toMatchObject({ base: 'release/2' });
		expect(workspaces.ref(aide)).toMatchObject({ base: 'release/2' });
		const recorded = store.readAll().length;
		workspaces.setBase(id, 'release/2');
		expect(store.readAll().length).toBe(recorded);
		// said in the conversation: what the changes are shown against is never changed unseen
		expect(workspaces.get(id).transcript.at(-1)).toMatchObject({
			kind: 'note',
			text: 'Base branch is now release/2'
		});
		workspaces.record(id, { kind: 'worktree', path: '/wt', branch: 'geordi/mine' });
		expect(() => workspaces.setBase(id, 'geordi/mine')).toThrow(refusal(/its own branch/));

		// back to where work in the repository starts, as on a replay
		workspaces.setBase(id, null);
		const replay = createWorkspaces(store, repos, dispatch);
		expect(replay.ref(id)).not.toHaveProperty('base');
		expect(replay.get(aide).base).toBeNull();
	});

	it('runs every turn with the model and effort chosen, and hands them on to agents it starts', () => {
		const { workspaces, sent, repo } = setup();
		const settings = { model: 'opus', effort: 'high', permissionMode: 'auto' } as const;
		const id = workspaces.create({ repoId: repo.id, agent: 'claude', settings, prompt: 'Go' });
		workspaces.record(id, { kind: 'worktree', path: '/wt', branch: 'geordi/lead' });
		workspaces.record(id, { kind: 'turn.completed' });
		workspaces.send(id, 'More');
		const same = workspaces.agents.start(id, { worktree: 'own', prompt: 'Help' });
		const other = workspaces.agents.start(id, { worktree: 'own', agent: 'codex', prompt: 'Help' });

		const turns = sent.filter((message) => message.type === 'agent.message');
		expect(turns.map((turn) => turn.settings)).toEqual([
			settings,
			settings,
			settings,
			{ permissionMode: 'auto' }
		]);
		expect(workspaces.get(same.id).settings).toEqual(settings);
		// another kind of agent knows other models
		expect(workspaces.get(other.id).settings).toEqual({ permissionMode: 'auto' });
	});

	it('refuses a model or effort that could be mistaken for a flag', () => {
		const { workspaces, repo } = setup();
		const create = (settings: { model?: string; effort?: string }) =>
			workspaces.create({ repoId: repo.id, agent: 'claude', settings, prompt: 'Go' });
		expect(() => create({ model: '--dangerously-skip-permissions' })).toThrow();
		expect(() => create({ effort: 'high; rm -rf /' })).toThrow();
		// nothing chosen is nothing recorded
		expect(workspaces.get(create({ model: '', effort: undefined })).settings).toEqual({});
	});

	it('resumes the CLI session on follow-up messages', () => {
		const { workspaces, sent, create } = setup();
		const id = create('One', 'codex');
		workspaces.record(id, { kind: 'resume', id: 'thread-1' });
		workspaces.record(id, { kind: 'turn.completed' });

		workspaces.send(id, 'Two');
		expect(sent[1]).toMatchObject({ type: 'agent.message', resumeId: 'thread-1', prompt: 'Two' });
	});

	it('keeps action identity through a queued repair, a forge restart and the end of the turn', () => {
		const { workspaces, store, repos, dispatch, create } = setup();
		const id = create('Investigate');
		workspaces.send(id, 'Skip this');
		workspaces.send(id, 'Repair', null, [], 'fix-checks');
		expect(workspaces.summary(id).activeAction).toBeUndefined();
		workspaces.dequeue(id, 0, 'Skip this');
		const restored = createWorkspaces(store, repos, dispatch);
		restored.record(id, { kind: 'turn.completed' });
		expect(restored.summary(id).activeAction).toBe('fix-checks');
		const replay = createWorkspaces(store, repos, dispatch);
		expect(replay.summary(id).activeAction).toBe('fix-checks');
		replay.record(id, { kind: 'turn.failed', error: 'Stopped' });
		expect(replay.summary(id).activeAction).toBeUndefined();
	});

	it('queues messages sent while the agent works, and sends them one turn at a time', () => {
		const { workspaces, sent, create } = setup();
		const id = create('One');
		workspaces.send(id, 'Two');
		workspaces.send(id, 'Three');
		expect(sent).toHaveLength(1);
		expect(workspaces.get(id)).toMatchObject({ status: 'running', queue: ['Two', 'Three'] });

		workspaces.record(id, { kind: 'turn.completed' });
		expect(sent.at(-1)).toMatchObject({ type: 'agent.message', prompt: 'Two' });
		expect(workspaces.get(id)).toMatchObject({ status: 'running', queue: ['Three'] });

		workspaces.record(id, { kind: 'turn.completed' });
		expect(sent.at(-1)).toMatchObject({ prompt: 'Three' });
		workspaces.record(id, { kind: 'turn.completed' });
		expect(workspaces.get(id)).toMatchObject({ status: 'idle', queue: [] });
		expect(sent).toHaveLength(3);
		expect(
			workspaces.get(id).transcript.flatMap((item) => (item.kind === 'user' ? [item.text] : []))
		).toEqual(['One', 'Two', 'Three']);
	});

	it('remembers how the latest turn ended, until the next one starts (FDR-008)', () => {
		const { workspaces, create } = setup();
		const id = create('Go');
		expect(workspaces.get(id).lastTurn).toBeNull();
		workspaces.record(id, { kind: 'turn.completed' });
		expect(workspaces.get(id).lastTurn).toBe('completed');
		workspaces.send(id, 'Again');
		expect(workspaces.get(id).lastTurn).toBeNull();
		workspaces.record(id, { kind: 'turn.failed', error: 'Out of tokens' });
		expect(workspaces.get(id).lastTurn).toBe('failed');
		workspaces.send(id, 'Once more');
		workspaces.record(id, { kind: 'turn.failed', error: 'Stopped' });
		expect(workspaces.get(id).lastTurn).toBe('stopped');
	});

	it('keeps a workspace snoozed until a person wakes it or prompts it, also across a restart', () => {
		const { workspaces, store, repos, dispatch, create } = setup();
		const id = create('One');
		const other = create('Other');
		workspaces.record(id, { kind: 'turn.completed' });
		workspaces.setSnooze(id, 'indefinitely');
		expect(workspaces.get(id).snoozedUntil).toBe('indefinitely');
		// agent activity leaves the workspace snoozed
		workspaces.send(id, 'From an agent', other);
		workspaces.record(id, { kind: 'turn.completed' });
		const restored = createWorkspaces(store, repos, dispatch);
		expect(restored.get(id).snoozedUntil).toBe('indefinitely');
		restored.send(id, 'Two');
		expect(restored.get(id).snoozedUntil).toBeNull();
		const again = createWorkspaces(store, repos, dispatch);
		expect(again.get(id).snoozedUntil).toBeNull();
		again.setSnooze(id, 'indefinitely');
		expect(again.get(id).snoozedUntil).toBe('indefinitely');
		again.setSnooze(id, null);
		expect(createWorkspaces(store, repos, dispatch).get(id).snoozedUntil).toBeNull();
	});

	it('wakes supervisors when a person prompts or unsnoozes a descendant', () => {
		const { workspaces, create } = setup();
		const root = create('Root');
		workspaces.record(root, { kind: 'turn.completed' });
		const child = workspaces.agents.start(root, { worktree: 'own', prompt: 'Help' }).id;
		workspaces.record(child, { kind: 'turn.completed' });
		workspaces.setSnooze(root, 'indefinitely');
		workspaces.send(child, 'Explain this');
		expect(workspaces.get(root).snoozedUntil).toBeNull();
		// Unsnoozing does the same.
		workspaces.setSnooze(root, 'indefinitely');
		workspaces.setSnooze(child, null);
		expect(workspaces.get(root).snoozedUntil).toBeNull();
	});

	it.each(['workspace.setAside', 'workspace.deactivated'])(
		'replays %s as an indefinite snooze',
		(type) => {
			const { store, repos, dispatch, create } = setup();
			const id = create('One');
			store.append({ type, stream: `workspace:${id}`, data: { id } } as never);
			expect(createWorkspaces(store, repos, dispatch).get(id).snoozedUntil).toBe('indefinitely');
		}
	);

	it('keeps a workspace locked against archiving until a person unlocks it, across a restart', () => {
		const { workspaces, store, repos, dispatch, create } = setup();
		const id = create('One');
		workspaces.record(id, { kind: 'turn.completed' });
		workspaces.lock(id, true);
		expect(() => workspaces.archive(id)).toThrow();
		const restored = createWorkspaces(store, repos, dispatch);
		expect(restored.get(id).locked).toBe(true);
		restored.lock(id, false);
		expect(createWorkspaces(store, repos, dispatch).get(id).locked).toBe(false);
	});

	it('lets a waiting message be taken back', () => {
		const { workspaces, sent, create } = setup();
		const id = create('One');
		workspaces.send(id, 'Two');
		workspaces.send(id, 'Three');
		workspaces.dequeue(id, 0, 'Two');
		workspaces.dequeue(id, 7, 'Nothing');
		// the queue moved on since it was looked at: nothing is taken back, rather than the wrong one
		workspaces.dequeue(id, 0, 'Two');
		expect(workspaces.get(id).queue).toEqual(['Three']);

		workspaces.record(id, { kind: 'turn.completed' });
		expect(sent.at(-1)).toMatchObject({ prompt: 'Three' });
	});

	it('holds waiting messages after a failed turn, until the user says something', () => {
		const { workspaces, sent, create } = setup();
		const id = create('One');
		workspaces.send(id, 'Two');
		workspaces.record(id, { kind: 'turn.failed', error: 'Stopped' });
		expect(sent).toHaveLength(1);
		expect(workspaces.get(id)).toMatchObject({ status: 'idle', queue: ['Two'] });

		// what was waiting goes first, in order
		workspaces.send(id, 'Three');
		expect(sent.at(-1)).toMatchObject({ prompt: 'Two' });
		expect(workspaces.get(id).queue).toEqual(['Three']);
	});

	it('queues a steer to a working OpenCode session across forge replay', () => {
		const { workspaces, store, repos, dispatch, sent, create } = setup();
		const id = create('One', 'opencode');
		workspaces.steer(id, 'Two');
		expect(sent).toHaveLength(1);
		const replay = createWorkspaces(store, repos, dispatch);
		expect(replay.get(id).queue).toEqual(['Two']);
		replay.record(id, { kind: 'turn.completed' });
		expect(sent.at(-1)).toMatchObject({ type: 'agent.message', prompt: 'Two' });
		expect(replay.get(id).queue).toEqual([]);
	});

	it('steers a working agent: the message reaches it at once, in the middle of its turn', () => {
		const { workspaces, sent, create } = setup();
		const id = create('One');
		workspaces.send(id, 'Later');
		workspaces.steer(id, 'Not that, this');
		// said to the agent as it works: nothing is stopped for it
		expect(sent.at(-1)).toMatchObject({ type: 'agent.message', prompt: 'Not that, this' });
		expect(sent.some((message) => message.type === 'agent.stop')).toBe(false);
		const workspace = workspaces.get(id);
		expect(workspace).toMatchObject({ status: 'running', queue: ['Later'] });
		expect(workspace.transcript.map((item) => item.kind)).toEqual(['user', 'user']);

		// one turn, with both in it; what waits goes out when it is over
		readsAll(workspaces, sent, id);
		workspaces.record(id, { kind: 'turn.completed' });
		expect(sent.at(-1)).toMatchObject({ prompt: 'Later' });
	});

	it('steering an idle agent is just saying something', () => {
		const { workspaces, sent, create } = setup();
		const id = create('One');
		workspaces.record(id, { kind: 'turn.completed' });
		workspaces.steer(id, 'Two');
		expect(sent.at(-1)).toMatchObject({ type: 'agent.message', prompt: 'Two' });
		expect(workspaces.get(id).status).toBe('running');
	});

	it('delivers pending prompts in order after the daemon returns', () => {
		const { create, store, repos } = setup({ connected: false });
		const id = create('One');
		createWorkspaces(store, repos, () => false).steer(id, 'Two');
		const sent: string[] = [];
		createWorkspaces(store, repos, (message) => {
			if (message.type === 'agent.message') sent.push(message.prompt);
			return true;
		}).reconcile([]);
		expect(sent).toEqual(['One', 'Two']);
	});

	it('replays steering from before it reached a working agent: stopped, then said', () => {
		const { store, repos, dispatch, create } = setup();
		const id = create('One');
		const stream = `workspace:${id}` as const;
		store.append({ type: 'workspace.steered', stream, data: { id, text: 'Two' } });
		store.append({
			type: 'workspace.output',
			stream,
			data: { id, event: { kind: 'turn.failed', error: 'Stopped' } }
		});
		store.append({ type: 'workspace.message', stream, data: { id, text: 'Two', steered: true } });
		const replayed = createWorkspaces(store, repos, dispatch).get(id);
		// being stopped for it is not shown as a failure
		expect(replayed.transcript.map((item) => item.kind)).toEqual(['user', 'turn', 'user']);
		expect(replayed.status).toBe('running');
	});

	it('lets an agent begin a turn of its own accord, and takes what it does then', () => {
		const { workspaces, sent, create } = setup();
		const id = create('One');
		workspaces.record(id, { kind: 'turn.completed' });
		const messages = sent.length;

		// something it ran in the background has finished: it speaks up unasked
		workspaces.record(id, { kind: 'turn.started' });
		expect(workspaces.get(id)).toMatchObject({ status: 'running', lastTurn: null });
		expect(workspaces.agents.authenticate(tokenOf(sent[0]))).toBe(id);
		workspaces.record(id, { kind: 'text', text: 'The build is green.' });
		workspaces.record(id, { kind: 'turn.completed' });
		expect(workspaces.get(id)).toMatchObject({ status: 'idle', lastTurn: 'completed' });
		expect(workspaces.get(id).transcript.slice(-2)).toMatchObject([
			{ text: 'The build is green.' },
			{ kind: 'turn', startedAt: expect.any(String) }
		]);
		expect(sent).toHaveLength(messages); // nothing was asked of the daemon for it
	});

	it('shows what an agent asks, and passes on the answer', () => {
		const { workspaces, sent, create } = setup();
		const id = create('One');
		const questions = [
			{
				question: 'Which database?',
				options: [{ label: 'SQLite' }, { label: 'Postgres' }],
				multiSelect: false
			}
		];
		workspaces.record(id, { kind: 'question', id: 'q1', questions });
		expect(workspaces.summary(id).asking).toBe(true);
		expect(workspaces.get(id).transcript.at(-1)).toMatchObject({ kind: 'question', open: true });

		expect(() => workspaces.answer(id, 'q0', ['SQLite'])).toThrow();
		workspaces.answer(id, 'q1', ['SQLite']);
		expect(sent.at(-1)).toEqual({
			type: 'agent.answer',
			workspaceId: id,
			questionId: 'q1',
			answers: ['SQLite']
		});
		expect(workspaces.get(id)).toMatchObject({ asking: false, status: 'running' });
		expect(workspaces.get(id).transcript.at(-1)).toMatchObject({
			answers: ['SQLite'],
			open: false
		});
		expect(() => workspaces.answer(id, 'q1', ['Postgres'])).toThrow(); // answered already
	});

	it('reopens the forge database and retries only answers without a host receipt', () => {
		const database = join(mkdtempSync(join(tmpdir(), 'geordi-answers-')), 'events.db');
		const { create, workspaces, store, repos, sent: commands } = setup({ database });
		const id = create('One');
		acknowledgePrompt(workspaces, commands.at(-1));
		const questions = [{ question: 'Go on?', options: [], multiSelect: false }];
		for (const key of ['old', 'pending', 'withdrawn'])
			workspaces.record(id, { kind: 'question', id: key, questions });
		store.append({
			type: 'workspace.answered',
			stream: `workspace:${id}`,
			data: { id, question: 'old', answers: ['Yes'] }
		});
		const disconnected = createWorkspaces(store, repos, () => {
			expect(store.readStream(`workspace:${id}`).at(-1)).toMatchObject({
				type: 'workspace.answered',
				data: { pending: true }
			});
			return false;
		});
		expect(() => disconnected.answer(id, 'pending', [])).toThrow();
		disconnected.answer(id, 'pending', ['Yes']);
		disconnected.answer(id, 'pending', ['Yes']);
		disconnected.answer(id, 'withdrawn', ['Wait']);
		disconnected.record(id, { kind: 'question.closed', id: 'withdrawn' });
		store.close();

		const reopened = new EventStore<GeordiEvent>(database);
		const sent: ForgeMessage[] = [];
		const restart = () =>
			createWorkspaces(reopened, createRepos(reopened), (command) => (sent.push(command), true));
		const forge = restart();
		forge.reconcile([id]);
		expect(sent).toEqual([
			{ type: 'agent.answer', workspaceId: id, questionId: 'pending', answers: ['Yes'] }
		]);
		forge.record(id, { kind: 'answer.received', id: 'pending' }, 'host/25');
		forge.record(id, { kind: 'answer.received', id: 'pending' }, 'host/25');
		forge.record(id, { kind: 'question.closed', id: 'pending' });
		const replay = restart();
		replay.reconcile([id]);
		expect(sent).toHaveLength(1);
		const cards = replay.get(id).transcript.filter((item) => item.kind === 'question');
		expect(cards.map((card) => card.delivery)).toEqual([undefined, undefined, 'unconfirmed']);
		expect(
			reopened.readStream(`workspace:${id}`).filter((event) => event.type === 'workspace.answered')
		).toHaveLength(3);
		reopened.close();
	});

	it('keeps async questions available while only blocking questions need attention', () => {
		const { workspaces, create, sent } = setup();
		const id = create('One');
		const questions = [{ question: 'Go on?', options: [], multiSelect: false }];
		acknowledgePrompt(workspaces, sent.at(-1));
		const asyncQuestion = {
			kind: 'question',
			id: 'async',
			questions: questions.map((q) => ({ ...q, optional: true })),
			blocking: false
		} as const;
		workspaces.record(id, asyncQuestion);
		expect(workspaces.summary(id).asking).toBe(false);
		workspaces.record(id, { kind: 'question', id: 'blocking', questions });
		workspaces.record(id, asyncQuestion);
		expect(workspaces.summary(id).asking).toBe(true);
		workspaces.record(id, { kind: 'question.closed', id: 'blocking' });
		expect(workspaces.summary(id).asking).toBe(false);
		expect(() => workspaces.answer(id, 'blocking', ['No'])).toThrow();
		expect(() => workspaces.answer(id, 'async', [''])).toThrow();
		workspaces.answer(id, 'async', ['Yes']);
		workspaces.record(id, { kind: 'turn.completed' });
		workspaces.record(id, { kind: 'turn.started' });
		const count = sent.length;
		workspaces.reconcile([id]);
		expect(sent).toHaveLength(count);
		const cards = workspaces.get(id).transcript.filter((item) => item.kind === 'question');
		expect(cards).toHaveLength(2);
		expect(cards[0]).toMatchObject({ open: false, delivery: 'unconfirmed' });
	});

	it('honors a delayed host receipt after the forge stopped the turn offline', () => {
		const { workspaces, create, store, repos } = setup();
		const id = create('One');
		workspaces.record(id, {
			kind: 'question',
			id: 'q',
			questions: [{ question: 'Continue?', multiSelect: false, options: [] }]
		});
		const offline = createWorkspaces(store, repos, () => false);
		offline.answer(id, 'q', ['Yes']);
		offline.stop(id);
		const card = () => offline.get(id).transcript.find((item) => item.kind === 'question');
		expect(card()?.delivery).toBe('unconfirmed');
		offline.record(id, { kind: 'answer.received', id: 'q' });
		expect(card()?.delivery).toBeUndefined();
		expect(offline.summary(id).status).toBe('idle');
	});

	it('no longer waits for an answer once the turn is over', () => {
		const { workspaces, create } = setup();
		const id = create('One');
		const questions = [{ question: 'Go on?', options: [], multiSelect: false }];
		workspaces.record(id, { kind: 'question', id: 'q1', questions });
		workspaces.record(id, { kind: 'turn.failed', error: 'Stopped' });
		expect(workspaces.get(id).asking).toBe(false);
		expect(workspaces.get(id).transcript.find((item) => item.kind === 'question')).toMatchObject({
			answers: null,
			open: false
		});
		expect(() => workspaces.answer(id, 'q1', ['Yes'])).toThrow();
	});

	it('keeps how full the context is in memory during a turn, and records it once at its end', () => {
		const { store, repos, workspaces, dispatch, create } = setup();
		const id = create('Count');
		workspaces.record(id, { kind: 'turn.started' });
		const changed = vi.fn();
		const unfollow = workspaces.followUsage(changed);
		const recorded = () => store.readAll().filter((event) => event.type === 'workspace.usage');
		expect(workspaces.summary(id).usage).toBeNull();
		for (const used of [1000, 2000, 3000]) workspaces.measure(id, { used, size: 10_000 });
		workspaces.measure(id, { used: 3000, size: 10_000 });
		expect(changed).toHaveBeenCalledTimes(3);
		expect(workspaces.summary(id).usage).toEqual({ used: 3000, size: 10_000 });
		expect(recorded()).toHaveLength(0);

		const cost = { amount: 0.27, currency: 'USD' };
		workspaces.measure(id, { used: 3500, size: 10_000, cost });
		workspaces.record(id, { kind: 'turn.completed' });
		expect(recorded()).toHaveLength(1);
		// after a restart, as it was; a daemon that says it again records nothing new
		const restarted = createWorkspaces(store, repos, dispatch);
		expect(restarted.summary(id).usage).toEqual({ used: 3500, size: 10_000, cost });
		restarted.measure(id, { used: 3500, size: 10_000, cost });
		expect(recorded()).toHaveLength(1);
		// said between turns, it is recorded at once
		restarted.measure(id, { used: 3600, size: 10_000, cost });
		expect(recorded()).toHaveLength(2);
		unfollow();
	});

	it('records what the agent suggests, until its next turn', () => {
		const { store, repos, workspaces, dispatch, create } = setup();
		const id = create('Suggest');
		workspaces.record(id, { kind: 'turn.started' });
		// said while it works, it was meant for a turn that is over
		workspaces.suggest(id, 'Too early');
		expect(workspaces.summary(id).suggestion).toBeNull();
		workspaces.record(id, { kind: 'turn.completed' });
		workspaces.suggest(id, 'Ship it');
		const recorded = () => store.readAll().filter((event) => event.type === 'workspace.suggested');
		// after a restart, still there; a daemon that says it again records nothing new
		const restarted = createWorkspaces(store, repos, dispatch);
		expect(restarted.summary(id).suggestion).toBe('Ship it');
		restarted.suggest(id, 'Ship it');
		expect(recorded()).toHaveLength(1);
		restarted.record(id, { kind: 'turn.started' });
		expect(restarted.summary(id).suggestion).toBeNull();
	});

	it('withdraws a suggestion when a message starts the next turn', () => {
		const { store, repos, workspaces, dispatch, create } = setup();
		const id = create('Suggest');
		workspaces.record(id, { kind: 'turn.started' });
		workspaces.record(id, { kind: 'turn.completed' });
		workspaces.suggest(id, 'Ship it');
		// the reply starts the turn, so the agent's own word of it is dropped
		workspaces.send(id, 'Not yet');
		workspaces.record(id, { kind: 'turn.started' });
		workspaces.record(id, { kind: 'turn.completed' });
		expect(workspaces.summary(id).suggestion).toBeNull();
		expect(createWorkspaces(store, repos, dispatch).summary(id).suggestion).toBeNull();
	});

	it('keeps the queue across a restart', () => {
		const { store, repos, workspaces, dispatch, create } = setup();
		const id = create('One');
		workspaces.send(id, 'Two');
		expect(createWorkspaces(store, repos, dispatch).get(id).queue).toEqual(['Two']);
	});

	it('records a first prompt before dispatch and retries the same delivery after restart', () => {
		const database = join(mkdtempSync(join(tmpdir(), 'geordi-prompts-')), 'events.db');
		const { store, repos, create } = setup({ database });
		const id = create('');
		const verify = vi.fn((command: ForgeMessage) => {
			if (command.type !== 'agent.message') throw new Error('Expected a prompt');
			expect(store.readStream(`workspace:${id}`).at(-1)).toMatchObject({
				type: 'workspace.message',
				data: { deliveryId: command.deliveryId, text: 'One' }
			});
			return false;
		});
		createWorkspaces(store, repos, verify, { secret: 'test' }).send(id, 'One');
		store.close();
		const reopened = new EventStore<GeordiEvent>(database);
		const retry = vi.fn(() => true);
		const restarted = createWorkspaces(reopened, createRepos(reopened), retry, { secret: 'test' });
		restarted.reconcile([]);
		expect(retry).toHaveBeenCalledExactlyOnceWith(verify.mock.calls[0][0]);
		acknowledgePrompt(restarted, verify.mock.calls[0][0]);
		restarted.reconcile([id]);
		expect(retry).toHaveBeenCalledTimes(1);
		reopened.close();
	});

	it('keeps a prompt local if the event store cannot record it', () => {
		const { store, workspaces, create, sent } = setup();
		const id = create('');
		vi.spyOn(store, 'append').mockImplementationOnce(() => {
			throw new Error('Disk full');
		});
		expect(() => workspaces.send(id, 'Run the job')).toThrow('Disk full');
		expect(sent).toEqual([]);
	});

	it('resumes a queue if the forge stopped after recording completion', () => {
		const { store, repos, create, workspaces, sent, dispatch } = setup();
		const id = create('One');
		acknowledgePrompt(workspaces, sent.at(-1));
		workspaces.send(id, 'Two');
		store.append({
			type: 'workspace.output',
			stream: `workspace:${id}`,
			data: { id, event: { kind: 'turn.completed' } }
		});
		const restored = createWorkspaces(store, repos, dispatch);
		restored.reconcile([]);
		const next = sent.at(-1);
		expect(next).toMatchObject({
			type: 'agent.message',
			prompt: 'Two',
			deliveryId: expect.any(String)
		});
		expect(restored.get(id).queue).toEqual([]);
		acknowledgePrompt(restored, next);
		restored.reconcile([id]);
		expect(sent).toHaveLength(2);
	});

	it('takes turns a reconnecting daemon no longer knows about for interrupted', () => {
		const { workspaces, repo, create, sent } = setup();
		const lost = create('One');
		acknowledgePrompt(workspaces, sent.at(-1));
		const alive = create('Two');

		workspaces.reconcile([alive]);
		expect(workspaces.list(repo.id).map((workspace) => [workspace.id, workspace.status])).toEqual([
			[alive, 'running'],
			[lost, 'idle']
		]);
		expect(workspaces.get(lost)).toMatchObject({ lastTurn: 'failed', interrupted: true });
		expect(sent.filter((m) => 'workspaceId' in m && m.workspaceId === lost)).toHaveLength(1);
	});

	it('stops turns a reconnecting daemon still runs but that were given up here', () => {
		const { workspaces, sent, create } = setup({ connected: false });
		const id = create('One');
		workspaces.stop(id);
		expect(workspaces.get(id).status).toBe('idle');

		workspaces.reconcile([id]);
		expect(sent.at(-1)).toEqual({ type: 'agent.stop', workspaceId: id });
	});

	it('takes the end of a turn only once, and nothing of a turn it gave up', () => {
		const { workspaces, sent, create } = setup();
		const id = create('One');
		workspaces.send(id, 'Two');
		workspaces.send(id, 'Three');
		acknowledgePrompt(workspaces, sent[0]);
		const starts = () => sent.filter((message) => message.type === 'agent.message').length;

		// said twice, as a daemon that was killed mid-report does
		workspaces.record(id, { kind: 'turn.completed' });
		workspaces.record(id, { kind: 'turn.started' }); // the next one, as the agent begins it
		workspaces.record(id, { kind: 'turn.started' });
		expect(starts()).toBe(2);
		expect(workspaces.get(id).queue).toEqual(['Three']);

		acknowledgePrompt(workspaces, sent.at(-1));
		// given up while the daemon was away: what it then still says of it is not taken
		workspaces.reconcile([]);
		expect(workspaces.get(id).status).toBe('idle');
		const transcript = workspaces.get(id).transcript.length;
		workspaces.record(id, { kind: 'text', text: 'late' });
		workspaces.record(id, { kind: 'turn.completed' });
		expect(workspaces.get(id).transcript).toHaveLength(transcript);
		expect(starts()).toBe(2); // and its end sets nothing off

		workspaces.send(id, 'Four'); // the nudge to go on, with what waited first
		expect(sent.at(-1)).toMatchObject({ type: 'agent.message', prompt: 'Three' });
	});

	it('lists workspaces per repository without their transcripts', () => {
		const { workspaces, repo, create } = setup();
		create('One');
		const [summary] = workspaces.list(repo.id);
		expect(summary).not.toHaveProperty('transcript');
	});
});

describe('titles', () => {
	it('names a workspace after the first line of its first message, until told better', () => {
		const { store, repos, workspaces, dispatch, create } = setup();
		const id = create('fix the login test\nit times out on CI');
		expect(workspaces.get(id).title).toBe('fix the login test');

		workspaces.retitle(id, '  "Fix flaky login test."\nand some more');
		expect(workspaces.get(id).title).toBe('Fix flaky login test');
		workspaces.retitle(id, '   ');
		workspaces.retitle(id, 'x'.repeat(200));
		expect(workspaces.get(id).title).toHaveLength(80);
		expect(createWorkspaces(store, repos, dispatch).get(id).title).toHaveLength(80);
	});

	it('uses the same short title for an initial prompt and a first message sent later', () => {
		const { workspaces, create } = setup();
		const prefix = '“Please update the workspace header so it shows a shorter';
		const prompt = prefix + ' description while the agent is working.';
		const initial = create(prompt);
		const later = create('');
		workspaces.send(later, prompt);
		for (const id of [initial, later]) {
			expect(workspaces.get(id).title).toBe(prefix + '…');
			expect(workspaces.get(id).transcript).toContainEqual(
				expect.objectContaining({ kind: 'user', text: prompt })
			);
		}
	});

	it('takes the title its agent gives its session, until someone names it', () => {
		const { store, repos, dispatch, workspaces, create } = setup();
		const id = create('Fix the bug in the login flow,\nit fails on Safari');
		// Codex says the prompt back first, whitespace collapsed and maybe cut short
		workspaces.record(id, {
			kind: 'title',
			title: 'Fix the bug in the login flow, it fails on Safari'
		});
		workspaces.record(id, { kind: 'title', title: 'Fix the bug in the login…' });
		expect(workspaces.get(id).title).toBe('Fix the bug in the login flow,');

		workspaces.record(id, { kind: 'title', title: 'Fix Safari login' });
		expect(workspaces.get(id)).toMatchObject({ title: 'Fix Safari login', named: false });
		// Later session updates cannot displace the first title.
		workspaces.record(id, { kind: 'turn.completed' });
		workspaces.record(id, { kind: 'title', title: 'Safari login cookies' });
		expect(workspaces.get(id).title).toBe('Fix Safari login');

		// its agent names it: that holds, whatever its session is called later
		workspaces.agents.name(id, 'Safari login cookie fix');
		workspaces.record(id, { kind: 'title', title: 'Login bug' });
		expect(workspaces.get(id)).toMatchObject({ title: 'Safari login cookie fix', named: true });
		expect(createWorkspaces(store, repos, dispatch).get(id).title).toBe('Safari login cookie fix');
	});

	it('keeps the agent’s choice after Continue and replay until the person renames it', () => {
		const { store, repos, dispatch, workspaces, create } = setup();
		const id = create('Investigate the failing import');
		workspaces.record(id, { kind: 'worktree', path: '/wt', branch: 'old' });
		workspaces.agents.name(id, 'FF-185');
		workspaces.onBranch(id, 'fix/import');
		expect(() => workspaces.agents.name(id, 'Worker XYZ idle')).toThrow();
		workspaces.continued(id, 'next');
		const replayed = createWorkspaces(store, repos, dispatch);
		replayed.record(id, { kind: 'title', title: 'Session update' });
		expect(replayed.get(id).title).toBe('FF-185');
		expect(() => replayed.agents.name(id, 'FF-186')).toThrow(refusal(/already has a name/));
		replayed.rename(id, 'Imports');
		expect(replayed.get(id).title).toBe('Imports');
		expect(() => replayed.agents.name(id, 'Another name')).toThrow();
	});

	it('remembers an agent confirming the prompt title across replay', () => {
		const { store, repos, dispatch, workspaces, create } = setup();
		const id = create('FF-185');
		workspaces.agents.name(id, 'FF-185');
		const replayed = createWorkspaces(store, repos, dispatch);
		replayed.record(id, { kind: 'title', title: 'Import debugging' });
		expect(replayed.get(id)).toMatchObject({ title: 'FF-185', named: true });
	});

	it('omits the naming reminder if the person names the new work before the next turn', () => {
		const { workspaces, sent, create } = setup();
		const id = create('First task');
		workspaces.record(id, { kind: 'turn.completed' });
		workspaces.continued(id, 'next');
		workspaces.rename(id, 'FF-186');
		workspaces.send(id, 'Next task');
		const turn = sent.at(-1) as Extract<ForgeMessage, { type: 'agent.message' }>;
		expect(turn.prompt).toContain('new branch');
		expect(turn.prompt).not.toContain('name_workspace');
	});

	it('keeps a manually confirmed name through agent updates and replay', () => {
		const { store, repos, dispatch, workspaces, create } = setup();
		const id = create('Do the thing');
		workspaces.agents.name(id, 'Investigate login');
		workspaces.rename(id, 'Investigate login');
		workspaces.continued(id, 'next');
		const replayed = createWorkspaces(store, repos, dispatch);
		expect(() => replayed.agents.name(id, 'Agent rename')).toThrow();
		replayed.record(id, { kind: 'title', title: 'Session rename' });
		expect(replayed.get(id).title).toBe('Investigate login');
		replayed.rename(id, ' Login in v2.0. ');
		expect(replayed.get(id).title).toBe('Login in v2.0.');
	});
});

describe('legacy sidebar data', () => {
	it('keeps the previous release’s sidebar order after an upgrade', () => {
		const { store, repo, repos, dispatch, create } = setup();
		const oldest = create('Oldest');
		const middle = create('Middle');
		const newest = create('Newest');
		// Released versions wrote an anchor with no parent for a reorder.
		store.append([
			{
				type: 'workspace.moved',
				stream: `workspace:${oldest}`,
				data: { id: oldest, before: newest }
			},
			{
				type: 'workspace.moved',
				stream: `workspace:${newest}`,
				data: { id: newest, before: null }
			}
		]);
		const upgraded = createWorkspaces(store, repos, dispatch);
		const shown = () => {
			const positions = upgraded.sidebarPositions();
			const entries = upgraded.all().map((workspace) => ({
				...workspace,
				sidebarPosition: positions?.get(workspace.id)
			}));
			return sidebarRows(entries, repos.list())[0].rows.map(({ item }) => item.id);
		};
		expect(shown()).toEqual([oldest, middle, newest]);
		const afterUpgrade = upgraded.create({ repoId: repo.id, agent: 'claude', prompt: 'New work' });
		expect(shown()).toEqual([afterUpgrade, oldest, middle, newest]);
	});

	it('keeps a workspace’s own position when its former supervisor is archived', () => {
		const { store, repo, repos, dispatch, create } = setup();
		const supervisor = create('Supervisor');
		const first = create('First');
		const second = create('Second');
		const child = 'active-child';
		store.append([
			{
				type: 'workspace.created',
				stream: `workspace:${child}`,
				data: { id: child, repoId: repo.id, title: 'Child', agent: 'claude', parentId: supervisor }
			},
			{
				type: 'workspace.moved',
				stream: `workspace:${first}`,
				data: { id: first, before: second }
			},
			{ type: 'workspace.archived', stream: `workspace:${supervisor}`, data: { id: supervisor } }
		]);

		const upgraded = createWorkspaces(store, repos, dispatch);
		const positions = upgraded.sidebarPositions();
		const entries = upgraded.all().map((workspace) => ({
			...workspace,
			sidebarPosition: positions?.get(workspace.id)
		}));
		const [group] = sidebarRows(entries, repos.list());
		expect(group.rows.map(({ item, depth }) => [item.id, depth])).toEqual([
			[child, 0],
			[first, 0],
			[second, 0]
		]);
	});

	it('preserves the visual order of workspaces from former sidebar folders', () => {
		const { store, repos, dispatch, repo, create } = setup();
		const first = create('First');
		const second = create('Second');
		const third = create('Third');
		store.append([
			{
				type: 'item.created',
				stream: 'item:folder',
				data: { id: 'folder', parentId: null, before: null, text: 'Folder', repoId: repo.id }
			},
			{
				type: 'workspace.moved',
				stream: `workspace:${third}`,
				data: { id: third, parentId: 'folder', before: first }
			},
			{
				type: 'workspace.moved',
				stream: `workspace:${first}`,
				data: { id: first, parentId: 'folder', before: third }
			},
			{
				type: 'item.moved',
				stream: 'item:folder',
				data: { id: 'folder', parentId: null, before: second, repoId: repo.id }
			}
		]);
		const upgraded = createWorkspaces(store, repos, dispatch);
		expect([...upgraded.sidebarPositions()!.keys()]).toEqual([first, third, second]);
		expect(upgraded.get(first).parentId).toBeNull();
	});

	it('recovers delegation through legacy items and restores archived workspaces', () => {
		const database = join(mkdtempSync(join(tmpdir(), 'geordi-old-items-')), 'events.db');
		const { store, repo } = setup({ database });
		const old = (type: string, id: string, data: object) =>
			store.append({ type, stream: `${type.split('.')[0]}:${id}`, data: { id, ...data } } as never);
		const created = { repoId: repo.id, agent: 'claude' };
		const workspace = (id: string, title: string, parentId?: string) =>
			old('workspace.created', id, { ...created, title, parentId });
		const item = (id: string, parentId: string) =>
			old('item.created', id, { parentId, before: null, text: id });

		old('workspace.created', 'lead', { ...created, title: 'Lead', inbox: true, parentId: 'inbox' });
		workspace('peer', 'Peer');
		workspace('standalone', 'Standalone');
		item('filed', 'inbox');
		old('workspace.moved', 'standalone', { parentId: 'filed', before: null });

		item('plan', 'lead');
		item('step', 'plan');
		item('attached', 'step');
		workspace('attached', 'Attached to a former todo', 'lead');
		workspace('child', 'Child', 'attached');
		old('item.edited', 'step', { note: 'Old note' });
		old('item.completed', 'step', {});
		old('item.reopened', 'step', {});
		old('item.moved', 'plan', { parentId: 'peer', before: null });
		old('item.deleted', 'step', {});
		old('workspace.titled', 'attached', { title: 'Renamed workspace' });
		old('workspace.message', 'attached', { text: 'Keep my conversation' });
		old('workspace.archived', 'child', {});
		old('workspace.archived', 'attached', {});

		const { workspaces } = setup({ database });
		expect(workspaces.get('lead')).not.toHaveProperty('inbox');
		expect(workspaces.get('lead').parentId).toBeNull();
		expect(workspaces.get('standalone').parentId).toBeNull();
		expect(workspaces.get('attached')).toMatchObject({
			parentId: 'peer',
			title: 'Renamed workspace',
			archivedAt: expect.any(String),
			transcript: expect.arrayContaining([
				expect.objectContaining({ text: 'Keep my conversation' })
			])
		});
		expect(workspaces.get('child').parentId).toBe('attached');
		expect(workspaces.all().map(({ id }) => id)).toEqual(['standalone', 'peer', 'lead']);
		workspaces.restore('attached');
		workspaces.restore('child');
		expect(workspaces.get('child')).toMatchObject({ archivedAt: null, parentId: 'attached' });
		expect(workspaces.descendants('peer')).toEqual(['attached', 'child']);
	});

	it('preserves which agent may supervise a workspace after a historical move', () => {
		const { store, workspaces, create } = setup();
		const previous = create('Previous supervisor');
		const next = create('Next supervisor');
		const child = workspaces.agents.start(previous, { worktree: 'own', prompt: 'Help' }).id;
		store.append({
			type: 'workspace.moved',
			stream: `workspace:${child}`,
			data: { id: child, before: null, parentId: next }
		});
		expect(workspaces.get(child).parentId).toBe(next);
		expect(() => workspaces.agents.send(previous, child, 'Still mine?')).toThrow();
		workspaces.agents.send(next, child, 'Yours now');
	});

	it('purges the old item streams of a deleted workspace', () => {
		const { store, workspaces, create } = setup();
		const id = create('Done soon');
		const todo = 'a-detail';
		store.append({
			type: 'item.created',
			stream: `item:${todo}`,
			data: { id: todo, parentId: id, before: null, text: 'A detail' }
		});
		workspaces.record(id, { kind: 'turn.completed' });
		workspaces.archive(id);
		workspaces.purge([id]);
		expect(store.readStream(`item:${todo}`)).toEqual([]);
		expect(() => workspaces.get(id)).toThrow();
	});
});

describe('delegation', () => {
	it('archives the whole subtree, in every repository', () => {
		const { workspaces, repos, create } = setup();
		const lead = create('Lead');
		const { agents } = workspaces;
		const path = mkdtempSync(join(tmpdir(), 'geordi-repo-'));
		execFileSync('git', ['init', '-q', path]);
		const elsewhere = repos.register(path);
		const away = agents.start(lead, {
			worktree: 'own',
			prompt: 'Over there',
			repository: elsewhere.id
		}).id;
		expect(workspaces.descendants(lead)).toContain(away);
	});
});

describe('archiving', () => {
	it('takes a workspace out of the lists and keeps its conversation', () => {
		const { store, repos, workspaces, repo, create, dispatch } = setup();
		const id = create('One');
		expect(() => workspaces.archive(id)).toThrow(); // the agent is working

		workspaces.record(id, { kind: 'text', text: 'Done.' });
		workspaces.record(id, { kind: 'turn.completed' });
		workspaces.archive(id);
		workspaces.archive(id);

		expect(workspaces.list(repo.id)).toEqual([]);
		expect(workspaces.all()).toEqual([]);
		expect(workspaces.get(id)).toMatchObject({
			archivedAt: expect.any(String),
			transcript: [{ kind: 'user' }, { kind: 'text', text: 'Done.' }, { kind: 'turn' }]
		});
		expect(() => workspaces.send(id, 'More')).toThrow();
		expect(createWorkspaces(store, repos, dispatch).get(id).archivedAt).not.toBeNull();
	});

	it('puts a merged pull request away from Work, once, and remembers it', () => {
		const { store, repos, workspaces, createTeam, dispatch } = setup();
		const [root, peer] = createTeam();
		expect(() => workspaces.archiveWork(peer, '7')).toThrow();
		workspaces.archiveWork(root, '7');
		workspaces.archiveWork(root, '7');
		workspaces.archiveWork(root, '7', 'other');
		expect(store.readType('workspace.workArchived')).toHaveLength(2);

		const chat = createWorkspaces(store, repos, dispatch).teamChat(root)!;
		expect(chat.archivedPulls).toEqual(['7', 'other#7']);
		const pull = (number: string, state: 'open' | 'merged' | 'closed') => ({
			number,
			state,
			title: number
		});
		const standing = (id: string) =>
			id === root
				? ({
						changes: null,
						upstream: { pull: pull('8', 'open'), others: [pull('7', 'merged')] }
					} as unknown as Standing)
				: null;
		const work = teamWork(chat, standing);
		expect(work.pulls.map((p) => [p.number, !!p.archived])).toEqual([
			['8', false],
			['7', true]
		]);
		expect(groupWork(work).entries.map((entry) => entry.key)).toEqual(['#8']);
		// A closed pull request can be put away too. Reopened, it is back.
		const given = (state: 'open' | 'closed') =>
			teamWork(chat, () => ({ changes: null, upstream: { pull: pull('7', state) } }) as never)
				.pulls[0].archived;
		expect(given('closed')).toBe(true);
		expect(given('open')).toBeUndefined();
	});

	it('gives a held workspace nothing to do, and starts no agent in its worktree, until released', () => {
		const { workspaces, create } = setup();
		const id = create('Lead');
		workspaces.record(id, { kind: 'turn.completed' });
		const release = workspaces.hold([id], 'being archived');
		expect(() => workspaces.send(id, 'More')).toThrow(refusal(/being archived/));
		expect(() => workspaces.steer(id, 'More')).toThrow(refusal(/being archived/));
		expect(() => workspaces.join(id)).toThrow(refusal(/being archived/));
		expect(() => workspaces.hold([id], 'moving to a new branch')).toThrow();
		release();
		expect(workspaces.summary(workspaces.join(id)).worktreeId).toBe(id);
	});

	it('replays the archived notes with the conversation and purges both together', () => {
		const { store, repos, workspaces, create, dispatch } = setup();
		const id = create('Review');
		workspaces.record(id, { kind: 'turn.completed' });
		workspaces.saveScratchpad(id, '# Review notes');
		workspaces.archive(id);
		const replay = createWorkspaces(store, repos, dispatch);
		expect(replay.archivedScratchpad(id)).toBe('# Review notes');
		replay.purge([id]);
		expect(store.readStream(`workspace:${id}`)).toEqual([]);
	});

	it('continues the saved session and replays each restored transcript exactly once', () => {
		const { store, repos, workspaces, create, dispatch, sent } = setup();
		const id = create('First');
		workspaces.record(id, { kind: 'resume', id: 'saved-session' });
		workspaces.record(id, { kind: 'turn.completed' });
		for (const message of ['Second', 'Third']) {
			const history = workspaces.get(id).transcript;
			workspaces.archive(id);
			expect(workspaces.archived().map((entry) => entry.id)).toEqual([id]);
			workspaces.restore(id);
			workspaces.restore(id);
			expect(workspaces.archived()).toEqual([]);
			expect(workspaces.get(id).transcript).toEqual(history);
			workspaces.send(id, message);
			expect(sent.at(-1)).toMatchObject({ resumeId: 'saved-session' });
			workspaces.record(id, { kind: 'turn.completed' });
		}
		const replay = createWorkspaces(store, repos, dispatch);
		expect(replay.get(id)).toEqual(workspaces.get(id));
		expect(
			replay
				.get(id)
				.transcript.filter((item) => item.kind === 'user')
				.map((item) => item.text)
		).toEqual(['First', 'Second', 'Third']);
	});

	it("adds an agent to a workspace at a person's word: in its worktree, and going when it goes", () => {
		const { workspaces, create, sent } = setup();
		const lead = create('Lead');
		workspaces.record(lead, { kind: 'worktree', path: '/wt', branch: 'geordi/lead' });
		const before = sent.length;
		const second = workspaces.join(lead, { agent: 'codex' });

		expect(workspaces.summary(second)).toMatchObject({
			agent: 'codex',
			worktreeId: lead,
			parentId: null,
			status: 'idle',
			worktree: { path: '/wt', branch: 'geordi/lead' }
		});
		// it waits to be told what to do
		expect(sent).toHaveLength(before);
		// told what to do from the start, it sets off
		const third = workspaces.join(lead, { prompt: 'Review this' });
		expect(workspaces.summary(third)).toMatchObject({ status: 'running', worktreeId: lead });
		// one added to it in turn works in the same place
		expect(workspaces.summary(workspaces.join(second)).worktreeId).toBe(lead);
		expect(workspaces.descendants(lead)).toContain(second);
		expect(workspaces.descendants(second)).toEqual([]);
	});

	it('knows whether a worktree is still in use by another workspace', () => {
		const { workspaces, create } = setup();
		const lead = create('Lead');
		workspaces.record(lead, { kind: 'worktree', path: '/wt', branch: 'geordi/lead' });
		const child = workspaces.agents.start(lead, { worktree: 'shared', prompt: 'Review' }).id;
		const own = workspaces.agents.start(lead, { worktree: 'own', prompt: 'Build' }).id;

		expect(workspaces.worktreeInUse(lead)).toBe(true);
		expect(workspaces.worktreeInUse(child)).toBe(true);
		expect(workspaces.worktreeInUse(own)).toBe(false);

		workspaces.record(child, { kind: 'turn.completed' });
		workspaces.archive(child);
		expect(workspaces.worktreeInUse(lead)).toBe(false);
	});
});

describe('event logs from before a workspace had one conversation', () => {
	it('turns a session without a workspace into a workspace', () => {
		const { store, workspaces, repo, sent } = setup();
		store.append({
			type: 'session.created',
			stream: 'session:old',
			data: { id: 'old', repoId: repo.id, agent: 'claude', title: 'Legacy' }
		});
		store.append({
			type: 'session.output',
			stream: 'session:old',
			data: { id: 'old', event: { kind: 'text', text: 'Hello' } }
		});

		expect(workspaces.get('old')).toMatchObject({
			repoId: repo.id,
			title: 'Legacy',
			agent: 'claude',
			worktreeId: 'old',
			transcript: [{ kind: 'text', text: 'Hello' }]
		});
		// the worktree keeps its name: it was derived from the session ID
		workspaces.send('old', 'Continue');
		expect(sent[0]).toMatchObject({ workspaceId: 'old', worktreeId: 'old' });
	});

	it('leaves out skill instructions that were once recorded as the agent talking', () => {
		const { store, workspaces, create } = setup();
		const id = create('Review it');
		const text = (text: string) =>
			store.append({
				type: 'workspace.output',
				stream: `workspace:${id}`,
				data: { id, event: { kind: 'text', text } }
			});
		text('Base directory for this skill: /wt/.claude/skills/review\n\n# Review\n\nLots of text');
		text('Reviewing now.');

		expect(workspaces.get(id).transcript.map((item) => 'text' in item && item.text)).toEqual([
			'Review it',
			'Reviewing now.'
		]);
	});

	it('makes the first session of a workspace its conversation, and further ones workspaces sharing its worktree', () => {
		const { store, repos, workspaces, repo, dispatch } = setup();
		// a workspace as it used to be recorded: created without an agent, then its sessions
		store.append({
			type: 'workspace.created',
			stream: 'workspace:w',
			data: { id: 'w', repoId: repo.id, title: 'Build it' } as never
		});
		const session = (id: string, agent: 'claude' | 'codex', parentSessionId?: string) =>
			store.append({
				type: 'session.created',
				stream: `session:${id}`,
				data: { id, workspaceId: 'w', agent, title: `Session ${id}`, parentSessionId }
			});
		const output = (id: string, event: Parameters<typeof workspaces.record>[1]) =>
			store.append({ type: 'session.output', stream: `session:${id}`, data: { id, event } });

		session('s1', 'claude');
		store.append({ type: 'session.message', stream: 'session:s1', data: { id: 's1', text: 'Go' } });
		output('s1', { kind: 'worktree', path: '/wt', branch: 'geordi/w' });
		session('s2', 'codex', 's1');
		output('s2', { kind: 'text', text: 'Reviewed.' });

		const check = (all: typeof workspaces) => {
			expect(all.get('w')).toMatchObject({
				title: 'Build it',
				agent: 'claude',
				status: 'running',
				worktreeId: 'w',
				transcript: [{ kind: 'user', text: 'Go' }]
			});
			expect(all.get('s2')).toMatchObject({
				title: 'Session s2',
				agent: 'codex',
				parentId: 'w',
				worktreeId: 'w',
				worktree: { path: '/wt', branch: 'geordi/w' },
				transcript: [{ kind: 'text', text: 'Reviewed.' }]
			});
			expect(all.list(repo.id)).toHaveLength(2);
		};
		check(workspaces);
		// and it survives a replay
		check(createWorkspaces(store, repos, dispatch));
		const restored = createWorkspaces(store, repos, dispatch);
		restored.record('w', { kind: 'text', text: 'Modern reply' });
		restored.record('w', { kind: 'turn.completed' });
		const before = restored.get('w').transcript;
		restored.archive('w');
		restored.archive('s2');
		const restart = createWorkspaces(store, repos, dispatch);
		const read = vi.spyOn(store, 'readStream');
		restart.summary('w');
		restart.reconcile(['w']);
		expect(read).not.toHaveBeenCalled();
		expect(restart.get('w').transcript).toEqual(before);
		expect(read.mock.calls.map(([stream]) => stream)).toEqual(['workspace:w', 'session:s1']);
		expect(restart.agents.workspace('s2').transcript).toEqual([
			{ kind: 'text', text: 'Reviewed.', at: expect.any(String) }
		]);
	});

	it("leaves out a repository's Home workspace and the agents in its checkout, but keeps what it started elsewhere", () => {
		const { store, workspaces, repo } = setup();
		const created = (id: string, data: Record<string, unknown>) =>
			store.append({
				type: 'workspace.created',
				stream: `workspace:${id}`,
				data: { id, repoId: repo.id, agent: 'claude', title: id, ...data } as never
			});
		created('home', { home: true });
		store.append({
			type: 'workspace.message',
			stream: 'workspace:home',
			data: { id: 'home', text: 'Hi' }
		});
		store.append({
			type: 'workspace.cleared',
			stream: 'workspace:home',
			data: { id: 'home' }
		} as never);
		created('aide', { parentId: 'home', worktreeId: 'home' });
		created('task', { parentId: 'home' });

		expect(workspaces.list(repo.id).map((workspace) => workspace.id)).toEqual(['task']);
		expect(workspaces.get('task').parentId).toBeNull();
	});

	it('leaves out projects (FDR-012, withdrawn) and the agents in their folders, but keeps what they started in a repository', () => {
		const { store, workspaces, repo } = setup();
		const created = (id: string, data: Record<string, unknown>) =>
			store.append({
				type: 'workspace.created',
				stream: `workspace:${id}`,
				data: { id, agent: 'claude', title: id, ...data } as never
			});
		created('project', {});
		created('archived', {});
		store.append({
			type: 'workspace.archived',
			stream: 'workspace:archived',
			data: { id: 'archived' }
		});
		created('aide', { parentId: 'project', worktreeId: 'project' });
		created('task', { repoId: repo.id, parentId: 'project' });
		created('moved', { repoId: repo.id });
		store.append({
			type: 'workspace.moved',
			stream: 'workspace:moved',
			data: { id: 'moved', before: null, parentId: 'project' }
		});

		for (const id of ['project', 'archived', 'aide']) expect(() => workspaces.get(id)).toThrow();
		expect(workspaces.archived()).toEqual([]);
		expect(
			workspaces
				.list(repo.id)
				.map((workspace) => workspace.id)
				.sort()
		).toEqual(['moved', 'task']);
		expect(workspaces.get('task').parentId).toBeNull();
		expect(workspaces.get('moved').parentId).toBeNull();
	});
});

describe('agents starting agents', () => {
	const worktree = { kind: 'worktree', path: '/wt', branch: 'geordi/parent' } as const;

	function lead(options?: Parameters<typeof setup>[0]) {
		const context = setup(options);
		const id = context.create('Lead');
		context.workspaces.record(id, worktree);
		return { ...context, lead: id, agents: context.workspaces.agents };
	}

	it('returns a child request to its waiting parent and delivers the answer in the same turn', async () => {
		const { agents, workspaces, lead: parent, sent, create } = lead();
		const child = agents.start(parent, { worktree: 'own', prompt: 'Test' });
		const other = create('Peer');
		const questions = [
			{
				question: 'Which database?',
				options: [{ label: 'SQLite (Recommended)' }, { label: 'Memory' }],
				multiSelect: false
			}
		];
		const request = { kind: 'question' as const, id: 'choice', questions };
		const waiting = agents.wait(parent, child.id, 30000);
		workspaces.record(child.id, { ...request, questions });
		expect(await waiting).toMatchObject({
			status: 'running',
			parentQuestions: [{ id: 'choice', questions }]
		});
		expect(workspaces.get(parent).queue).toEqual([]);
		expect(workspaces.get(child.id).asking).toBe(false);
		expect(() => agents.answerQuestion(other, child.id, 'choice', ['No'])).toThrow();
		expect(() => agents.forwardQuestion(other, child.id, 'choice')).toThrow();
		expect(() => agents.answerQuestion(parent, child.id, 'choice', [])).toThrow();
		agents.answerQuestion(parent, child.id, 'choice', ['SQLite']);
		agents.answerQuestion(parent, child.id, 'choice', ['SQLite']);
		expect(sent.filter((m) => m.type === 'agent.answer')).toEqual([
			{
				type: 'agent.answer',
				workspaceId: child.id,
				questionId: 'choice',
				answers: ['SQLite (Recommended)']
			}
		]);
		expect(() => agents.forwardQuestion(parent, child.id, 'choice')).toThrow();
		workspaces.steer(child.id, 'A task from the person');
		agents.send(parent, child.id, 'Any news?');
		workspaces.record(child.id, { ...request, id: 'personal', questions });
		expect(workspaces.get(child.id).asking).toBe(true);
		expect(() => agents.answerQuestion(parent, child.id, 'personal', ['No'])).toThrow();
	});

	it('tells an idle parent what its child asks', () => {
		const { agents, workspaces, lead: parent } = lead();
		const child = agents.start(parent, { worktree: 'own', prompt: 'Test' });
		workspaces.record(parent, { kind: 'turn.completed' });
		workspaces.record(child.id, {
			kind: 'question',
			id: 'choice',
			questions: [
				{
					question: 'Which database?',
					options: [{ label: 'SQLite', description: 'small' }, { label: 'Postgres' }],
					multiSelect: false
				}
			]
		});
		const notice = workspaces.get(parent).transcript.findLast((item) => item.kind === 'user');
		expect(notice).toMatchObject({ kind: 'user', from: child.id });
		expect(notice?.kind === 'user' && notice.text).toBe(
			`Your agent “Test” (${child.id}) needs your decision on request choice. Answer with answer_question, or pass it to the person with forward_question.\n\n1. Which database?\n   - SQLite: small\n   - Postgres`
		);
	});

	it('forwards the original forms independently and replays their routes after a restart', async () => {
		const database = join(mkdtempSync(join(tmpdir(), 'geordi-child-questions-')), 'events.db');
		const { agents, workspaces, lead: parent, sent } = lead({ database });
		const children = ['Tests', 'Fixtures'].map(
			(prompt) => agents.start(parent, { prompt, worktree: 'own' }).id
		);
		const questions = [{ question: 'Use the small sample?', options: [], multiSelect: false }];
		for (const id of children) {
			workspaces.record(id, { kind: 'question', id: 'q', questions });
			expect(await agents.wait(parent, id, 30000)).toHaveProperty('parentQuestions');
			agents.forwardQuestion(parent, id, 'q');
			agents.forwardQuestion(parent, id, 'q');
		}
		workspaces.record(parent, { kind: 'turn.completed' });
		expect(workspaces.get(parent).queue).toEqual([]);
		expect(
			workspaces
				.get(parent)
				.transcript.some(
					(item) => item.kind === 'user' && item.text.includes(questions[0].question)
				)
		).toBe(false);
		const store = new EventStore<GeordiEvent>(database);
		const replay = createWorkspaces(
			store,
			createRepos(store),
			(message) => (sent.push(message), true)
		);
		expect(
			replay
				.forwardedQuestions(parent)
				.map((q) => q.workspaceId)
				.sort()
		).toEqual([...children].sort());
		replay.answer(children[0], 'q', ['Yes']);
		expect(sent.at(-1)).toEqual({
			type: 'agent.answer',
			workspaceId: children[0],
			questionId: 'q',
			answers: ['Yes']
		});
		expect(replay.forwardedQuestions(parent)).toHaveLength(1);
		replay.record(children[1], { kind: 'question.closed', id: 'q' });
		expect(replay.forwardedQuestions(parent)).toEqual([]);
	});

	it('alerts the parent waiting on another child without changing which agent it reports', async () => {
		const { agents, workspaces, lead: parent } = lead();
		const first = agents.start(parent, { worktree: 'own', prompt: 'First' }).id;
		const second = agents.start(parent, { worktree: 'own', prompt: 'Second' }).id;
		const waited = agents.wait(parent, first, 30000);
		workspaces.record(second, {
			kind: 'question',
			id: 'q',
			questions: [{ question: 'Continue?', options: [], multiSelect: false }]
		});
		expect(await waited).toMatchObject({ id: first, childrenAsking: [second] });
		expect(await agents.wait(parent, first, 30000)).toMatchObject({
			id: first,
			childrenAsking: [second]
		});
		expect(workspaces.get(parent).queue).toEqual([]);
	});

	it('wakes an idle parent once, with the request', () => {
		const { agents, workspaces, lead: parent, sent } = lead();
		const child = agents.start(parent, { worktree: 'own', prompt: 'Test' });
		workspaces.record(parent, { kind: 'turn.completed' });
		const count = sent.length;
		const request = {
			kind: 'question' as const,
			id: 'q',
			questions: [{ question: 'Which database?', options: [], multiSelect: false }]
		};
		workspaces.record(child.id, request);
		workspaces.record(child.id, request);
		expect(sent.slice(count)).toMatchObject([{ type: 'agent.message', workspaceId: parent }]);
		expect(JSON.stringify(sent.slice(count))).toContain('Which database?');
		workspaces.record(parent, { kind: 'turn.completed' });
		expect(sent).toHaveLength(count + 1);
	});
	it('identifies an agent by its token, while it is at work only', () => {
		const { workspaces, agents, sent, lead: caller } = lead();
		const first = tokenOf(sent[0]);

		expect(agents.authenticate(first)).toBe(caller);
		expect(agents.authenticate('made-up')).toBeNull();
		expect(agents.authenticate(`${caller}.forged`)).toBeNull();
		workspaces.record(caller, { kind: 'turn.completed' });
		expect(agents.authenticate(first)).toBeNull();

		// its CLI runs across turns, and keeps the token it was started with
		workspaces.send(caller, 'More');
		expect(tokenOf(sent.at(-1))).toBe(first);
		expect(agents.authenticate(first)).toBe(caller);
	});

	it('keeps tokens valid across a restart, given the same secret', () => {
		const { store, repos, repo, dispatch, sent } = setup();
		const options = { secret: 'the-secret' };
		const before = createWorkspaces(store, repos, dispatch, options);
		const caller = before.create({ repoId: repo.id, agent: 'claude', prompt: 'Lead' });

		const restarted = createWorkspaces(store, repos, dispatch, options);
		expect(restarted.agents.authenticate(tokenOf(sent.at(-1)))).toBe(caller);
		const stranger = createWorkspaces(store, repos, dispatch, { secret: 'another' });
		expect(stranger.agents.authenticate(tokenOf(sent.at(-1)))).toBeNull();
	});

	it('starts a child that works in its own worktree, branched from where it is told', () => {
		const { workspaces, agents, sent, repo, lead: caller } = lead();
		const child = agents.start(caller, {
			worktree: 'own',
			base: 'geordi/parent',
			agent: 'codex',
			prompt: 'Build it'
		});

		expect(child).toMatchObject({ parentId: caller, agent: 'codex', sharesWorktree: false });
		expect(workspaces.get(child.id)).toMatchObject({
			repoId: repo.id,
			parentId: caller,
			worktreeId: child.id,
			base: 'geordi/parent',
			worktree: null
		});
		expect(sent.at(-1)).toMatchObject({
			type: 'agent.message',
			workspaceId: child.id,
			worktreeId: child.id,
			base: 'geordi/parent'
		});
	});

	it('starts a child that works in the parent’s worktree', () => {
		const { workspaces, agents, sent, lead: caller } = lead();
		const child = agents.start(caller, { worktree: 'shared', prompt: 'Review this' });

		expect(child).toMatchObject({
			parentId: caller,
			agent: 'claude',
			sharesWorktree: true,
			branch: 'geordi/parent'
		});
		// a workspace of its own, with its own conversation, in the same directory
		expect(workspaces.get(child.id)).toMatchObject({
			worktreeId: caller,
			worktree: { path: '/wt', branch: 'geordi/parent' },
			transcript: [{ kind: 'user', text: 'Review this' }]
		});
		expect(sent.at(-1)).toMatchObject({ workspaceId: child.id, worktreeId: caller });
		expect(sent.at(-1)).not.toHaveProperty('base');
		expect(workspaces.ref(child.id)).toEqual(workspaces.ref(caller));
	});

	it('reports the last thing a child said in its latest turn', async () => {
		const { workspaces, agents, lead: caller } = lead();
		const { id } = agents.start(caller, { worktree: 'shared', prompt: 'Go' });
		workspaces.record(id, { kind: 'text', text: 'Looking.' });

		const waiting = agents.wait(id, id, 5000);
		workspaces.record(id, { kind: 'text', text: 'Done.' });
		workspaces.record(id, { kind: 'turn.completed' });
		expect(await waiting).toMatchObject({
			status: 'idle',
			reply: 'Done.',
			error: null
		});

		agents.send(caller, id, 'More');
		workspaces.record(id, { kind: 'turn.failed', error: 'boom' });
		expect(agents.get(caller, id)).toMatchObject({ reply: '', error: 'boom' });
		agents.send(caller, id, 'Finish');
		const final = agents.wait(id, id, 5000);
		workspaces.record(id, { kind: 'text', text: 'Archived reply' });
		workspaces.record(id, { kind: 'turn.completed' });
		workspaces.archive(id); // the waiting report resumes after eviction
		expect(await final).toMatchObject({ reply: 'Archived reply', error: null });
	});

	it('gives up waiting after the timeout', async () => {
		const { agents, lead: caller } = lead();
		const { id } = agents.start(caller, { worktree: 'shared', prompt: 'Go' });
		expect(await agents.wait(id, id, 10)).toMatchObject({ status: 'running' });
	});

	it('only lets an agent control the agents it started', () => {
		const { agents, create, lead: caller } = lead();
		const stranger = create('Unrelated');
		const child = agents.start(caller, { worktree: 'shared', prompt: 'Go' }).id;
		const grandchild = agents.start(child, { worktree: 'shared', prompt: 'Deeper' }).id;

		expect(agents.list(caller).map((agent) => agent.id)).toEqual([child, grandchild]);
		expect(() => agents.get(caller, stranger)).toThrow();
		expect(() => agents.stop(child, caller)).toThrow();
		expect(() => agents.get(grandchild, child)).toThrow();
	});

	it('limits nesting depth and concurrent children', () => {
		const { agents, lead: caller } = lead();
		const shared = (prompt: string) => ({ worktree: 'shared', prompt }) as const;

		// defaults: 3 deep
		const one = agents.start(caller, shared('1')).id;
		const two = agents.start(one, shared('2')).id;
		const three = agents.start(two, shared('3')).id;
		expect(() => agents.start(three, shared('4'))).toThrow(refusal(/nested/));

		const limited = lead();
		const strict = createWorkspaces(limited.store, limited.repos, limited.dispatch, {
			limits: { depth: 1, children: 2 }
		});
		const first = strict.agents.start(limited.lead, shared('a'));
		strict.agents.start(limited.lead, shared('b'));
		const start = () => strict.agents.start(limited.lead, shared('c'));
		expect(start).toThrow(refusal(/2 agents are already running/));

		// a finished agent frees a slot, and waking it up again takes one
		strict.record(first.id, { kind: 'turn.completed' });
		const third = start();
		expect(() => strict.agents.send(limited.lead, first.id, 'Again')).toThrow(
			refusal(/already running/)
		);
		strict.record(third.id, { kind: 'turn.completed' });
		strict.agents.send(limited.lead, first.id, 'Again');
		expect(() => strict.agents.start(first.id, shared('d'))).toThrow(refusal(/nested/));
	});
});

describe('repos', () => {
	it('registers a repository once and rejects non-repositories', () => {
		const { repos, repo } = setup();
		expect(repos.register(repo.path)).toEqual(repo);
		expect(repos.list()).toHaveLength(1);
		expect(() => repos.register(tmpdir())).toThrow();
	});
});

describe('agents talking to the agents they started', () => {
	function family(agent: Agent = 'claude') {
		const { workspaces, create, sent, store, repos, dispatch } = setup();
		const lead = create('Lead', agent);
		workspaces.record(lead, { kind: 'worktree', path: '/wt', branch: 'geordi/lead' });
		const child = workspaces.agents.start(lead, { worktree: 'own', prompt: 'Build' }).id;
		const said = () =>
			workspaces
				.get(child)
				.transcript.flatMap((item) => (item.kind === 'user' ? [[item.text, item.from]] : []));
		return { workspaces, lead, child, said, sent, store, repos, dispatch };
	}

	it('has a message to a working agent wait for its turn to end, and marks whose it is', () => {
		const { workspaces, lead, child, said } = family();
		workspaces.agents.send(lead, child, 'Also update the docs', false);
		expect(workspaces.get(child)).toMatchObject({
			status: 'running',
			queue: ['Also update the docs']
		});

		workspaces.record(child, { kind: 'turn.completed' });
		expect(workspaces.get(child)).toMatchObject({ status: 'running', queue: [] });
		// what its parent said is the parent's; a person's words are nobody's in particular
		expect(said()).toEqual([
			['Build', lead],
			['Also update the docs', lead]
		]);
		workspaces.record(child, { kind: 'turn.completed' });
		workspaces.send(child, 'Thanks');
		expect(said().at(-1)).toEqual(['Thanks', undefined]);
	});

	it('tells a parent when its agent ends a turn, with what it said', async () => {
		const { workspaces, sent, lead, child } = family();
		const parentSaid = () =>
			workspaces
				.get(lead)
				.transcript.flatMap((item) => (item.kind === 'user' ? [[item.text, item.from]] : []));

		// a parent at work hears it during its current turn
		workspaces.record(child, { kind: 'text', text: 'Built it.' });
		workspaces.agents.send(lead, child, 'Any news?');
		workspaces.record(child, { kind: 'turn.completed' });
		const notice = `Your agent “Build” (${child}) finished its turn.\n\nBuilt it.`;
		expect(workspaces.get(lead).queue).toEqual([]);
		expect(workspaces.get(lead).status).toBe('running');
		expect(parentSaid().at(-1)).toEqual([notice, child]);

		// an idle parent is woken by a failure too
		readsAll(workspaces, sent, lead);
		workspaces.record(lead, { kind: 'turn.completed' });
		workspaces.agents.send(lead, child, 'Again');
		workspaces.record(child, { kind: 'turn.failed', error: 'boom' });
		expect(parentSaid().at(-1)).toEqual([`Your agent “Build” (${child}) stopped: boom`, child]);

		// a parent waiting for it hears it from the wait alone
		readsAll(workspaces, sent, lead);
		workspaces.record(lead, { kind: 'turn.completed' });
		workspaces.agents.send(lead, child, 'Once more');
		const waited = workspaces.agents.wait(lead, child, 5000);
		workspaces.record(child, { kind: 'turn.completed' });
		expect(await waited).toMatchObject({ status: 'idle' });
		expect(workspaces.get(lead)).toMatchObject({ status: 'idle', queue: [] });

		// what a person talks over with it is theirs
		const before = parentSaid().length;
		workspaces.send(child, 'Rename that');
		workspaces.record(child, { kind: 'turn.completed' });
		expect(workspaces.get(lead).status).toBe('idle');

		// news goes up a chain: a turn begun by its own agent's report is reported on
		workspaces.agents.send(lead, child, 'Delegate');
		workspaces.record(child, { kind: 'worktree', path: '/wt/child', branch: 'geordi/child' });
		const grandchild = workspaces.agents.start(child, { worktree: 'shared', prompt: 'Part' }).id;
		workspaces.record(child, { kind: 'turn.completed' });
		workspaces.record(lead, { kind: 'turn.completed' });
		workspaces.record(grandchild, { kind: 'turn.completed' });
		expect(workspaces.get(child).status).toBe('running');
		workspaces.record(child, { kind: 'text', text: 'All parts done.' });
		workspaces.record(child, { kind: 'turn.completed' });
		expect(
			parentSaid()
				.slice(before)
				.map(([, from]) => from)
		).toEqual([child, child]);
		expect(parentSaid().at(-1)?.[0]).toMatch(/All parts done\.$/);

		// a long answer keeps its conclusion, not its start
		workspaces.record(lead, { kind: 'turn.completed' });
		workspaces.agents.send(lead, child, 'Write it up');
		workspaces.record(child, { kind: 'text', text: 'Looking into it.' });
		workspaces.record(child, { kind: 'text', text: `${'x'.repeat(11000)} In short: yes.` });
		workspaces.record(child, { kind: 'turn.completed' });
		const long = parentSaid().at(-1)?.[0] ?? '';
		expect(long).toMatch(/begins earlier; see read_workspace/);
		expect(long).toMatch(/In short: yes\.$/);
		expect(long).not.toMatch(/Looking into it/);
	});

	it.each([false, true])(
		'reports the delegated turn before a personal follow-up (wait=%s)',
		async (wait) => {
			const { workspaces, lead, child } = family();
			const result = wait && workspaces.agents.wait(lead, child, 5000);
			workspaces.send(child, 'My follow-up');
			workspaces.record(child, { kind: 'text', text: 'Build result' });
			workspaces.record(child, { kind: 'turn.completed' });
			expect(workspaces.get(child).status).toBe('running');
			workspaces.record(child, { kind: 'text', text: 'Personal reply' });
			workspaces.record(child, { kind: 'turn.completed' });
			if (result) expect(await result).toMatchObject({ status: 'idle', reply: 'Build result' });
			const notices = workspaces
				.get(lead)
				.transcript.flatMap((item) =>
					item.kind === 'user' && item.from === child ? [item.text] : []
				);
			expect(workspaces.get(lead).queue).toEqual([]);
			expect(notices).toEqual(
				wait ? [] : [`Your agent “Build” (${child}) finished its turn.\n\nBuild result`]
			);
		}
	);

	it.each([false, true])(
		'resumes a completed turn after archive failure (parent waiting=%s)',
		async (waiting) => {
			const { workspaces, lead, child, said } = family();
			const result = waiting && workspaces.agents.wait(lead, child, 5000);
			workspaces.send(child, 'My follow-up');
			const release = workspaces.hold([lead, child], 'being removed', [lead, child]);
			workspaces.record(child, { kind: 'text', text: 'Build result' });
			workspaces.record(child, { kind: 'turn.completed' });
			expect(workspaces.get(child).queue).toEqual(['My follow-up']);
			const notices = () =>
				workspaces
					.get(lead)
					.transcript.flatMap((item) =>
						item.kind === 'user' && item.from === child ? [item.text] : []
					);
			expect(notices()).toEqual([]);
			release();
			if (result) expect(await result).toMatchObject({ reply: 'Build result' });
			const retry = workspaces.hold([child], 'being removed', [child]);
			retry();
			expect(notices()).toEqual(
				waiting ? [] : [`Your agent “Build” (${child}) finished its turn.\n\nBuild result`]
			);
			expect(said()).toEqual([
				['Build', lead],
				['My follow-up', undefined]
			]);
		}
	);

	it('tells a working agent at once what a message that interrupts says', () => {
		const { workspaces, lead, child, said, sent } = family();
		workspaces.agents.send(lead, child, 'Stop: wrong directory');
		expect(sent.at(-1)).toMatchObject({
			type: 'agent.message',
			workspaceId: child,
			prompt: 'Stop: wrong directory'
		});
		expect(workspaces.get(child)).toMatchObject({ status: 'running', lastTurn: null });
		expect(said().at(-1)).toEqual(['Stop: wrong directory', lead]);
	});

	it('queues a child report for a busy OpenCode parent across a forge restart', () => {
		const { workspaces, lead, child, store, repos, dispatch } = family('opencode');
		workspaces.record(child, { kind: 'turn.failed', error: 'Build failed' });
		const replay = createWorkspaces(store, repos, dispatch);
		expect(replay.get(lead).queue).toEqual([`Your agent “Build” (${child}) stopped: Build failed`]);
		replay.record(lead, { kind: 'turn.completed' });
		expect(replay.get(lead).transcript.at(-1)).toMatchObject({
			from: child,
			text: expect.stringContaining('Build failed')
		});
		expect(replay.get(lead).queue).toEqual([]);
	});

	it('keeps a personal exchange private when a child receives steering', () => {
		const { workspaces, lead, child } = family();
		workspaces.steer(child, 'Review my private changes');
		workspaces.agents.send(lead, child, 'Any news?');
		workspaces.record(child, { kind: 'text', text: 'Personal reply' });
		workspaces.record(child, { kind: 'turn.completed' });
		expect(workspaces.get(lead).transcript.at(-1)).toMatchObject({ text: 'Lead' });
		expect(workspaces.get(lead).queue).toEqual([]);
	});

	it('remembers a turn that failed until the agent is told something again', () => {
		const { workspaces, lead, child } = family();
		workspaces.record(child, { kind: 'turn.failed', error: 'boom' });
		expect(workspaces.summary(child).lastTurn).toBe('failed');
		workspaces.agents.send(lead, child, 'Again');
		expect(workspaces.summary(child).lastTurn).toBeNull();
		// stopped on purpose is not failed
		workspaces.stop(child);
		workspaces.record(child, { kind: 'turn.failed', error: 'Stopped' });
		expect(workspaces.summary(child).lastTurn).toBe('stopped');
	});
});

describe('a turn that was cut off from outside', () => {
	const interruption = {
		kind: 'turn.failed',
		error: 'Claude stopped unexpectedly',
		detail: 'Ended by SIGTERM',
		interrupted: true
	} as const;
	const prompts = (sent: ForgeMessage[]) =>
		sent.flatMap((message) => (message.type === 'agent.message' ? [message.prompt] : []));
	const resume = (domain: ReturnType<typeof createWorkspaces>, id: string) =>
		domain.send(id, RESUME.prompt, null, [], RESUME.id);
	const again = (...told: string[]) =>
		[
			RESUME.prompt,
			'You have done nothing yet about what you were told last. It is your current request:',
			...told
		].join('\n\n');

	/** An agent with a session, in the middle of a command. */
	function atWork() {
		const all = setup();
		const id = all.create('Build');
		acknowledgePrompt(all.workspaces, all.sent.at(-1));
		all.workspaces.record(id, { kind: 'resume', id: 'cli-1' });
		all.workspaces.record(id, { kind: 'tool', id: 't', name: 'Bash', input: 'sleep 60' });
		return { ...all, id };
	}

	it('stays stopped, whatever restarts, until it is resumed in the same session', () => {
		const { workspaces, store, repos, dispatch, sent, id } = atWork();
		workspaces.record(id, interruption, 'g/1');
		workspaces.record(id, interruption, 'g/1'); // reported again after a lost receipt
		const restarted = createWorkspaces(store, repos, dispatch);
		restarted.reconcile([]);
		for (const current of [workspaces, restarted]) {
			expect(current.get(id)).toMatchObject({
				status: 'idle',
				lastTurn: 'failed',
				interrupted: true
			});
			const { transcript } = current.get(id);
			expect(transcript.map((item) => item.kind)).toEqual(['user', 'tool', 'error', 'turn']);
			expect(transcript[2]).toMatchObject({ interrupted: true, detail: 'Ended by SIGTERM' });
		}
		expect(prompts(sent)).toEqual(['Build']);
		resume(restarted, id);
		expect(prompts(sent)).toEqual(['Build', RESUME.prompt]);
		expect(sent.at(-1)).toMatchObject({ resumeId: 'cli-1' });
		expect(restarted.summary(id)).not.toHaveProperty('interrupted');
	});

	it.each(['Stopped', 'Usage limit'])('is not what ended with “%s”', (error) => {
		const { workspaces, id } = atWork();
		workspaces.record(id, { kind: 'turn.failed', error });
		expect(workspaces.summary(id)).not.toHaveProperty('interrupted');
	});

	it('is resumed before the messages that wait for its end', () => {
		const { workspaces, sent, id } = atWork();
		workspaces.send(id, 'And then this');
		workspaces.record(id, interruption);
		resume(workspaces, id);
		acknowledgePrompt(workspaces, sent.at(-1));
		workspaces.record(id, { kind: 'turn.completed' });
		expect(prompts(sent)).toEqual(['Build', RESUME.prompt, 'And then this']);
	});

	it.each([
		['without a session', false],
		['with a session', true]
	])('repeats what the agent did nothing about yet, with its images, %s', (_, hasSession) => {
		const { workspaces, store, repos, repo, sent } = setup();
		const imageStore = createImages(store);
		const first = imageStore.add(Buffer.from('GIF89a first'));
		const second = imageStore.add(Buffer.from('GIF89a second'));
		const id = workspaces.create({
			repoId: repo.id,
			agent: 'claude',
			prompt: 'Look',
			images: [first]
		});
		acknowledgePrompt(workspaces, sent.at(-1));
		if (hasSession) workspaces.record(id, { kind: 'resume', id: 'session' });
		workspaces.steer(id, 'And here', null, [second]);
		workspaces.record(id, interruption);
		// no daemon takes the message at first
		resume(
			createWorkspaces(store, repos, () => false),
			id
		);
		const restarted = createWorkspaces(store, repos, (message) => (sent.push(message), true));
		restarted.reconcile([]);
		const expected = {
			prompt: again('Look', 'And here'),
			images: [imageStore.get(first), imageStore.get(second)]
		};
		expect(sent.at(-1)).toMatchObject(expected);
		// and so it does when that is cut off, too
		acknowledgePrompt(restarted, sent.at(-1));
		restarted.record(id, interruption);
		resume(restarted, id);
		expect(sent.at(-1)).toMatchObject(expected);
		// once it did something, they are in its session
		acknowledgePrompt(restarted, sent.at(-1));
		restarted.record(id, { kind: 'resume', id: 'session' });
		restarted.record(id, { kind: 'text', text: 'I see' });
		restarted.record(id, interruption);
		resume(restarted, id);
		expect(prompts(sent).at(-1)).toBe(RESUME.prompt);
		expect(sent.at(-1)).not.toHaveProperty('images');
	});

	it('gives an agent without a session the conversation before that', () => {
		const { workspaces, create, sent } = setup();
		const id = create('Build');
		acknowledgePrompt(workspaces, sent.at(-1));
		workspaces.record(id, { kind: 'text', text: 'Built it' });
		workspaces.record(id, { kind: 'turn.completed' });
		workspaces.send(id, 'Test it');
		acknowledgePrompt(workspaces, sent.at(-1));
		workspaces.record(id, interruption);
		resume(workspaces, id);
		const [before, request] = prompts(sent).at(-1)!.split('Current request:\n\n');
		expect(before).toContain('Built it');
		expect(before).not.toContain('Test it');
		expect(request).toBe(again('Test it'));
	});

	it.each(['Stopped', 'Usage limit'])(
		'repeats nothing from an earlier turn that ended with “%s”',
		(error) => {
			const { workspaces, sent, id } = atWork();
			workspaces.steer(id, 'Not this');
			acknowledgePrompt(workspaces, sent.at(-1));
			workspaces.record(id, { kind: 'turn.failed', error });
			workspaces.send(id, 'Something else');
			acknowledgePrompt(workspaces, sent.at(-1));
			workspaces.record(id, interruption);
			resume(workspaces, id);
			expect(prompts(sent).at(-1)).toBe(again('Something else'));
		}
	);

	it('keeps old failures as they were, in words without the name of a wrapper', () => {
		const { store, repos, dispatch, id } = atWork();
		store.append({
			type: 'workspace.output',
			stream: `workspace:${id}`,
			data: { id, event: { kind: 'turn.failed', error: 'claude-agent-acp exited with code 1: Oh' } }
		});
		const updated = createWorkspaces(store, repos, dispatch);
		expect(updated.get(id)).toMatchObject({
			lastTurn: 'failed',
			failure: 'Claude stopped unexpectedly'
		});
		expect(updated.summary(id)).not.toHaveProperty('interrupted');
		expect(updated.get(id).transcript.at(-2)).toMatchObject({ detail: 'Exit code 1\nOh' });
	});

	it('says when a Codex turn failed for want of a hardware key, until the next turn', () => {
		const { store, repos, dispatch, workspaces, create } = setup();
		const error =
			'You’re approved for Daybreak Blue, but this response cannot be shown as this session was not authenticated with one of your authorized hardware keys. Please re-authenticate with your hardware key and try your request again.';
		const id = create('Go', 'codex');
		workspaces.record(id, { kind: 'resume', id: 'thread' });
		workspaces.record(id, { kind: 'turn.failed', error });
		// one recorded before Geordi knew of this counts too
		const replayed = createWorkspaces(store, repos, dispatch);
		expect(replayed.summary(id)).toMatchObject({
			resumeId: 'thread',
			needsCodexLogin: { at: expect.stringMatching(/^\d{4}-/), hardwareKey: true }
		});
		replayed.send(id, 'Carry on');
		expect(replayed.summary(id)).not.toHaveProperty('needsCodexLogin');
		replayed.record(id, { kind: 'turn.failed', error: 'Usage limit reached' });
		expect(replayed.summary(id)).not.toHaveProperty('needsCodexLogin');

		const other = replayed.create({
			repoId: replayed.summary(id).repoId,
			agent: 'claude',
			prompt: 'Go'
		});
		replayed.record(other, { kind: 'turn.failed', error });
		expect(replayed.summary(other)).not.toHaveProperty('needsCodexLogin');
	});

	describe('for want of a Codex login', () => {
		const signedOut = { kind: 'turn.failed', error: 'Authentication required' } as const;
		const retry = (domain: ReturnType<typeof createWorkspaces>, id: string) =>
			domain.send(id, RETRY.prompt, null, [], RETRY.id);
		const retried = (told: string) => again(told).replace(RESUME.prompt, RETRY.prompt);

		it('is told its request again, however often it is retried before signing in', () => {
			const { workspaces, store, repos, repo, sent } = setup();
			const imageStore = createImages(store);
			const picture = imageStore.add(Buffer.from('GIF89a picture'));
			const id = workspaces.create({
				repoId: repo.id,
				agent: 'codex',
				prompt: 'Build',
				images: [picture]
			});
			// the host took the message, but Codex had no login to open a session with
			acknowledgePrompt(workspaces, sent.at(-1));
			workspaces.record(id, signedOut);
			const restarted = createWorkspaces(store, repos, (message) => (sent.push(message), true));
			expect(restarted.summary(id).needsCodexLogin).toMatchObject({ hardwareKey: false });
			for (let i = 0; i < 3; i++) {
				retry(restarted, id);
				expect(sent.at(-1)).toMatchObject({
					prompt: retried('Build'),
					images: [imageStore.get(picture)],
					resumeId: null
				});
				acknowledgePrompt(restarted, sent.at(-1));
				restarted.record(id, signedOut);
			}
		});

		it('is told again what a saved session never opened for, but not what it began', () => {
			const { workspaces, create, sent } = setup();
			const id = create('Build', 'codex');
			acknowledgePrompt(workspaces, sent.at(-1));
			workspaces.record(id, { kind: 'resume', id: 'thread' });
			workspaces.record(id, { kind: 'turn.completed' });
			workspaces.send(id, 'Test it');
			acknowledgePrompt(workspaces, sent.at(-1));
			workspaces.record(id, signedOut);
			retry(workspaces, id);
			expect(sent.at(-1)).toMatchObject({ resumeId: 'thread', prompt: retried('Test it') });
			acknowledgePrompt(workspaces, sent.at(-1));
			workspaces.record(id, { kind: 'tool', id: 't', name: 'Bash', input: 'pnpm test' });
			workspaces.record(id, signedOut);
			// and so for a login lost again before it did anything more
			for (let i = 0; i < 2; i++) {
				retry(workspaces, id);
				expect(sent.at(-1)).toMatchObject({ resumeId: 'thread', prompt: RETRY.prompt });
				acknowledgePrompt(workspaces, sent.at(-1));
				workspaces.record(id, signedOut);
			}
		});

		it('hears what it missed with another message too, until it has a session', () => {
			const { workspaces, create, sent } = setup();
			const id = create('Build', 'codex');
			acknowledgePrompt(workspaces, sent.at(-1));
			workspaces.record(id, signedOut);
			workspaces.send(id, 'Go on');
			expect(prompts(sent).at(-1)).toMatch(/Build[^]*Current request:\n\nGo on$/);
			acknowledgePrompt(workspaces, sent.at(-1));
			workspaces.record(id, { kind: 'resume', id: 'thread' });
			workspaces.record(id, { kind: 'turn.completed' });
			workspaces.send(id, 'And test it');
			expect(prompts(sent).at(-1)).toBe('And test it');
		});

		it('repeats nothing after another failure', () => {
			const { workspaces, create, sent } = setup();
			const id = create('Build', 'codex');
			acknowledgePrompt(workspaces, sent.at(-1));
			workspaces.record(id, { kind: 'turn.failed', error: 'Usage limit reached' });
			retry(workspaces, id);
			expect(prompts(sent).at(-1)).toBe(RETRY.prompt);
		});
	});

	it('does not wake the agent that started it, which hears of the end once it was resumed', () => {
		const { workspaces, create, sent } = setup();
		const lead = create('Lead');
		workspaces.record(lead, { kind: 'turn.completed' });
		const child = workspaces.agents.start(lead, { worktree: 'own', prompt: 'Build' }).id;
		acknowledgePrompt(workspaces, sent.at(-1));
		const heard = () =>
			workspaces.get(lead).transcript.filter((item) => item.kind === 'user' && item.from);
		workspaces.record(child, interruption);
		workspaces.reconcile([]);
		expect(heard()).toEqual([]);
		expect(workspaces.summary(lead).status).toBe('idle');
		resume(workspaces, child);
		workspaces.record(child, { kind: 'text', text: 'Built it.' });
		workspaces.record(child, { kind: 'turn.completed' });
		expect(heard()).toMatchObject([{ text: expect.stringContaining('finished its turn') }]);
	});
});

describe('a teammate that fails', () => {
	const failure = { kind: 'turn.failed', error: 'Usage limit reached', detail: 'Log' } as const;
	function team() {
		const all = setup();
		const [lead, dev, other] = all.createTeam('Plan', ['Ada', 'Linus', 'Grace']);
		all.workspaces.record(lead, { kind: 'turn.completed' });
		const heard = (domain = all.workspaces) =>
			domain
				.get(lead)
				.transcript.flatMap((item) => (item.kind === 'user' && item.from ? [item] : []));
		return { ...all, lead, dev, other, heard };
	}

	it('has its lead told once, with who it is and why, also after a restart', () => {
		const { workspaces, store, repos, dispatch, lead, dev, heard } = team();
		workspaces.agents.postMessage(lead, 'Build', [dev]);
		workspaces.record(dev, failure, 'g/1');
		workspaces.record(dev, failure, 'g/1');
		const restarted = createWorkspaces(store, repos, dispatch);
		restarted.reconcile([lead]);
		for (const current of [workspaces, restarted]) {
			expect(heard(current)).toHaveLength(1);
			expect(heard(current)[0]).toMatchObject({ from: dev });
			const { text } = heard(current)[0];
			expect(text).toContain(`Your agent “Linus” (${dev}) stopped: Usage limit reached`);
			expect(text).toContain(`team member ${dev}, in worktree ${lead}`);
			expect(text).not.toContain('Log');
			// a notice, not a post or handoff of the teammate's
			const chat = current.teamChat(lead)!;
			expect(chat.handoffs ?? []).toEqual([]);
			expect(chat.members.find((m) => m.id === dev)).toMatchObject({
				failure: 'Usage limit reached'
			});
		}
	});

	it('does not wake its lead as Geordi opens, which hears of it after its next turn', () => {
		const { workspaces, store, repos, dispatch, lead, dev, heard } = team();
		workspaces.agents.postMessage(lead, 'Build', [dev]);
		// the forge stopped right after recording it
		store.append({
			type: 'workspace.output',
			stream: `workspace:${dev}`,
			data: { id: dev, event: failure, toParent: true }
		});
		const restarted = createWorkspaces(store, repos, dispatch);
		restarted.reconcile([]);
		expect(heard(restarted)).toEqual([]);
		restarted.postToTeam(lead, 'How is it going?', []);
		restarted.record(lead, { kind: 'turn.completed' });
		expect(heard(restarted)).toHaveLength(1);
	});

	it('is not reported from before leads were told', () => {
		const { workspaces, store, repos, dispatch, lead, dev, heard } = team();
		workspaces.agents.postMessage(lead, 'Build', [dev]);
		store.append({
			type: 'workspace.output',
			stream: `workspace:${dev}`,
			data: { id: dev, event: failure }
		});
		const updated = createWorkspaces(store, repos, dispatch);
		updated.reconcile([]);
		expect(heard(updated)).toEqual([]);
	});

	it('is reported whichever teammate gave it the work, but not a talk with the person', () => {
		const { workspaces, dev, other, heard } = team();
		workspaces.agents.postMessage(other, 'Review', [dev]);
		workspaces.record(dev, failure);
		expect(heard()).toHaveLength(1);
		workspaces.steer(dev, 'Just between us');
		workspaces.record(dev, failure);
		expect(heard()).toHaveLength(1);
	});

	it('is not reported to the lead about its own session in another worktree', () => {
		const { workspaces, lead, dev, heard } = team();
		const checkout = workspaces.agents.postMessage(lead, 'Build', [dev], {
			worktree: 'own'
		}).worktreeId!;
		workspaces.agents.postMessage(dev, 'Look here', [lead], { worktree: checkout });
		const second = workspaces
			.all()
			.find((w) => w.worktreeId === checkout && w.team?.memberId === lead)!;
		workspaces.record(second.id, failure);
		expect(heard()).toEqual([]);
	});

	it('is not reported when it was stopped, completed or interrupted, but when it fails once resumed', () => {
		const { workspaces, lead, dev, sent, heard } = team();
		const work = () => {
			workspaces.agents.postMessage(lead, 'Build', [dev]);
			acknowledgePrompt(workspaces, sent.at(-1));
		};
		work();
		workspaces.record(dev, { kind: 'turn.failed', error: 'Stopped' });
		work();
		workspaces.record(dev, { kind: 'turn.completed' });
		work();
		workspaces.record(dev, { ...failure, interrupted: true });
		expect(heard()).toEqual([]);
		const thread = workspaces.teamChat(lead)!.threads?.findLast((t) => t.session === dev);
		expect(thread?.outcome).toBe('interrupted');
		workspaces.reconcile([]);
		workspaces.postToTeam(lead, 'How is it going?', []);
		workspaces.record(lead, { kind: 'turn.completed' });
		expect(heard()).toEqual([]);
		workspaces.postToTeam(lead, RESUME.prompt, [dev], { action: RESUME.id });
		workspaces.record(dev, failure);
		expect(heard()).toHaveLength(1);
	});

	it('does not wake a lead that failed too, which hears of it once it works again', () => {
		const { workspaces, lead, dev, other, sent, heard } = team();
		workspaces.agents.postMessage(lead, 'Build', [dev, other]);
		workspaces.postToTeam(lead, 'And you?', []);
		workspaces.record(lead, failure);
		const before = sent.length;
		workspaces.record(dev, failure);
		workspaces.record(other, failure);
		expect(sent).toHaveLength(before);
		expect(heard()).toEqual([]);
		workspaces.postToTeam(lead, 'Try again', []);
		workspaces.steer(other, 'You too');
		workspaces.record(lead, { kind: 'turn.completed' });
		expect(heard().map((item) => item.from)).toEqual([dev]); // the other is at work again
	});

	it.each(['Usage limit reached', 'Stopped'])(
		'waits for a lead that failed to complete a turn, whatever reconnects, when its retry ends with “%s”',
		(error) => {
			const { workspaces, store, repos, dispatch, lead, dev, heard } = team();
			workspaces.agents.postMessage(lead, 'Build', [dev]);
			workspaces.postToTeam(lead, 'And you?', []);
			workspaces.record(lead, failure);
			workspaces.record(dev, failure);
			workspaces.postToTeam(lead, 'Try again', []);
			workspaces.reconcile([lead]);
			expect(heard()).toEqual([]);
			workspaces.record(lead, { kind: 'turn.failed', error });
			workspaces.reconcile([]);
			expect(heard()).toEqual([]);
			const restarted = createWorkspaces(store, repos, dispatch);
			restarted.reconcile([]);
			restarted.postToTeam(lead, 'And again', []);
			restarted.reconcile([lead]);
			expect(heard(restarted)).toEqual([]);
			restarted.record(lead, { kind: 'turn.completed' });
			expect(heard(restarted).map((item) => item.from)).toEqual([dev]);
		}
	);

	it('waits for a lead whose retry is under way when the teammate fails', () => {
		const { workspaces, lead, dev, heard } = team();
		workspaces.agents.postMessage(lead, 'Build', [dev]);
		workspaces.postToTeam(lead, 'And you?', []);
		workspaces.record(lead, failure);
		workspaces.postToTeam(lead, 'Try again', []);
		workspaces.record(dev, failure);
		expect(heard()).toEqual([]);
		workspaces.record(lead, { kind: 'turn.completed' });
		expect(heard()).toHaveLength(1);
	});

	it('is not reported to a lead that is archived, and waits for one that is held', () => {
		const { workspaces, lead, dev, heard } = team();
		workspaces.agents.postMessage(lead, 'Build', [dev]);
		const release = workspaces.hold([lead], 'moving to a new branch');
		workspaces.record(dev, failure);
		expect(heard()).toEqual([]);
		release();
		expect(heard()).toHaveLength(1);
		workspaces.agents.postMessage(lead, 'Again', [dev]);
		workspaces.record(lead, { kind: 'turn.completed' });
		workspaces.archive(lead);
		workspaces.record(dev, failure);
		expect(workspaces.summary(lead)).toMatchObject({ status: 'idle', queue: [] });
	});
});

describe('messages with images', () => {
	const png = Buffer.from(
		'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=',
		'base64'
	);
	it('validates attachments before publishing and replays team messages with their comparison', () => {
		const { store, repos, workspaces: w, createTeam, sent, dispatch } = setup();
		const [root, peer] = createTeam();
		const reference = {
			worktree: root,
			branch: 'feat/room',
			scope: 'unpushed' as const,
			path: 'rooms.ts'
		};
		expect(() => w.postToTeam(root, 'Missing', [peer], { images: ['unknown'] })).toThrow();
		expect(() =>
			w.postToTeam(root, 'Wrong team', [peer], { reference: { ...reference, worktree: 'other' } })
		).toThrow();
		expect(w.teamChat(root)?.posts).toEqual([]);
		const images = createImages(store);
		const id = images.add(png);
		w.postToTeam(root, '', [peer], { images: [id], reference });
		expect(sent.at(-1)).toMatchObject({ workspaceId: peer, images: [images.get(id)] });
		expect(createWorkspaces(store, repos, dispatch).teamChat(root)?.posts).toMatchObject([
			{ mentions: [peer], images: [id], reference }
		]);
	});
	it('starts an image-only workspace, and keeps queued and steering pictures across a forge restart', () => {
		const { store, repos, workspaces, repo, sent, dispatch } = setup();
		const imageStore = createImages(store);
		const first = imageStore.add(png);
		const second = imageStore.add(png);
		const id = workspaces.create({ repoId: repo.id, agent: 'claude', prompt: '', images: [first] });
		expect(sent.at(-1)).toMatchObject({
			type: 'agent.message',
			prompt: '',
			images: [imageStore.get(first)]
		});
		workspaces.send(id, '', null, [second]);
		workspaces.steer(id, 'Look here', null, [first, second]);
		expect(sent.at(-1)).toMatchObject({
			prompt: 'Look here',
			images: [imageStore.get(first), imageStore.get(second)]
		});
		const restarted = createWorkspaces(store, repos, dispatch);
		expect(restarted.get(id).attachments).toEqual({ queue: [[second]] });
		readsAll(restarted, sent, id);
		restarted.record(id, { kind: 'turn.completed' });
		expect(sent.at(-1)).toMatchObject({ prompt: '', images: [imageStore.get(second)] });
		expect(restarted.get(id)).toMatchObject({
			queue: [],
			attachments: { queue: [] },
			transcript: [
				{ kind: 'user', images: [first] },
				{ kind: 'user', images: [first, second] },
				{ kind: 'turn' },
				{ kind: 'user', images: [second] }
			]
		});
	});

	it('keeps identical image-only queued messages distinct when taking one back', () => {
		const { store, workspaces, create } = setup();
		const imageStore = createImages(store);
		const first = imageStore.add(png);
		const second = imageStore.add(png);
		const id = create('Go');
		workspaces.send(id, '', null, [first]);
		workspaces.send(id, '', null, [second]);
		workspaces.dequeue(id, 0, '', null, [first]);
		workspaces.dequeue(id, 0, '', null, [first]); // stale browser snapshot
		expect(workspaces.get(id).attachments.queue).toEqual([[second]]);
	});

	it('isolates missing attachments during reconnect and keeps a live turn working', () => {
		const { store, repos, workspaces, create, sent, dispatch } = setup();
		const absent = create('');
		const working = create('Already working');
		acknowledgePrompt(workspaces, sent.at(-1));
		for (const id of [absent, working])
			store.append({
				type: 'workspace.message',
				stream: `workspace:${id}`,
				data: { id, text: 'Look', images: ['missing'], deliveryId: 'missing-picture' }
			});
		const healthy = create('Run');
		const resumed = createWorkspaces(store, repos, dispatch);
		resumed.reconcile([working]);
		expect(resumed.get(absent).lastTurn).toBe('failed');
		expect(resumed.get(working).status).toBe('running');
		expect(resumed.get(working).transcript.at(-1)).toMatchObject({ kind: 'error' });
		expect(sent.at(-1)).toMatchObject({ workspaceId: healthy, prompt: 'Run' });
		expect(
			createWorkspaces(store, repos, dispatch).summary(working).pendingDelivery
		).toBeUndefined();
	});

	it('validates image references before recording a message or workspace', () => {
		const { store, workspaces, repo, create } = setup();
		const id = create('Go');
		const count = store.readAll().length;
		expect(() => workspaces.send(id, '', null, ['missing'])).toThrow();
		expect(() => workspaces.steer(id, '', null, ['missing'])).toThrow();
		expect(() =>
			workspaces.create({ repoId: repo.id, agent: 'codex', prompt: '', images: ['missing'] })
		).toThrow();
		expect(store.readAll()).toHaveLength(count);
	});
});

describe('purging archived workspaces', () => {
	const png = Buffer.from(
		'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=',
		'base64'
	);
	const worktree = { kind: 'worktree', path: '/wt', branch: 'geordi/lead' } as const;
	const done = (workspaces: ReturnType<typeof createWorkspaces>, ...ids: string[]) =>
		// until all are idle: a parent is woken by what its agents report
		{
			while (ids.some((id) => workspaces.get(id).status === 'running'))
				ids.forEach((id) => workspaces.record(id, { kind: 'turn.completed' }));
		};

	it('deletes a workspace with the agents it started and those alongside, and nothing else', () => {
		const { store, repos, workspaces, create, dispatch } = setup();
		const lead = create('Lead');
		workspaces.record(lead, worktree);
		const child = workspaces.agents.start(lead, { worktree: 'own', prompt: 'Help' }).id;
		const aide = workspaces.join(lead);
		const other = create('Other');
		done(workspaces, lead, child, other);
		for (const id of [lead, child, aide]) workspaces.archive(id);

		const { purged, freed } = workspaces.purge([lead]);
		expect(purged).toBe(3);
		expect(freed).toBeGreaterThanOrEqual(0);
		for (const id of [lead, child, aide]) expect(() => workspaces.get(id)).toThrow();
		expect(workspaces.archived()).toEqual([]);
		expect(store.readAll().filter((event) => event.stream === `workspace:${lead}`)).toEqual([]);

		const replay = createWorkspaces(store, repos, dispatch);
		expect(() => replay.get(lead)).toThrow();
		expect(replay.get(other)).toEqual(workspaces.get(other));
	});

	it('refuses while one of them is not archived, and deletes nothing', () => {
		const { store, workspaces, create } = setup();
		const lead = create('Lead');
		workspaces.record(lead, worktree);
		workspaces.agents.start(lead, { worktree: 'own', prompt: 'Help' });
		done(workspaces, lead);
		workspaces.archive(lead);
		const before = store.readAll().length;
		expect(() => workspaces.purge([lead])).toThrow(refusal(/“Help” is not archived/));
		expect(store.readAll()).toHaveLength(before);
		const release = workspaces.hold([lead], 'being restored');
		expect(() => workspaces.purge([lead])).toThrow();
		release();
	});

	it('keeps what a purged agent said elsewhere as its own, and where a worktree is', () => {
		const { store, repos, workspaces, create, dispatch } = setup();
		const owner = create('Owner');
		const helper = workspaces.agents.start(owner, { worktree: 'own', prompt: 'Help' }).id;
		done(workspaces, owner, helper);
		workspaces.agents.send(helper, owner, 'Change of plan');
		// an agent alongside said where the owner's worktree is
		const aide = workspaces.join(owner);
		workspaces.record(aide, { kind: 'worktree', path: '/owner', branch: 'geordi/owner' });
		done(workspaces, helper, owner);
		workspaces.archive(helper);
		workspaces.archive(aide);

		workspaces.purge([helper]);
		workspaces.purge([aide]);
		const kept = workspaces.get(owner);
		expect(
			kept.transcript.find((item) => item.kind === 'user' && item.text === 'Change of plan')
		).toMatchObject({ from: helper });
		expect(kept.worktree).toEqual({ path: '/owner', branch: 'geordi/owner' });
		expect(createWorkspaces(store, repos, dispatch).get(owner)).toEqual(kept);
	});

	it('keeps queued child messages identifiable after purge and replay', async () => {
		const { store, repos, dispatch, create, workspaces } = setup();
		const parent = create('Parent');
		const { id } = workspaces.agents.start(parent, {
			worktree: 'own',
			prompt: 'Review',
			model: 'sonnet',
			effort: 'high'
		});
		workspaces.configure(id, { model: 'opus', effort: 'low' });
		workspaces.agents.send(id, parent, 'One more finding', false);
		const waiting = workspaces.agents.wait(parent, id, 5000);
		done(workspaces, id);
		workspaces.archive(id);
		workspaces.purge([id]);
		const restarted = createWorkspaces(store, repos, dispatch);
		const replay = restarted.get(parent);
		const details = { agent: 'claude', model: 'sonnet', effort: 'high' };
		expect(replay.sentBy.details).toEqual([details]);
		expect(replay.queue).toEqual(['One more finding']);
		expect(replay.childSenders).toEqual({ [id]: 'Review' });
		restarted.record(parent, { kind: 'turn.completed' });
		expect(restarted.get(parent).transcript.at(-1)).toMatchObject({
			text: 'One more finding',
			senderDetails: details
		});
		await waiting;
	});

	it('keeps a team post’s image until the chat itself is purged', () => {
		const { store, repos, createTeam, workspaces, dispatch } = setup();
		const [root, peer] = createTeam();
		const images = createImages(store);
		const image = images.add(png);
		workspaces.postToTeam(root, 'Review this', [peer], { images: [image] });
		done(workspaces, peer);
		workspaces.archive(peer);
		workspaces.purge([peer]);
		expect(images.get(image).data).toBe(png.toString('base64'));

		const replay = createWorkspaces(store, repos, dispatch);
		expect(replay.teamChat(root)?.posts[0].images).toEqual([image]);
		replay.archive(root);
		replay.purge([root]);
		expect(() => images.get(image)).toThrow(refusal(/Image not found/));
	});

	it('deletes the images sent to it, and keeps the bytes another image has too', () => {
		const { store, workspaces, repo } = setup();
		const images = createImages(store);
		const gone = images.add(png);
		const kept = images.add(png);
		const purged = workspaces.create({
			repoId: repo.id,
			agent: 'claude',
			prompt: 'A',
			images: [gone]
		});
		workspaces.create({ repoId: repo.id, agent: 'claude', prompt: 'B', images: [kept] });
		done(workspaces, purged);
		workspaces.archive(purged);
		workspaces.purge([purged]);
		expect(() => images.get(gone)).toThrow();
		expect(images.get(kept).data).toBe(png.toString('base64'));
	});

	it('purges queued and withdrawn attachments after restart, preserving other workspaces’ images', () => {
		const { store, workspaces, create, repos, dispatch } = setup();
		const images = createImages(store);
		const withdrawn = images.add(png);
		const queued = images.add(png);
		const shared = images.add(png);
		const kept = create('Keep');
		workspaces.send(kept, 'Still queued', null, [shared]);
		const id = create('Work');
		workspaces.send(id, 'Withdraw', null, [withdrawn]);
		workspaces.dequeue(id, 0, 'Withdraw');
		workspaces.send(id, 'Next', null, [queued, shared]);
		workspaces.record(id, { kind: 'turn.failed', error: 'Stopped' });
		workspaces.archive(id);
		createWorkspaces(store, repos, dispatch).purge([id]);
		expect(() => images.get(queued)).toThrow();
		expect(() => images.get(withdrawn)).toThrow();
		expect(images.get(shared).data).toBe(png.toString('base64'));
	});

	it('keeps the files of the images it deletes with the copy of the log it leaves', () => {
		const database = join(mkdtempSync(join(tmpdir(), 'geordi-purge-')), 'events.db');
		const { store, workspaces, repo } = setup({ database });
		const images = createImages(store);
		const image = images.add(png);
		const id = workspaces.create({
			repoId: repo.id,
			agent: 'claude',
			prompt: 'A',
			images: [image]
		});
		done(workspaces, id);
		workspaces.archive(id);
		const [blob] = store
			.readStream(`image:${image}`)
			.flatMap((event) =>
				event.type === 'image.added' && 'blob' in event.data ? [event.data.blob] : []
			);
		workspaces.purge([id]);
		const [copy] = readdirSync(store.purgeCopies!);
		expect(existsSync(join(store.purgeCopies!, copy, 'events.db'))).toBe(true);
		expect(existsSync(join(store.purgeCopies!, copy, 'blobs', blob))).toBe(true);
		expect(existsSync(join(store.path, '..', 'blobs', blob))).toBe(false);
		store.close();
	});

	it('can be undone by hand, as FDR-014 says, from the copy of the last purge', () => {
		const directory = mkdtempSync(join(tmpdir(), 'geordi-purge-'));
		const { store, workspaces, repos, repo, dispatch } = setup({
			database: join(directory, 'events.db')
		});
		const image = createImages(store).add(png);
		const id = workspaces.create({
			repoId: repo.id,
			agent: 'claude',
			prompt: 'A',
			images: [image]
		});
		done(workspaces, id);
		workspaces.archive(id);
		const before = workspaces.get(id);
		workspaces.purge([id]);
		// work done after the deletion, still in the write-ahead log when Geordi stops
		const picture = createImages(store).add(png);
		const later = workspaces.create({
			repoId: repo.id,
			agent: 'claude',
			prompt: 'Later',
			images: [picture]
		});
		void repos;

		// the data as a crash leaves it, write-ahead log and all
		const data = mkdtempSync(join(tmpdir(), 'geordi-undo-'));
		cpSync(directory, data, { recursive: true });
		store.close();
		expect(existsSync(join(data, 'events.db-wal'))).toBe(true);

		// 2. set the current data aside; 3. move the copy in; 4. move the images back
		const aside = mkdtempSync(join(tmpdir(), 'geordi-aside-'));
		for (const file of ['events.db', 'events.db-wal', 'events.db-shm'])
			if (existsSync(join(data, file))) renameSync(join(data, file), join(aside, file));
		cpSync(join(data, 'blobs'), join(aside, 'blobs'), { recursive: true });
		// what else may be there: a deletion that never went through, and a folder of someone's own
		mkdirSync(join(data, 'purge-copies', 'pending-2999-01-01T00-00-00.000Z-0123abcd'));
		mkdirSync(join(data, 'purge-copies', 'saved'));
		// 3. the newest folder named by a time alone
		const copy = join(
			data,
			'purge-copies',
			readdirSync(join(data, 'purge-copies'))
				.filter((folder) => /^\d{4}-\d{2}-\d{2}T[\d.-]+Z-[0-9a-f]{8}$/.test(folder))
				.sort()
				.at(-1)!
		);
		renameSync(join(copy, 'events.db'), join(data, 'events.db'));
		for (const blob of readdirSync(join(copy, 'blobs')))
			renameSync(join(copy, 'blobs', blob), join(data, 'blobs', blob));

		const restored = new EventStore<GeordiEvent>(join(data, 'events.db'));
		const back = createWorkspaces(restored, createRepos(restored), dispatch);
		expect(back.get(id)).toEqual(before);
		expect(createImages(restored).get(image).data).toBe(png.toString('base64'));
		// what happened since is not in it, as the warning says, but in what was set aside
		expect(() => back.get(later)).toThrow();
		expect(statSync(join(data, 'events.db')).mode & 0o777).toBe(0o600);
		restored.close();
		const kept = new EventStore<GeordiEvent>(join(aside, 'events.db'));
		expect(createWorkspaces(kept, createRepos(kept), dispatch).get(later).title).toBe('Later');
		expect(createImages(kept).get(picture).data).toBe(png.toString('base64'));
		kept.close();
	});
});

it('keeps pills on queued and delivered messages across replay and delivers plain text', () => {
	const { workspaces, repo, sent, store, repos, dispatch } = setup();
	const prompt = 'Use /review';
	const pills = [{ kind: 'skill' as const, from: 4, to: 11 }];
	const id = workspaces.create({ repoId: repo.id, agent: 'claude', prompt, pills });
	acknowledgePrompt(workspaces, sent.at(-1));
	workspaces.record(id, { kind: 'turn.started' });
	workspaces.send(id, 'Earlier');
	workspaces.send(id, prompt, null, [], undefined, pills);
	expect(workspaces.get(id).queuedPills).toEqual([[], pills]);
	workspaces.dequeue(id, 0, 'Earlier');
	workspaces.record(id, { kind: 'turn.completed' });
	expect(sent.at(-1)).toMatchObject({ type: 'agent.message', prompt });
	expect(sent.at(-1)).not.toHaveProperty('pills');
	const replay = createWorkspaces(store, repos, dispatch).get(id);
	expect(replay.transcript.filter((item) => item.kind === 'user')).toMatchObject([
		{ text: prompt, pills },
		{ text: prompt, pills }
	]);
	expect(replay.queue).toEqual([]);
});

describe('team chat', () => {
	function lastDelivery(sent: ForgeMessage[]) {
		const last = sent.at(-1);
		if (last?.type !== 'agent.message' || !last.deliveryId) throw new Error('Missing delivery');
		return { ...last, deliveryId: last.deliveryId };
	}

	it('shows the lead’s closing answer once to the person and keeps the thread across a restart', () => {
		const { workspaces: w, createTeam, sent, store, repos, dispatch } = setup();
		const [lead, dev] = createTeam('Check invitations');
		w.record(lead, { kind: 'text', text: 'Reading the policy' });
		w.record(lead, { kind: 'tool', id: 'tool', name: 'Read', input: 'private input' });
		w.record(lead, { kind: 'tool.result', id: 'tool', output: 'private output', isError: false });
		w.record(lead, {
			kind: 'subagent',
			path: ['audit'],
			update: { kind: 'info', state: 'running' }
		});
		w.record(lead, { kind: 'subagent', path: ['audit'], update: { kind: 'info', state: 'done' } });
		const running = w.teamChat(lead)!;
		const [post] = running.posts;
		const input = store.readAll().find((e) => e.type === 'workspace.message')!.seq;
		expect(running.threads).toMatchObject([
			{ post: post.seq, input, session: lead, tools: 1, subagents: 1, updates: 1 }
		]);
		expect(JSON.stringify(running.threads)).not.toContain('private');
		const previous = sent.length;
		const restarted = createWorkspaces(store, repos, dispatch);
		restarted.record(lead, { kind: 'text', text: 'Only admins can invite people.' });
		restarted.record(lead, { kind: 'turn.completed' }, 'host/12');
		const replay = createWorkspaces(store, repos, dispatch);
		replay.record(lead, { kind: 'turn.completed' }, 'host/12');
		const chat = replay.teamChat(lead)!;
		expect(conversation(replay, lead)).toEqual([
			'Check invitations',
			'Reading the policy',
			'Only admins can invite people.'
		]);
		expect(chat.threads).toMatchObject([{ input, updates: 2, took: expect.any(Number) }]);
		expect(running.threads![0].took).toBeUndefined();
		expect(replay.agents.readChat(dev).messages).toEqual([post]);
		expect(sent).toHaveLength(previous);
	});

	it('shares a comparison base only within the selected checkout and records who changed it', () => {
		const { workspaces: w, createTeam, legacyMember, store, repos, dispatch } = setup();
		const [lead, dev] = createTeam();
		const other = legacyMember(lead, 'Reviewer');
		w.setBase(dev, 'release', dev);
		w.setBase(other, 'feature');
		for (const current of [w, createWorkspaces(store, repos, dispatch)]) {
			expect(current.get(lead).base).toBe('release');
			expect(current.get(dev).base).toBe('release');
			expect(current.get(other).base).toBe('feature');
			expect(current.get(lead).transcript.at(-1)).toMatchObject({
				kind: 'note',
				text: 'Linus changed the base branch to release'
			});
			expect(current.get(other).transcript.at(-1)).toMatchObject({
				kind: 'note',
				text: 'You changed the base branch to feature'
			});
		}
	});
	it('keeps queued lead replies retractable and publishes each once at delivery', () => {
		const { workspaces: w, createTeam, store, repos, dispatch } = setup();
		const [lead, dev] = createTeam('First');
		expect(() => w.postToTeam(lead, 'Wrong session', [dev], { queue: true })).toThrow();
		w.postToTeam(lead, 'Cancel', [], { queue: true });
		w.postToTeam(lead, 'Next', [], { queue: true });
		w.postToTeam(lead, 'Private', [lead], { queue: true });
		expect(w.get(lead).queue).toEqual(['Cancel', 'Next', 'Private']);
		w.dequeue(lead, 0, 'Cancel');
		const replay = createWorkspaces(store, repos, dispatch);
		expect(replay.agents.readChat(dev).messages.map((p) => p.text)).toEqual(['First']);
		replay.record(lead, { kind: 'turn.completed' });
		expect(replay.get(lead).queue).toEqual(['Private']);
		replay.record(lead, { kind: 'turn.completed' });
		for (const current of [replay, createWorkspaces(store, repos, dispatch)]) {
			expect(current.agents.readChat(dev).messages.map((p) => p.text)).toEqual(['First', 'Next']);
			expect(conversation(current, lead)).toEqual(['First', 'Next', 'Private']);
		}
	});

	it('shows all lead turns in order without publishing them or repeating team posts', () => {
		const { workspaces: w, createTeam, sent, store, repos, dispatch } = setup();
		const [lead, dev] = createTeam('First');
		w.agents.postMessage(lead, ' Posted answer ', []);
		w.agents.postMessage(lead, 'Another update', []);
		const finish = (text: string) => {
			readsAll(w, sent, lead);
			w.record(lead, { kind: 'text', text });
			w.record(lead, { kind: 'turn.completed' });
		};
		finish('Posted answer');
		w.postToTeam(lead, 'Second', []);
		w.agents.send(dev, lead, 'Internal report');
		finish('Updated after review');
		w.postToTeam(lead, 'Third', []);
		w.steer(lead, 'Private');
		finish('Private response');
		w.send(lead, 'Private work');
		w.postToTeam(lead, 'Interrupt', []);
		finish('Result of private work');
		w.postToTeam(lead, 'Fourth', []);
		w.record(lead, { kind: 'text', text: 'Progress' });
		w.record(lead, { kind: 'turn.failed', error: 'Failed' });
		w.record(lead, { kind: 'turn.started' });
		finish('Background result');
		w.record(lead, { kind: 'turn.started' });
		finish('Posted answer');
		for (const current of [w, createWorkspaces(store, repos, dispatch)]) {
			expect(conversation(current, lead)).toEqual([
				'First',
				'Another update',
				'Posted answer',
				'Second',
				'Internal report',
				'Updated after review',
				'Third',
				'Private',
				'Private response',
				'Private work',
				'Interrupt',
				'Result of private work',
				'Fourth',
				'Progress',
				'Background result',
				'Posted answer'
			]);
			expect(JSON.stringify(current.agents.readChat(dev))).not.toContain('Background result');
		}
		expect(w.teamChat(lead)!.threads?.at(-1)?.outcome).toBe('failed');
	});

	it('threads reports by delivery and session, even on parallel branches and direct handoffs', () => {
		const { workspaces: w, createTeam, store, repos, dispatch } = setup();
		const [lead, dev] = createTeam('Plan');
		w.agents.postMessage(lead, 'Build', [dev]);
		const other = w.agents.postMessage(lead, 'Build', [dev], { worktree: 'own' }).worktreeId!;
		w.record(other, { kind: 'tool', id: 'read', name: 'Read', input: '{}' });
		w.agents.postMessage(other, 'Second result', [lead]);
		w.agents.send(dev, lead, 'First result');
		w.record(dev, { kind: 'turn.completed' });
		w.record(other, { kind: 'turn.completed' });
		const chat = createWorkspaces(store, repos, dispatch).teamChat(lead)!;
		expect(chat.threads?.find((t) => t.session === dev)).toMatchObject({
			post: chat.posts[1].seq,
			replies: [chat.handoffs![0].seq],
			tools: 0
		});
		expect(chat.threads?.find((t) => t.session === other)).toMatchObject({
			post: chat.posts[2].seq,
			replies: [chat.posts[3].seq],
			tools: 1
		});
		expect(chat.threads?.at(-1)?.took).toEqual(expect.any(Number));
	});

	it('keeps the composer available when the lead finishes with only a closing answer', () => {
		const { workspaces: w, createTeam } = setup();
		const [lead] = createTeam('Plan');
		const { input } = w.teamChat(lead)!.threads![0];
		w.record(lead, { kind: 'text', text: 'Start with the model.' });
		w.record(lead, { kind: 'turn.completed' });
		w.replyInThread(lead, input, 'Which model?');
		expect(w.get(lead).transcript.at(-1)).toMatchObject({ kind: 'user', threadInput: input });
	});

	it('keeps follow-ups in the selected session and out of the team feed across replay', () => {
		const { workspaces: w, createTeam, sent, store, repos, dispatch } = setup();
		const [lead, dev] = createTeam('Plan');
		w.agents.postMessage(lead, 'Build on the shared branch', [dev]);
		const other = w.agents.postMessage(lead, 'Review permissions', [dev], {
			worktree: 'own'
		}).worktreeId!;
		w.record(other, { kind: 'tool', id: 'tool', name: 'Read', input: '{}' });
		w.record(other, { kind: 'turn.completed' });
		const chat = w.teamChat(lead)!;
		const { input } = chat.threads!.find((t) => t.session === other)!;
		expect(() => w.replyInThread(dev, input, 'Wrong branch')).toThrow();
		expect(() => w.replyInThread(other, input, '   ')).toThrow();
		w.steer(other, 'Separate private request');
		w.record(other, { kind: 'turn.completed' });
		w.replyInThread(other, input, 'Check invites too');
		const delivery = lastDelivery(sent);
		expect(delivery.workspaceId).toBe(other);
		expect(delivery.prompt).toContain('Review permissions');
		expect(delivery.prompt).toContain('Check invites too');
		expect(delivery.prompt).not.toContain('Separate private request');
		expect(w.teamChat(lead)!.threads!.find((t) => t.input === input)?.took).toBeUndefined();
		w.record(other, { kind: 'text', text: 'Invites are covered.' });
		w.record(other, { kind: 'turn.completed' });
		const replay = createWorkspaces(store, repos, dispatch);
		expect(replay.get(other).transcript).toContainEqual(
			expect.objectContaining({
				kind: 'user',
				text: 'Check invites too',
				threadInput: input
			})
		);
		const after = replay.teamChat(lead)!;
		expect(after.posts).toEqual(chat.posts);
		expect(after.threads?.filter((t) => t.input === input)).toMatchObject([
			{ session: other, tools: 1, followUps: 1, took: expect.any(Number) }
		]);
		expect(JSON.stringify(replay.agents.readChat(dev))).not.toContain('Check invites too');
	});

	it('keeps direct and queued replies in the lead conversation without publishing them', () => {
		const { workspaces: w, createTeam, sent, store, repos, dispatch } = setup();
		const [lead] = createTeam('Plan');
		const { input } = w.teamChat(lead)!.threads![0];
		w.replyInThread(lead, input, 'Please check first');
		w.record(lead, { kind: 'text', text: 'Checking privately.' });
		w.send(lead, 'Discard this');
		w.replyInThread(lead, input, 'And then test', { queue: true });
		w.dequeue(lead, 0, 'Discard this');
		const replay = createWorkspaces(store, repos, dispatch);
		expect(replay.get(lead).queuedTeam?.[0].threadInput).toBe(input);
		readsAll(replay, sent, lead);
		replay.record(lead, { kind: 'turn.completed' });
		expect(lastDelivery(sent).prompt).toContain('And then test');
		replay.record(lead, { kind: 'text', text: 'Tests passed.' });
		replay.record(lead, { kind: 'turn.completed' });
		const final = createWorkspaces(store, repos, dispatch);
		expect(
			final.get(lead).transcript.filter((t) => t.kind === 'user' && t.threadInput === input)
		).toHaveLength(2);
		expect(final.teamChat(lead)!.posts.map((p) => p.text)).toEqual(['Plan']);
		expect(conversation(final, lead)).toEqual([
			'Plan',
			'Please check first',
			'Checking privately.',
			'And then test',
			'Tests passed.'
		]);
		expect(final.teamChat(lead)!.threads).toMatchObject([{ input, followUps: 2 }]);
	});

	it('attaches a queued action to the right post only when it is delivered', () => {
		const { workspaces: w, createTeam, store, repos, dispatch } = setup();
		const [lead] = createTeam('Inspect the CI logs');
		w.postToTeam(lead, 'Skip', [], { action: 'fix-checks' });
		w.postToTeam(lead, 'Repair', [], { action: 'fix-checks' });
		w.dequeue(lead, 0, 'Skip');
		const replay = createWorkspaces(store, repos, dispatch);
		const before = replay.teamChat(lead)!;
		expect(before.threads).toMatchObject([{ post: before.posts[0].seq }]);
		replay.record(lead, { kind: 'turn.completed' });
		replay.record(lead, { kind: 'tool', id: 'logs', name: 'Read', input: '{}' });
		expect(replay.teamChat(lead)?.threads).toMatchObject([{ post: before.posts[2].seq, tools: 1 }]);
		replay.record(lead, { kind: 'text', text: 'Repaired' });
		replay.record(lead, { kind: 'turn.completed' });
		expect(conversation(replay, lead).at(-1)).toBe('Repaired');
	});

	it('replays earlier chats including turns with legacy visibility flags', () => {
		const { workspaces: w, createTeam, store, repos, dispatch } = setup();
		const [id] = createTeam('First');
		const stream = `workspace:${id}` as const;
		const [post] = store.append({
			type: 'workspace.posted',
			stream,
			data: { id, mentions: [], text: 'Status?' }
		});
		store.append({
			type: 'workspace.message',
			stream,
			data: { id, text: 'Status?', teamPost: post.seq, teamSteering: true }
		});
		store.append(
			{
				type: 'workspace.posted',
				stream,
				data: { id, text: 'Checking', mentions: [], automatic: true }
			},
			{ actor: id }
		);
		w.record(id, { kind: 'text', text: 'Old sign-off' });
		w.record(id, { kind: 'turn.completed' });
		store.append({
			type: 'workspace.message',
			stream,
			data: { id, text: 'Continue', teamConversation: false }
		});
		w.record(id, { kind: 'text', text: 'Second answer' });
		w.record(id, { kind: 'turn.completed' });
		const replay = createWorkspaces(store, repos, dispatch);
		expect(conversation(replay, id)).toEqual([
			'First',
			'Status?',
			'Checking',
			'Old sign-off',
			'Continue',
			'Second answer'
		]);
		replay.postToTeam(id, 'And now?', []);
		replay.agents.postMessage(id, 'Review requested', []);
		replay.record(id, { kind: 'text', text: 'The patch is ready.' });
		replay.record(id, { kind: 'turn.completed' });
		expect(conversation(replay, id).slice(-2)).toEqual(['Review requested', 'The patch is ready.']);
	});

	it('treats a teammate’s answer in a thread as a reply without publishing a chat message', () => {
		const { workspaces: w, createTeam } = setup();
		const [lead, dev] = createTeam('Start');
		w.postToTeam(lead, 'Review the picker', [dev]);
		w.record(dev, { kind: 'text', text: 'Read the report in this thread.' });
		w.record(dev, { kind: 'turn.completed' });
		const chat = w.teamChat(lead)!;
		expect(chat.posts).toHaveLength(2);
		expect(chat.threads?.find((t) => t.session === dev)).toMatchObject({
			post: chat.posts[1].seq,
			took: expect.any(Number)
		});
	});

	describe('what teammates answer the person', () => {
		const answers = (domain: ReturnType<typeof createWorkspaces>, lead: string) =>
			domain.teamChat(lead)!.threads!.flatMap((t) => (t.answer ? [[t.post, t.answer.text]] : []));
		const texts = (domain: ReturnType<typeof createWorkspaces>, id: string) =>
			domain.agents.readChat(id).messages.map((p) => p.text);
		function asked() {
			const all = setup();
			const { workspaces: w, createTeam, sent, store, repos, dispatch } = all;
			const [lead, dev, reviewer] = createTeam('Plan', ['Lead', 'Dev', 'Reviewer']);
			const ask = (text: string, mentions = [dev]) => {
				w.postToTeam(lead, text, mentions);
				return w.teamChat(lead)!.posts.at(-1)!.seq;
			};
			const end = (id: string, event: AgentEvent = { kind: 'turn.completed' }) => {
				readsAll(w, sent, id);
				w.record(id, event);
			};
			/** Says something once it has read all it was told. */
			const say = (id: string, text: string) => {
				readsAll(w, sent, id);
				w.record(id, { kind: 'text', text });
			};
			/** Retries a failed turn as the button in Team Chat does. */
			const retry = (id = dev) => w.postToTeam(lead, 'Carry on', [id], { action: 'retry' });
			/** The same before and after a restart. */
			const both = () => [w, createWorkspaces(store, repos, dispatch)];
			return { ...all, w, lead, dev, reviewer, ask, say, retry, end, both };
		}

		it('shows only the closing text, in the chat and to the lead, without loading a transcript', () => {
			const { w, store, repos, dispatch, lead, dev, reviewer, ask, say, end } = asked();
			const post = ask('Why the room ID?');
			say(dev, 'Reading the ADR');
			w.record(dev, { kind: 'tool', id: 'read', name: 'Read', input: '{}' });
			expect(answers(w, lead)).toEqual([]);
			say(dev, 'So that deletion is cheap.');
			say(dev, '::browser-complete{title="Checked"}');
			end(dev);
			const replay = createWorkspaces(store, repos, dispatch);
			const read = vi.spyOn(store, 'readStream');
			for (const current of [w, replay]) {
				expect(answers(current, lead)).toEqual([[post, 'So that deletion is cheap.']]);
				expect(current.agents.readChat(lead).messages.slice(1)).toMatchObject([
					{ seq: post, author: null, text: 'Why the room ID?' },
					{ author: dev, senderSession: dev, answers: post, text: 'So that deletion is cheap.' }
				]);
				expect(texts(current, reviewer)).toEqual(['Plan']);
				expect(texts(current, dev)).toEqual(['Plan', 'Why the room ID?']);
			}
			expect(read).not.toHaveBeenCalled();
			const { seq } = replay.agents.readChat(lead).messages.at(-1)!;
			expect(replay.agents.readChat(lead, seq).messages.at(-1)?.seq).toBe(post);
		});

		it('leaves assignments between agents and follow-ups in a thread where they are', () => {
			const { w, lead, dev, reviewer, ask, say, end, both } = asked();
			w.agents.postMessage(lead, 'Build', [dev]);
			say(dev, 'Built');
			end(dev);
			w.agents.postMessage(dev, 'Please review', [reviewer]);
			say(reviewer, 'Reviewed');
			end(reviewer);
			const post = ask('Ready?');
			say(dev, 'Yes');
			end(dev);
			const { input } = w.teamChat(lead)!.threads!.find((t) => t.post === post)!;
			w.replyInThread(dev, input, 'Sure?');
			expect(answers(w, lead)).toEqual([[post, 'Yes']]);
			say(dev, 'Quite sure');
			end(dev);
			for (const current of both()) {
				expect(answers(current, lead)).toEqual([[post, 'Yes']]);
				expect(texts(current, lead)).toEqual(['Plan', 'Build', 'Ready?', 'Yes']);
			}
		});

		it('gives each recipient an answer, from the session that got the message', () => {
			const { w, lead, dev, reviewer, say, end, both } = asked();
			const tree = w.agents.postMessage(lead, 'Build', [dev], { worktree: 'own' }).worktreeId!;
			end(tree);
			w.postToTeam(lead, 'Status?', [dev, reviewer], { worktree: tree });
			const chat = w.teamChat(lead)!;
			const post = chat.posts.at(-1)!;
			for (const id of post.recipientSessions!) {
				say(id, `From ${id}`);
				end(id);
			}
			expect(post.recipientSessions).toContain(tree);
			for (const current of both()) {
				const { threads } = current.teamChat(lead)!;
				for (const id of post.recipientSessions!)
					expect(threads!.find((t) => t.post === post.seq && t.session === id)?.answer?.text).toBe(
						`From ${id}`
					);
				expect(
					current.agents.readChat(lead).messages.find((m) => m.text === `From ${tree}`)
				).toMatchObject({ author: dev, senderSession: tree });
			}
		});

		it('gives the closing text of a steered turn to the last message it can answer', () => {
			const { w, lead, dev, ask, say, end, both } = asked();
			const first = ask('Rename it');
			say(dev, 'Looking');
			const second = ask('And test it');
			w.agents.postMessage(lead, 'Mind the docs', [dev]);
			say(dev, 'Renamed and tested');
			end(dev);
			// what it had said before the second message came cannot answer that one
			const third = ask('Push it');
			say(dev, 'Pushed');
			ask('Thanks');
			end(dev);
			for (const current of both())
				expect(answers(current, lead)).toEqual([
					[second, 'Renamed and tested'],
					[third, 'Pushed']
				]);
			expect(first).toBeLessThan(second);
		});

		it('makes up no answer for a turn that failed, stopped or ended without one', () => {
			const { w, lead, dev, ask, say, end, both } = asked();
			for (const event of [
				{ kind: 'turn.failed', error: 'Overloaded' },
				{ kind: 'turn.failed', error: 'Stopped' }
			] satisfies AgentEvent[]) {
				ask('Try');
				say(dev, 'Trying');
				end(dev, event);
			}
			ask('Silent');
			end(dev);
			ask('Progress only');
			say(dev, 'I will check');
			w.record(dev, { kind: 'tool', id: 'late', name: 'Read', input: '{}' });
			end(dev);
			// nor does a later turn about something else answer it
			ask('Fail again');
			end(dev, { kind: 'turn.failed', error: 'Overloaded' });
			w.record(dev, { kind: 'turn.started' });
			say(dev, 'The build in the background is done');
			end(dev);
			for (const current of both()) {
				expect(answers(current, lead)).toEqual([]);
				expect(
					current
						.teamChat(lead)!
						.threads!.filter((t) => t.session === dev)
						.map((t) => t.outcome)
				).toEqual(['failed', 'stopped', undefined, undefined, 'failed']);
			}
		});

		it.each([
			['interrupted', { interrupted: true as const }],
			['failed', {}]
		])('shows the answer once a turn that was %s is taken up again', (outcome, extra) => {
			const { w, lead, dev, ask, say, retry, end, both } = asked();
			const post = ask('Check');
			say(dev, 'Checking');
			end(dev, { kind: 'turn.failed', error: 'Gone', ...extra });
			const thread = () => w.teamChat(lead)!.threads!.find((t) => t.post === post);
			expect(thread()).toMatchObject({ outcome });
			retry();
			say(dev, 'Checked');
			end(dev);
			expect(thread()).not.toHaveProperty('outcome');
			for (const current of both()) expect(answers(current, lead)).toEqual([[post, 'Checked']]);
		});

		it('shows an answer once that the teammate also posted', () => {
			const { w, lead, dev, ask, say, end, both } = asked();
			ask('Public?');
			w.agents.postMessage(dev, 'It is public.', []);
			say(dev, 'It is public.\n');
			end(dev);
			const post = ask('To the lead?');
			w.agents.postMessage(dev, 'It went to the lead.', [lead]);
			say(dev, 'It went to the lead.');
			end(dev);
			w.archive(dev);
			for (const current of both()) {
				// the person reads the one below their message; the report stays in the thread
				expect(answers(current, lead)).toEqual([[post, 'It went to the lead.']]);
				expect(texts(current, lead)).toEqual([
					'Plan',
					'Public?',
					'It is public.',
					'To the lead?',
					'It went to the lead.'
				]);
			}
		});

		it.each(['before', 'after'])(
			'answers a message that missed its turn in the next one, with the old answer said %s it',
			(order) => {
				const { w, lead, dev, sent, ask, both } = asked();
				w.agents.postMessage(lead, 'Test A', [dev]);
				readsAll(w, sent, dev);
				const old = () => w.record(dev, { kind: 'text', text: 'Yes, A passed.' });
				if (order === 'before') old();
				const post = ask('Has B passed?');
				if (order === 'after') old();
				w.record(dev, { kind: 'turn.completed' });
				expect(w.get(dev).status).toBe('running');
				expect(answers(w, lead)).toEqual([]);
				// Geordi restarts before the agent reads it
				const [, restarted] = both();
				expect(answers(restarted, lead)).toEqual([]);
				readsAll(restarted, sent, dev);
				restarted.record(dev, { kind: 'text', text: 'B failed.' });
				restarted.record(dev, { kind: 'turn.completed' });
				for (const current of [restarted, both()[1]]) {
					expect(answers(current, lead)).toEqual([[post, 'B failed.']]);
					expect(texts(current, lead)).not.toContain('Yes, A passed.');
				}
			}
		);

		it('gives each of two messages its own answer when the second missed the turn', () => {
			const { w, lead, dev, ask, say, end, both } = asked();
			const first = ask('A?');
			say(dev, 'Checking');
			const second = ask('B?');
			w.record(dev, { kind: 'text', text: 'A passed.' });
			w.record(dev, { kind: 'turn.completed' });
			say(dev, 'B failed.');
			end(dev);
			for (const current of both())
				expect(answers(current, lead)).toEqual([
					[first, 'A passed.'],
					[second, 'B failed.']
				]);
		});

		it.each(['everyone', 'the lead'])(
			'keeps the answer to a message that missed its turn, though the turn before told %s the same',
			(to) => {
				const { w, lead, dev, ask, say, end, both } = asked();
				const first = ask('A?');
				say(dev, 'Checking');
				const second = ask('B?');
				w.agents.postMessage(dev, 'Yes', to === 'everyone' ? [] : [lead]);
				w.record(dev, { kind: 'text', text: 'Yes' });
				w.record(dev, { kind: 'turn.completed' });
				say(dev, 'Yes');
				end(dev);
				for (const current of both()) {
					expect(answers(current, lead)).toEqual([
						...(to === 'everyone' ? [] : [[first, 'Yes']]),
						[second, 'Yes']
					]);
					expect(texts(current, lead)).toEqual(['Plan', 'A?', 'B?', 'Yes', 'Yes']);
				}
			}
		);

		it('keeps the answer to a retried assignment between agents in its thread', () => {
			const { w, lead, dev, reviewer, say, retry, end, both } = asked();
			w.agents.postMessage(dev, 'Please review', [reviewer]);
			end(reviewer, { kind: 'turn.failed', error: 'Gone', interrupted: true });
			retry(reviewer);
			say(reviewer, 'Reviewed');
			end(reviewer);
			for (const current of both()) {
				expect(answers(current, lead)).toEqual([]);
				expect(texts(current, lead)).not.toContain('Reviewed');
			}
		});

		it('clears the outcome when a retried turn also posts its answer to everyone', () => {
			const { w, lead, dev, ask, say, retry, end, both } = asked();
			const post = ask('Check');
			end(dev, { kind: 'turn.failed', error: 'Gone' });
			retry();
			w.agents.postMessage(dev, 'Checked', []);
			say(dev, 'Checked');
			end(dev);
			for (const current of both()) {
				expect(answers(current, lead)).toEqual([]);
				expect(current.teamChat(lead)!.threads!.find((t) => t.post === post)).not.toHaveProperty(
					'outcome'
				);
			}
		});

		it('keeps an earlier answer that a later turn repeats', () => {
			const { w, lead, dev, ask, say, end, both } = asked();
			ask('First?');
			say(dev, 'Done.');
			end(dev);
			ask('Second?');
			w.agents.postMessage(dev, 'Done.', [lead]);
			say(dev, 'Done.');
			end(dev);
			for (const current of both())
				expect(texts(current, lead)).toEqual(['Plan', 'First?', 'Done.', 'Second?', 'Done.']);
		});
	});

	it('keeps progress in the conversation and shows the lead’s answer after steering across reconnects', () => {
		const { workspaces: w, createTeam, sent, store, repos, dispatch } = setup();
		const [lead, dev] = createTeam('Build the menu');
		acknowledgePrompt(w, sent.at(-1));
		w.postToTeam(lead, 'Status?', []);
		expect(lastDelivery(sent).prompt).toBe('Status?');
		acknowledgePrompt(w, sent.at(-1));
		const restarted = createWorkspaces(store, repos, dispatch);
		const calls = sent.length;
		restarted.record(lead, { kind: 'text', text: 'Testing' }, 'host/200');
		expect(restarted.teamChat(lead)!.posts).toHaveLength(2);
		restarted.record(lead, { kind: 'text', text: 'Done' }, 'host/201');
		restarted.record(lead, { kind: 'turn.completed' }, 'host/202');
		const replay = createWorkspaces(store, repos, dispatch);
		expect(conversation(replay, lead)).toEqual(['Build the menu', 'Status?', 'Testing', 'Done']);
		expect(replay.agents.readChat(dev).messages.map((p) => p.text)).toEqual([
			'Build the menu',
			'Status?'
		]);
		expect(sent).toHaveLength(calls);
	});

	it('keeps all reports from a directly addressed session on its own assignment', () => {
		const { workspaces: w, createTeam, store, repos, dispatch } = setup();
		const [lead, dev] = createTeam('Rooms');
		w.agents.postMessage(lead, 'Build here', [dev]);
		const peer = w.agents.postMessage(lead, 'Build there', [dev], { worktree: 'own' }).worktreeId!;
		w.postToTeam(lead, 'Status?', [dev], { worktree: peer });
		w.record(peer, { kind: 'text', text: 'Testing there' });
		w.agents.postMessage(peer, 'Ready', [lead]);
		w.agents.postMessage(peer, 'All green', [lead]);
		w.record(peer, { kind: 'turn.completed' });
		w.record(lead, { kind: 'text', text: 'Ready to ship.' });
		w.record(lead, { kind: 'turn.completed' });
		const chat = createWorkspaces(store, repos, dispatch).teamChat(lead)!;
		expect(chat.posts.map((p) => p.text)).toEqual([
			'Rooms',
			'Build here',
			'Build there',
			'Status?',
			'Ready',
			'All green'
		]);
		expect(conversation(w, lead).at(-1)).toBe('Ready to ship.');
		expect(chat.threads?.find((t) => t.post === chat.posts[3].seq)).toMatchObject({
			session: peer,
			replies: [chat.posts[4].seq, chat.posts[5].seq]
		});
		expect(chat.threads?.find((t) => t.session === dev)?.replies).toBeUndefined();
	});

	it('shows direct assignments and follow-ups around the public update without publishing or resending them', () => {
		const { workspaces: w, createTeam, legacyMember, sent, store, repos, dispatch } = setup();
		const [lead, reviewer] = createTeam('Rooms');
		const dev = legacyMember(lead, 'developer');
		w.agents.send(lead, dev, 'Split the list');
		w.agents.postMessage(lead, 'Starting on a separate branch', []);
		w.agents.send(lead, dev, 'Report back here');
		w.agents.send(dev, lead, 'Ready for review');
		w.agents.postMessage(lead, 'Check the list', [reviewer]);
		const count = sent.length;
		for (const current of [w, createWorkspaces(store, repos, dispatch)]) {
			const { posts, handoffs } = current.teamChat(lead)!;
			expect(handoffs).toMatchObject([
				{ author: lead, mentions: [dev], text: 'Split the list' },
				{ author: lead, mentions: [dev], text: 'Report back here' },
				{ author: dev, mentions: [lead], text: 'Ready for review' }
			]);
			expect(handoffs![0].seq).toBeLessThan(posts[1].seq);
			expect(handoffs![1].seq).toBeGreaterThan(posts[1].seq);
			expect(current.agents.readChat(lead).messages).toEqual(posts);
			expect(current.agents.readChat(reviewer).messages).toEqual(posts);
		}
		expect(sent).toHaveLength(count);
	});

	it('recognizes old deliveries without duplicating pings or showing automatic question notices', () => {
		const { createTeam, store, repos, dispatch } = setup();
		const [lead, dev] = createTeam();
		for (const text of [
			'Split the list',
			`Team chat ping from Ada (${lead}):\nReview`,
			`Team chat ping from Ada (${lead}), worktree ${lead}:\nReview`,
			`Your agent “Rooms” (${lead}) needs your decision on request 123.`,
			'Report back here'
		]) {
			store.append(
				{ type: 'workspace.message', stream: `workspace:${dev}`, data: { id: dev, text } },
				{ actor: lead }
			);
		}
		const replay = createWorkspaces(store, repos, dispatch);
		expect(replay.teamChat(lead)?.handoffs?.map((m) => m.text)).toEqual([
			'Split the list',
			'Report back here'
		]);
	});

	it('shows a queued handoff once on delivery and uses the member’s identity across sessions', () => {
		const { workspaces: w, createTeam, store, repos, dispatch } = setup();
		const [lead, dev] = createTeam();
		const session = w.agents.postMessage(lead, 'Build', [dev], { worktree: 'own' }).worktreeId!;
		w.agents.send(lead, session, 'Skip', false);
		const text = `Team chat ping from Ada (${lead}):\nThis is a direct quote`;
		w.agents.send(lead, session, text, false);
		w.dequeue(session, 0, 'Skip');
		expect(w.teamChat(lead)?.handoffs).toBeUndefined();
		const replay = createWorkspaces(store, repos, dispatch);
		replay.record(session, { kind: 'turn.completed' });
		replay.agents.send(session, lead, 'Done');
		expect(replay.teamChat(lead)?.handoffs).toMatchObject([
			{ author: lead, mentions: [dev], recipientSessions: [session], text },
			{ author: dev, senderSession: session, mentions: [lead], text: 'Done' }
		]);
	});

	it('shows the lead’s questions in order and answers only the asking session across replay', () => {
		const { workspaces: w, createTeam, sent, store, repos, dispatch } = setup();
		const [lead, dev] = createTeam('Rooms');
		const questions = [
			{ question: 'Which name?', multiSelect: false, options: [{ label: 'API' }] }
		];
		const request = { kind: 'question' as const, id: 'name', questions };
		w.record(lead, request);
		const { worktreeId: tree } = w.agents.postMessage(lead, 'Build the API', [dev], {
			worktree: 'own'
		});
		if (!tree) throw new Error('Missing worktree');
		w.record(tree, request);
		const chat = w.teamChat(lead)!;
		// The second question belongs to the coordinator until it is forwarded.
		expect(chat.questions).toMatchObject([
			{ author: lead, workspaceId: lead, request: { ...request, open: true } }
		]);
		expect(chat.questions![0].seq).toBeGreaterThan(chat.posts[0].seq);
		expect(chat.questions![0].seq).toBeLessThan(chat.posts[1].seq);
		w.agents.forwardQuestion(lead, tree, 'name');
		const replay = createWorkspaces(store, repos, dispatch);
		expect(replay.teamChat(lead)?.questions).toMatchObject([
			{ author: lead, workspaceId: lead, request: { open: true } },
			{ author: dev, workspaceId: tree, request: { open: true } }
		]);
		const before = sent.length;
		replay.answer(tree, 'name', ['API']);
		expect(sent.slice(before)).toEqual([
			{ type: 'agent.answer', workspaceId: tree, questionId: 'name', answers: ['API'] }
		]);
		expect(replay.teamChat(lead)?.questions).toMatchObject([
			{ request: { open: true } },
			{ request: { open: false, answers: ['API'], delivery: 'pending' } }
		]);
		replay.record(tree, { kind: 'answer.received', id: 'name' });
		replay.record(lead, { kind: 'question.closed', id: 'name' });
		const restored = createWorkspaces(store, repos, dispatch);
		expect(restored.teamChat(lead)?.questions).toMatchObject([
			{ workspaceId: tree, request: { open: false, answers: ['API'] } }
		]);
		expect(restored.teamChat(lead)?.questions?.[0].request.delivery).toBeUndefined();
		expect(restored.teamChat(lead)?.questions?.[0].request.questions[0].options).toEqual([]);
		expect(
			restored.get(tree).transcript.find((item) => item.kind === 'question')?.questions
		).toEqual(questions);
		expect(restored.agents.readChat(lead).messages).toEqual(chat.posts);
	});

	it('shows nonblocking questions without marking the team as waiting, and removes expired ones', () => {
		const { workspaces: w, createTeam } = setup();
		const [lead] = createTeam('Rooms');
		w.record(lead, {
			kind: 'question',
			id: 'optional',
			blocking: false,
			questions: [{ question: 'Anything else?', multiSelect: false, options: [], optional: true }]
		});
		expect(w.teamChat(lead)?.members[0].asking).toBe(false);
		expect(w.teamChat(lead)?.questions?.[0].request.blocking).toBe(false);
		w.record(lead, { kind: 'turn.completed' });
		expect(w.teamChat(lead)?.questions).toBeUndefined();
	});

	it.each([true, false])(
		'ignores the old Team Chat flag (%s) and keeps existing sessions interactive',
		(teamChat) => {
			const { createTeam, store, repos, dispatch, create, repo } = setup();
			const classic = create('Ordinary');
			const [id, member] = createTeam('Start');
			store.append({
				type: 'preferences.changed',
				stream: 'preferences',
				data: { teamChat, identifyClaude: true }
			});
			const replay = createWorkspaces(store, repos, dispatch);
			expect(replay.preferences.get()).toEqual({ identifyClaude: true, keepAwake: false });
			expect(replay.teamChat(classic)).toBeNull();
			replay.postToTeam(id, 'Still here', [member]);
			expect(replay.teamChat(id)?.posts.at(-1)?.text).toBe('Still here');
			const solo = replay.create({ repoId: repo.id, agent: 'claude', teamChat: true, prompt: '' });
			expect(replay.teamChat(solo)?.members).toHaveLength(1);
			expect(replay.teamChat(solo)?.posts).toEqual([]);
			expect(replay.get(solo).transcript).toEqual([]);
		}
	);

	it('says in which order the worktrees of a team were made', () => {
		const { workspaces: w, createTeam } = setup();
		const [lead, dev, review] = createTeam('Rooms', ['Lead', 'Developer', 'Reviewer']);
		const own = (id: string) =>
			w.agents.postMessage(lead, 'Build', [id], { worktree: 'own' }).worktreeId!;
		const first = own(review);
		const second = own(dev);
		expect(w.teamChat(lead)!.worktrees).toEqual([lead, first, second]);
	});

	it('continues one member on a new branch without moving the team or its earlier review', () => {
		const { workspaces: w, createTeam, store, repos, dispatch } = setup();
		const [root, dev] = createTeam();
		const peer = w.agents.postMessage(root, 'Build picker', [dev], { worktree: 'own' }).worktreeId!;
		w.agents.name(root, 'Rooms');
		w.agents.name(peer, 'Room picker');
		w.record(peer, { kind: 'worktree', path: '/wt/picker', branch: 'picker' });
		const reference = { worktree: peer, branch: 'picker', path: 'picker.ts' };
		w.postToTeam(root, 'Check this line', [dev], { reference });
		w.continued(peer, 'validation', peer);

		const replay = createWorkspaces(store, repos, dispatch);
		expect(() => replay.agents.name(peer, 'Validation')).toThrow(refusal(/already has a name/));
		for (const current of [w, replay]) {
			const chat = teamWork(current.teamChat(root)!, () => null);
			const { blocks } = teamConversation(root, current.get(root).transcript, chat);
			expect(blocks.filter((b) => b.kind === 'note')).toEqual([
				{ kind: 'note', text: 'Linus continued on a new branch, validation' }
			]);
		}
		expect(() => replay.agents.name(root, 'Another title')).toThrow(refusal(/already has a name/));
		expect(replay.teamChat(root)).toMatchObject({
			members: [
				{ id: root, title: 'Rooms' },
				{ id: dev, sessionId: peer, title: 'Room picker', branch: 'validation' }
			],
			posts: [
				{ text: 'Build picker', mentions: [dev] },
				{ text: 'Check this line', mentions: [dev], reference }
			]
		});
	});

	it('shares the lead checkout, keeps sessions distinct and can add a reviewer to another branch', () => {
		const { workspaces: w, createTeam, sent, store, repos, dispatch } = setup();
		const [root, dev, reviewer] = createTeam('Rooms', ['Lead', 'Developer', 'Reviewer']);
		w.record(root, { kind: 'worktree', path: '/wt/rooms', branch: 'rooms' });
		w.agents.postMessage(root, 'Implement the new roles', [dev]);
		w.record(dev, { kind: 'turn.completed' });
		w.agents.postMessage(root, 'Check the working files', [reviewer]);
		expect(sent).toMatchObject([
			{ workspaceId: root, worktreeId: root },
			{ workspaceId: dev, worktreeId: root, branch: 'rooms', preset: 'developer' },
			{ workspaceId: reviewer, worktreeId: root, branch: 'rooms', preset: 'reviewer' }
		]);
		const other = w.agents.postMessage(root, 'Work separately', [dev], {
			worktree: 'own'
		}).worktreeId!;
		w.record(other, { kind: 'worktree', path: '/wt/other', branch: 'other' });
		const extra = w.agents.postMessage(other, 'Review that change', [reviewer], { worktree: other })
			.sessions![0];
		const replay = createWorkspaces(store, repos, dispatch);
		expect(replay.agents.readChat(dev).members).toMatchObject([
			{ id: root, worktreeId: root, branch: 'rooms' },
			{
				id: dev,
				sessions: [
					{ id: dev, worktreeId: root, branch: 'rooms' },
					{ id: other, worktreeId: other, branch: 'other' }
				]
			},
			{
				id: reviewer,
				sessions: [
					{ id: reviewer, worktreeId: root, branch: 'rooms' },
					{ id: extra, worktreeId: other, branch: 'other' }
				]
			}
		]);
		expect(replay.ref(dev)).toEqual(replay.ref(root));
		expect(replay.ref(extra)).toEqual(replay.ref(other));
		expect(replay.teamChat(root)?.members[1].branch).toBe('other');
	});

	it('keeps successful worktree commands as PR hints for the shared checkout across replay', () => {
		const { workspaces: w, createTeam, store, repos, dispatch, create } = setup();
		const [lead, dev] = createTeam('Rooms');
		w.agents.postMessage(lead, 'Implement', [dev]);
		const other = create('Other');
		const add = (target: string, command: string, isError = false) => {
			const id = crypto.randomUUID();
			w.record(target, { kind: 'tool', id, name: 'Bash', toolKind: 'execute', input: '' });
			w.record(target, { kind: 'tool.update', id, input: JSON.stringify({ command }) });
			w.record(target, { kind: 'tool.result', id, output: '', isError });
		};
		add(
			dev,
			'git fetch -q origin main && git worktree add -q -b docs/rooms .context/wt-rules origin/main && cd .context/wt-rules'
		);
		add(dev, 'git worktree remove .context/wt-rules');
		add(lead, 'git worktree add -b feature "/path with spaces"');
		add(dev, 'git worktree add ../another existing');
		add(dev, 'git worktree add --detach .context/look main');
		add(other, 'git worktree add -b unrelated /other');
		add(dev, 'git worktree add -b failed /failed', true);
		add(dev, 'git worktree add -b "$name" "$path"');
		add(dev, 'echo git worktree add -b example example');
		add(dev, "cat <<'EOF'\ngit worktree add -b example example\nEOF");
		const replay = createWorkspaces(store, repos, dispatch);
		expect(replay.worktreeHints(lead)).toEqual([
			{ path: '.context/look' },
			{ path: '../another', branch: 'existing' },
			{ path: '/path with spaces', branch: 'feature' },
			{ path: '.context/wt-rules', branch: 'docs/rooms' }
		]);
		expect(replay.worktreeHints(dev)).toBeUndefined();
		expect(replay.worktreeHints(other)).toBeUndefined();
		expect(replay.teamChat(lead)?.members).toHaveLength(2);
	});

	it('runs one developer and reviewer on two branches and resumes each conversation separately', () => {
		const { workspaces: w, createTeam, sent, store, repos, dispatch } = setup();
		const [lead, dev, review] = createTeam('Rooms', ['Lead', 'Developer', 'Reviewer']);
		w.record(lead, { kind: 'worktree', path: '/wt/main', branch: 'rooms' });
		w.agents.postMessage(lead, 'Build the UI', [dev]);
		w.record(dev, { kind: 'resume', id: 'ui-thread' });
		const { worktreeId: tree } = w.agents.postMessage(lead, 'Build the API', [dev], {
			worktree: 'own',
			base: 'rooms'
		});
		if (!tree) throw new Error('Missing worktree');
		expect(sent.at(-1)).toMatchObject({
			workspaceId: tree,
			worktreeId: tree,
			preset: 'developer',
			base: 'rooms',
			resumeId: null
		});
		w.record(tree, { kind: 'worktree', path: '/wt/api', branch: 'api' });
		w.record(tree, { kind: 'resume', id: 'api-thread' });
		w.agents.postMessage(tree, 'Review API', [review], { worktree: tree });
		const other = w.agents.readChat(tree);
		expect(other.you).toBe(dev);
		expect(other.sessionId).toBe(tree);
		expect(other.members).toHaveLength(3);
		expect(other.members[1].sessions).toMatchObject([
			{ id: dev, worktreeId: lead, status: 'running' },
			{ id: tree, worktreeId: tree, status: 'running' }
		]);
		const apiReview = other.members[2].sessions[1].id;
		expect(sent.at(-1)).toMatchObject({
			workspaceId: apiReview,
			worktreeId: tree,
			preset: 'reviewer',
			branch: 'api'
		});
		expect(w.agents.readChat(review).messages.map((p) => p.text)).toEqual(['Rooms']);
		expect(w.agents.readChat(apiReview).messages.map((p) => p.text)).toEqual([
			'Rooms',
			'Review API'
		]);
		w.agents.postMessage(dev, 'Review UI', [review], { worktree: lead });
		expect(sent.at(-1)).toMatchObject({ workspaceId: review, worktreeId: lead });
		w.agents.postMessage(apiReview, 'API approved', [lead]);
		expect(sent.at(-1)).toMatchObject({ workspaceId: lead });
		expect(w.teamChat(lead)?.posts.at(-1)).toMatchObject({
			author: review,
			senderSession: apiReview,
			mentions: [lead]
		});
		w.record(tree, { kind: 'turn.completed' });
		w.record(apiReview, { kind: 'turn.completed' });
		const replay = createWorkspaces(store, repos, dispatch);
		expect(replay.teamChat(lead)?.members.map((m) => m.name)).toEqual([
			'Lead',
			'Developer',
			'Reviewer'
		]);
		expect(replay.agents.readChat(dev).messages.map((p) => p.text)).toEqual([
			'Rooms',
			'Build the UI',
			'Review UI'
		]);
		expect(replay.agents.readChat(tree).messages.map((p) => p.text)).toEqual([
			'Rooms',
			'Build the API',
			'Review API'
		]);
		expect(replay.agents.readChat(review).messages.map((p) => p.text)).toEqual([
			'Rooms',
			'Review UI'
		]);
		replay.postToTeam(lead, 'Check this file', [dev], {
			reference: { worktree: tree, branch: 'api', path: 'rooms.ts' }
		});
		expect(sent.at(-1)).toMatchObject({
			workspaceId: tree,
			worktreeId: tree,
			resumeId: 'api-thread'
		});
		replay.postToTeam(lead, 'Keep going', [dev]);
		expect(sent.at(-1)).toMatchObject({
			workspaceId: dev,
			worktreeId: lead,
			resumeId: 'ui-thread'
		});
		replay.agents.postMessage(lead, 'Review again', [review], { worktree: tree });
		expect(sent.at(-1)).toMatchObject({ workspaceId: apiReview, worktreeId: tree });
		expect(replay.all()).toHaveLength(5);
	});

	it('lets a member message its own session in another worktree, in both directions', () => {
		const { workspaces: w, createTeam, sent, store, repos, dispatch } = setup();
		const [lead, dev, reviewer] = createTeam('Rooms', ['Lead', 'Developer', 'Reviewer']);
		w.agents.postMessage(lead, 'Build the UI', [dev]);
		const api = w.agents.postMessage(lead, 'Build the API', [dev], { worktree: 'own' }).worktreeId!;
		const docs = w.agents.postMessage(lead, 'Write docs', [dev], { worktree: 'own' }).worktreeId!;

		w.agents.postMessage(dev, 'Rename the field', [dev], { worktree: api });
		expect(sent.at(-1)).toMatchObject({ workspaceId: api });
		w.agents.postMessage(api, 'Renamed', [dev]);
		expect(sent.at(-1)).toMatchObject({ workspaceId: dev });
		w.agents.postMessage(api, 'Document it', [dev], { worktree: docs });
		expect(sent.at(-1)).toMatchObject({ workspaceId: docs });
		w.agents.postMessage(docs, 'Check the docs', [dev, reviewer], { worktree: lead });
		expect(sent.slice(-2)).toMatchObject([{ workspaceId: dev }, { workspaceId: reviewer }]);
		for (const id of [dev, api, docs]) w.record(id, { kind: 'turn.completed' });

		const replay = createWorkspaces(store, repos, dispatch);
		expect(replay.teamChat(lead)).toEqual(w.teamChat(lead));
		const { posts, threads } = replay.teamChat(lead)!;
		const [rename, renamed, document, check] = posts.slice(-4);
		expect(rename).toMatchObject({ author: dev, mentions: [dev], recipientSessions: [api] });
		expect(rename).not.toHaveProperty('senderSession');
		expect(renamed).toMatchObject({ author: dev, senderSession: api, mentions: [dev] });
		expect(renamed).not.toHaveProperty('recipientSessions');
		expect(document).toMatchObject({ senderSession: api, recipientSessions: [docs] });
		expect(check).toMatchObject({ senderSession: docs, mentions: [dev, reviewer] });

		const read = (id: string) => replay.agents.readChat(id).messages.map((p) => p.text);
		expect(read(dev)).toEqual([
			'Rooms',
			'Build the UI',
			'Rename the field',
			'Renamed',
			'Check the docs'
		]);
		expect(read(api)).toEqual([
			'Rooms',
			'Build the API',
			'Rename the field',
			'Renamed',
			'Document it'
		]);
		expect(read(docs)).toEqual(['Rooms', 'Write docs', 'Document it', 'Check the docs']);
		expect(read(reviewer)).toEqual(['Rooms', 'Check the docs']);
		expect(threads?.find((t) => t.post === rename.seq)).toMatchObject({
			session: api,
			replies: [renamed.seq]
		});
		expect(threads?.find((t) => t.post === renamed.seq)).toMatchObject({ session: dev });
		expect(threads?.find((t) => t.post === document.seq)).toMatchObject({ session: docs });
		expect(threads?.filter((t) => t.post === check.seq).map((t) => t.session)).toEqual([
			dev,
			reviewer
		]);
	});

	it('starts a session of the sender in another worktree and keeps it across replay', () => {
		const { workspaces: w, createTeam, sent, store, repos, dispatch } = setup();
		const [lead, dev, reviewer] = createTeam('Rooms', ['Lead', 'Developer', 'Reviewer']);
		const tree = w.agents.postMessage(lead, 'Review', [reviewer], { worktree: 'own' }).worktreeId!;
		const result = w.agents.postMessage(dev, 'Fix it there', [dev], { worktree: tree });
		const [session] = result.sessions!;
		expect(result.worktreeId).toBe(tree);
		expect([dev, tree]).not.toContain(session);
		expect(sent.at(-1)).toMatchObject({
			workspaceId: session,
			worktreeId: tree,
			preset: 'developer',
			prompt: expect.stringContaining(`(${dev}), worktree ${lead}:\nFix it there`)
		});
		w.agents.postMessage(session, 'Fixed', [dev]);
		expect(sent.at(-1)).toMatchObject({ workspaceId: dev });

		const replay = createWorkspaces(store, repos, dispatch);
		expect(replay.agents.readChat(session)).toMatchObject({ you: dev, worktreeId: tree });
		expect(replay.get(session).settings).toEqual(replay.get(dev).settings);
		expect(replay.get(session).transcript).toMatchObject([{ kind: 'user', from: dev }]);
		expect(replay.teamChat(lead)!.posts.slice(-2)).toMatchObject([
			{ author: dev, mentions: [dev], recipientSessions: [session], text: 'Fix it there' },
			{ author: dev, senderSession: session, mentions: [dev], text: 'Fixed' }
		]);
		// The next message goes to the same session.
		replay.agents.postMessage(dev, 'Thanks', [dev], { worktree: tree });
		expect(sent.at(-1)).toMatchObject({ workspaceId: session });
	});

	it('refuses messages to the sending session, and new worktrees except from the lead', () => {
		const { workspaces: w, createTeam, sent } = setup();
		const [lead, dev, reviewer] = createTeam('Rooms', ['Lead', 'Developer', 'Reviewer']);
		const api = w.agents.postMessage(lead, 'Build the API', [dev], { worktree: 'own' }).worktreeId!;
		const count = [w.all().length, sent.length, w.teamChat(lead)!.posts.length];
		const itself = refusal(/cannot message itself.*read_chat/);
		expect(() => w.agents.postMessage(dev, 'Hi', [dev])).toThrow(itself);
		expect(() => w.agents.postMessage(dev, 'Hi', [dev], { worktree: lead })).toThrow(itself);
		expect(() => w.agents.postMessage(api, 'Hi', [dev], { worktree: api })).toThrow(itself);
		expect(() => w.agents.postMessage(lead, 'Hi', [lead])).toThrow(itself);
		// The reviewer would need a new session there: refusing one recipient starts neither.
		expect(() => w.agents.postMessage(api, 'Hi', [reviewer, dev], { worktree: api })).toThrow(
			itself
		);
		const own = refusal(/Only the lead.*one other teammate/);
		for (const [from, to] of [
			[dev, dev],
			[api, dev],
			[dev, reviewer],
			[lead, lead]
		])
			expect(() => w.agents.postMessage(from, 'Hi', [to], { worktree: 'own' })).toThrow(own);
		expect([w.all().length, sent.length, w.teamChat(lead)!.posts.length]).toEqual(count);
	});

	it('refuses a message to the sender’s original session once that is archived', () => {
		const { workspaces: w, createTeam, sent } = setup();
		const [lead, dev] = createTeam('Rooms');
		const api = w.agents.postMessage(lead, 'Build the API', [dev], { worktree: 'own' }).worktreeId!;
		const docs = w.agents.postMessage(lead, 'Write docs', [dev], { worktree: 'own' }).worktreeId!;
		w.archive(dev);
		const count = () => [w.all().length, sent.length, w.teamChat(lead)!.posts.length];
		const before = count();
		for (const session of [api, docs])
			expect(() => w.agents.postMessage(session, 'Hi', [dev])).toThrow(
				refusal(/original session is archived.*Set worktree/)
			);
		expect(count()).toEqual(before);
		w.agents.postMessage(docs, 'Hi', [dev], { worktree: api });
		expect(sent.at(-1)).toMatchObject({ workspaceId: api });
	});

	it('routes reviews of two PRs to the same reviewer in separate sessions and rejects stale drafts', () => {
		const { workspaces: w, createTeam, sent } = setup();
		const [lead, dev, reviewer] = createTeam('', ['Lead', 'Developer', 'Reviewer']);
		const api = w.agents.postMessage(lead, 'Build the API', [dev], { worktree: 'own' }).worktreeId!;
		w.record(api, { kind: 'worktree', path: '/wt/api', branch: 'api' });
		const view = teamWork(w.teamChat(lead)!, (id) => {
			const branch = id === api ? 'api' : 'rooms';
			return {
				changes: { branch, files: [], uncommitted: 0, unpushed: 0, landed: false },
				upstream: {
					repo: 'acme/demo',
					repoUrl: null,
					forge: 'github',
					branch,
					pushed: true,
					createUrl: null,
					pull: {
						number: id === api ? '42' : '41',
						title: branch,
						state: 'open',
						url: null,
						draft: false,
						base: 'main',
						checks: null,
						review: null
					}
				}
			};
		});
		expect(view.work).toMatchObject([{ id: lead }, { id: api, recipientId: dev }]);
		expect(view.pulls).toMatchObject([
			{ number: '41', worktreeId: lead, recipientId: lead },
			{ number: '42', worktreeId: api, recipientId: dev }
		]);
		for (const { number, worktreeId } of view.pulls)
			w.postToTeam(lead, 'Review #' + number, [reviewer], {
				reference: { pull: number, worktreeId, path: 'rooms.ts' },
				worktree: worktreeId
			});
		const other = w.agents.readChat(lead).members[2].sessions[1].id;
		expect(sent.at(-1)).toMatchObject({ workspaceId: other, worktreeId: api });
		expect(w.agents.readChat(other).messages.map((m) => m.text)).toEqual(['Review #42']);
		expect(w.agents.readChat(reviewer).messages.map((m) => m.text)).toEqual(['Review #41']);
		const before = sent.length;
		for (const worktree of [undefined, lead])
			expect(() =>
				w.postToTeam(lead, 'Stale', [reviewer], {
					reference: { pull: '42', worktreeId: api, path: 'rooms.ts' },
					worktree
				})
			).toThrow(refusal(/changed worktrees/));
		w.onBranch(api, 'other');
		expect(w.get(api).transcript.some((b) => b.kind === 'note')).toBe(false);
		expect(() =>
			w.postToTeam(lead, 'Stale', [reviewer], {
				reference: { worktree: api, branch: 'api', path: 'rooms.ts' }
			})
		).toThrow(refusal(/changed branches/));
		expect(sent).toHaveLength(before);
	});

	it('refuses invalid targets before creating sessions', () => {
		const { workspaces: w, createTeam, create, sent } = setup();
		const [lead, dev, reviewer] = createTeam('', ['Lead', 'Developer', 'Reviewer']);
		const other = create('unrelated');
		const send = (worktree: string, recipients = [reviewer]) =>
			w.agents.postMessage(lead, 'Check', recipients, { worktree });
		for (const target of [other, dev, 'missing'])
			expect(() => send(target)).toThrow(refusal(/Unknown team worktree/));
		expect(() => send('own', [dev, reviewer])).toThrow();
		expect(() => send('own', [])).toThrow();
		expect(() => w.agents.postMessage(dev, 'Other', [reviewer], { worktree: 'own' })).toThrow();
		expect(() =>
			w.agents.postMessage(lead, 'Other', [dev], { worktree: 'own', base: '../bad' })
		).toThrow();
		const tree = send('own', [dev]).worktreeId!;
		const before = sent.length;
		expect(() => send(tree, [reviewer, other])).toThrow();
		const release = w.hold([tree], 'moving');
		expect(() => send(tree)).toThrow(refusal(/moving/));
		release();
		expect(sent).toHaveLength(before);
		expect(w.teamChat(lead)!.posts).toHaveLength(1);
		expect(w.all()).toHaveLength(5);
		expect(() => w.agents.postMessage(tree, 'Self', [dev], { worktree: tree })).toThrow();
	});

	it('keeps handoffs in the chat but only sends their full text to the recipients', () => {
		const { workspaces: w, createTeam, sent, store, repos, dispatch } = setup();
		const [root, dev, reviewer] = createTeam('Rooms', ['Lead', 'Developer', 'Reviewer']);
		const text = 'Check all the changes in the room picker.';
		const summary = 'Review the picker';
		w.agents.postMessage(dev, text, [reviewer], { summary });
		expect(sent).toHaveLength(2);
		expect(sent[1]).toMatchObject({ workspaceId: reviewer, prompt: expect.stringContaining(text) });
		w.agents.postMessage(reviewer, 'Looks good', [dev]);
		w.agents.postMessage(dev, 'Review complete', []);
		const replay = createWorkspaces(store, repos, dispatch);
		const posts = replay.teamChat(root)!.posts;
		expect(posts[1]).toMatchObject({ author: dev, text, summary, mentions: [reviewer] });
		expect(replay.agents.readChat(root).messages).toEqual([posts[0], posts[3]]);
		expect(replay.agents.readChat(root, posts[3].seq).messages).toEqual([posts[0]]);
		expect(replay.agents.readChat(dev).messages).toEqual(posts);
		expect(replay.agents.readChat(reviewer).messages).toEqual(posts);
	});

	describe('the limit of 50 deliveries between two sessions', () => {
		const limitWith = (name: string) =>
			refusal(new RegExp(`Message limit reached with ${name}: 50 .*No message was sent`));

		it('has no total for the team, and stops only the pair that used it up', () => {
			const { workspaces: w, createTeam, store, repos, dispatch } = setup();
			const [lead, dev, reviewer] = createTeam('', ['Lead', 'Developer', 'Reviewer']);
			// both directions, posts and direct messages count together
			for (let i = 0; i < 25; i++) {
				w.agents.postMessage(lead, 'Check', [dev, dev]);
				if (i % 2) w.agents.postMessage(dev, 'Done', [lead]);
				else w.agents.send(dev, lead, 'Done');
			}
			for (let i = 0; i < 49; i++) {
				w.agents.postMessage(lead, 'Review', [reviewer]);
				w.agents.postMessage(dev, 'Review', [reviewer]);
			}
			for (const team of [w, createWorkspaces(store, repos, dispatch)]) {
				expect(() => team.agents.postMessage(lead, 'Again', [dev])).toThrow(limitWith('Developer'));
				expect(() => team.agents.postMessage(dev, 'Again', [lead])).toThrow(limitWith('Lead'));
				expect(() => team.agents.send(lead, dev, 'Again')).toThrow(limitWith('Developer'));
			}
			// a replay takes the first one's place in the store
			const replay = createWorkspaces(store, repos, dispatch);
			replay.agents.postMessage(dev, 'Published', []);
			replay.agents.postMessage(reviewer, 'Fine', [lead]);
			replay.agents.postMessage(reviewer, 'Fine', [dev]);
			expect(() => replay.agents.postMessage(reviewer, 'Again', [dev])).toThrow(
				limitWith('Developer')
			);
		});

		it('sends nothing and creates no session when one recipient of several is used up', () => {
			const { workspaces: w, createTeam, sent } = setup();
			const [lead, dev, reviewer] = createTeam('', ['Lead', 'Developer', 'Reviewer']);
			const tree = w.agents.postMessage(lead, 'Build', [dev], { worktree: 'own' }).worktreeId!;
			for (let i = 0; i < 49; i++) w.agents.postMessage(lead, 'Check', [dev], { worktree: tree });
			const before = sent.length;
			const posts = w.teamChat(lead)!.posts.length;
			expect(() => w.agents.postMessage(lead, 'Both', [reviewer, dev], { worktree: tree })).toThrow(
				limitWith('Developer')
			);
			expect(sent).toHaveLength(before);
			expect(w.teamChat(lead)!.posts).toHaveLength(posts);
			expect(w.agents.readChat(lead).members[2].sessions).toHaveLength(1);
			w.agents.postMessage(lead, 'Review', [reviewer], { worktree: tree });
		});

		it('counts the sessions of one teammate separately, including after replay', () => {
			const { workspaces: w, createTeam, store, repos, dispatch } = setup();
			const [lead, dev] = createTeam('', ['Lead', 'Developer']);
			const tree = w.agents.postMessage(lead, 'Build', [dev], { worktree: 'own' }).worktreeId!;
			for (let i = 0; i < 49; i++) w.agents.postMessage(tree, 'Progress', [lead]);
			for (const team of [w, createWorkspaces(store, repos, dispatch)]) {
				expect(() => team.agents.postMessage(tree, 'Again', [lead])).toThrow(limitWith('Lead'));
				expect(() => team.agents.postMessage(lead, 'Again', [dev], { worktree: tree })).toThrow(
					limitWith('Developer')
				);
			}
			const replay = createWorkspaces(store, repos, dispatch);
			replay.agents.postMessage(lead, 'Here', [dev]);
			replay.agents.postMessage(dev, 'Done', [lead]);
		});

		it('tells an agent in another repository to finish its turn instead', () => {
			const { workspaces: w, createTeam, repos } = setup();
			const [lead] = createTeam();
			const path = mkdtempSync(join(tmpdir(), 'geordi-repo-'));
			execFileSync('git', ['init', '-q', path]);
			const child = w.agents.start(lead, {
				repository: repos.register(path).id,
				worktree: 'own',
				prompt: 'Build'
			}).id;
			// the first prompt was one delivery
			for (let i = 0; i < 49; i++) w.agents.send(child, lead, 'Progress');
			expect(() => w.agents.send(child, lead, 'Again')).toThrow(
				refusal(/No message was sent\. Finish your turn with a final reply/)
			);
		});

		it('resets every pair of the team on each kind of input from the person', () => {
			const { workspaces, createTeam, store, repos, dispatch, sent } = setup();
			let w = workspaces;
			const [lead, dev, reviewer] = createTeam('', ['Lead', 'Developer', 'Reviewer']);
			const [other, peer] = createTeam();
			const question = (id: string) => ({
				kind: 'question' as const,
				id,
				questions: [{ question: 'Which rule?', multiSelect: false, options: [] }]
			});
			w.agents.postMessage(lead, 'Build', [dev]);
			const { input } = w.teamChat(lead)!.threads![0];
			const useUp = () => {
				const all = [
					[lead, dev],
					[dev, reviewer]
				];
				for (const [from, to] of all) {
					let left = 60;
					expect(() => {
						while (left--) w.agents.postMessage(from, 'Check', [to]);
					}).toThrow(refusal(/Message limit/));
				}
			};
			const inputs = {
				post: () => w.postToTeam(lead, 'Next task', [reviewer]),
				direct: () => w.steer(dev, 'Please finish'),
				queued: () => w.replyInThread(dev, input, 'Include mobile', { queue: true }),
				answer: () => {
					w.agents.postMessage(reviewer, 'Which rule?', [lead]);
					w.record(lead, question('choice'));
					w.answer(lead, 'choice', ['Collapse periods']);
					w.record(lead, { kind: 'answer.received', id: 'choice' });
				}
			};
			for (const reset of Object.values(inputs)) {
				useUp();
				reset();
				w.agents.postMessage(lead, 'Again', [dev]);
				w = createWorkspaces(store, repos, dispatch);
				w.agents.postMessage(dev, 'Again', [reviewer]);
			}

			const stillUsedUp = () => {
				for (let i = 0; i < 2; i++) {
					expect(() => w.agents.postMessage(lead, 'Again', [dev])).toThrow(limitWith('Developer'));
					w = createWorkspaces(store, repos, dispatch);
				}
			};
			// Starting the person's queued message is not new input.
			useUp();
			expect(w.get(dev).queue).toHaveLength(1);
			readsAll(w, sent, dev);
			w.record(dev, { kind: 'turn.completed' });
			expect(w.get(dev).queue).toHaveLength(0);
			stillUsedUp();

			// Neither is a teammate's answer, or what the person tells another team.
			readsAll(w, sent, dev);
			w.record(dev, { kind: 'turn.completed' });
			w.postToTeam(lead, 'Next task', [reviewer]);
			useUp();
			w.record(dev, question('internal'));
			w.agents.answerQuestion(lead, dev, 'internal', ['Ask me later']);
			w.postToTeam(other, 'New task', [peer]);
			stillUsedUp();
		});

		it('keeps a reset for the pairs that stay when the session it was in is purged', () => {
			const question = {
				kind: 'question' as const,
				id: 'choice',
				questions: [{ question: 'Which rule?', multiSelect: false, options: [] }]
			};
			type Team = ReturnType<typeof createWorkspaces>;
			const inputs: ((w: Team, id: string, input: number) => void)[] = [
				(w, id) => w.steer(id, 'Please finish'),
				(w, id, input) => w.replyInThread(id, input, 'Please finish', { queue: true }),
				(w, id) => {
					w.record(id, question);
					w.answer(id, question.id, ['Collapse periods']);
					w.record(id, { kind: 'answer.received', id: question.id });
				}
			];
			for (const reset of inputs) {
				const { workspaces: w, createTeam, store, repos, dispatch, sent } = setup();
				const [lead, dev, reviewer] = createTeam('', ['Lead', 'Developer', 'Reviewer']);
				w.agents.postMessage(lead, 'Review', [reviewer]);
				const { input } = w.teamChat(lead)!.threads![0];
				for (let i = 0; i < 50; i++) w.agents.postMessage(lead, 'Check', [dev]);
				reset(w, reviewer, input);
				// sent after the reset, but before the purge: these still count
				for (let i = 0; i < 20; i++) w.agents.postMessage(lead, 'Check', [dev]);
				while (w.get(reviewer).status === 'running') {
					readsAll(w, sent, reviewer);
					w.record(reviewer, { kind: 'turn.completed' });
				}
				w.removeMember(lead, reviewer, () => false);
				w.purge([reviewer]);

				const replay = createWorkspaces(store, repos, dispatch);
				for (let i = 0; i < 30; i++) replay.agents.postMessage(lead, 'Check', [dev]);
				for (const team of [replay, createWorkspaces(store, repos, dispatch)])
					expect(() => team.agents.postMessage(lead, 'Again', [dev])).toThrow(
						limitWith('Developer')
					);
			}
		});
	});

	it('archives the team together and keeps its public posts on replay', async () => {
		const { workspaces: w, createTeam, store, repos, dispatch } = setup();
		const [root, peer] = createTeam();
		w.agents.postMessage(peer, 'Published', []);
		await createArchiver({
			checkTerminals: vi.fn(),
			archiveState: async () => null,
			checkTeamWorktree: vi.fn(),
			workspaces: w,
			closeTerminals: vi.fn(),
			removeWorktree: async () => {}
		})(root, {});
		const replay = createWorkspaces(store, repos, dispatch);
		expect(replay.teamChat(root)?.members.map((m) => m.archived)).toEqual([true, true]);
		expect(replay.teamChat(root)?.posts.at(-1)?.text).toBe('Published');
		expect(() => replay.postToTeam(root, 'Again', [peer])).toThrow(refusal(/No active team chat/));
	});
	it('keeps reviews together for the person and separate for agents, including after replay', () => {
		const { workspaces: w, sent, createTeam, store, repos, dispatch } = setup();
		const [root, linus, grace] = createTeam('', ['Ada', 'Linus', 'Grace']);
		const start = sent.length;
		expect(() =>
			w.postToTeam(root, 'Mixed review', [linus, grace], {
				reference: { pull: '4050', path: 'rooms.ts' }
			})
		).toThrow(refusal(/one recipient/));
		w.postToTeam(root, 'Check names', [linus], { reference: { pull: '4050', path: 'rooms.ts' } });
		w.postToTeam(root, 'Check roles', [grace], { reference: { pull: '4042', path: 'rooms.ts' } });
		w.postToTeam(root, 'Review local edits', [], {
			reference: { worktree: root, branch: 'rooms', path: 'rooms.ts' }
		});
		expect(sent.slice(start)).toMatchObject([
			{ workspaceId: linus, prompt: 'Check names' },
			{ workspaceId: grace, prompt: 'Check roles' },
			{ workspaceId: root, prompt: 'Review local edits' }
		]);
		w.postToTeam(root, 'Directed follow-up', [linus], { reference: { pull: '4050' } });
		const replay = createWorkspaces(store, repos, dispatch);
		const posts = replay.teamChat(root)!.posts;
		expect(posts.map((p) => p.text)).toEqual([
			'Check names',
			'Check roles',
			'Review local edits',
			'Directed follow-up'
		]);
		expect(replay.agents.readChat(linus).messages).toEqual([posts[0], posts[3]]);
		expect(replay.agents.readChat(grace).messages).toEqual([posts[1]]);
		// the lead can catch up on all the person said
		expect(replay.agents.readChat(root).messages).toEqual(posts);
		expect(replay.agents.readChat(grace, posts[3].seq).messages).toEqual([posts[1]]);
	});
	it('publishes separately from private turns and only wakes explicit recipients', () => {
		const { workspaces: w, createTeam, sent, create } = setup();
		const [root, child, sibling] = createTeam('Plan', ['Ada', 'Linus', 'Grace']);
		const other = create('Separate');
		w.agents.send(root, child, 'Private task');
		w.agents.send(root, sibling, 'Private review');
		const count = sent.length;
		w.agents.postMessage(child, '@Ada a public note', []);
		w.record(child, { kind: 'turn.started' });
		w.record(child, { kind: 'turn.completed' });
		expect(sent).toHaveLength(count);
		expect(w.agents.readChat(sibling).messages.map((post) => post.text)).toEqual([
			'Plan',
			'@Ada a public note'
		]);
		expect(() => w.agents.postMessage(child, 'Oops', [root, other])).toThrow();
		expect(() => w.agents.postMessage(child, 'Oops', [child])).toThrow();
		expect(w.teamChat(root)?.posts).toHaveLength(2);
		w.agents.postMessage(child, 'Review', [sibling, sibling]);
		expect(sent).toHaveLength(count + 1);
		expect(sent.at(-1)).toMatchObject({
			workspaceId: sibling,
			prompt: expect.stringContaining('Review')
		});
		w.postToTeam(root, 'Follow up', []);
		expect(sent.at(-1)).toMatchObject({ workspaceId: root, prompt: 'Follow up' });
		expect(w.agents.readChat(root).members.map((m) => m.name)).toEqual(['Ada', 'Linus', 'Grace']);
	});
});

it('attaches local changes to the open pull only while its branch matches', () => {
	const { workspaces: w, repo } = setup();
	const root = w.create({ repoId: repo.id, teamChat: true, agent: 'claude', prompt: 'Start' });
	const team = w.teamChat(root)!;
	const changes = {
		branch: 'rooms',
		files: [{ path: 'rooms.ts', status: 'modified' as const, added: 7, removed: 2 }],
		uncommitted: 1,
		uncommittedFiles: [{ path: 'rooms.ts', status: 'modified' as const, added: 3, removed: 1 }],
		unpushed: 0,
		landed: false
	};
	const upstream = {
		repo: 'acme/demo',
		repoUrl: null,
		forge: 'github',
		branch: 'rooms',
		pushed: true,
		createUrl: null,
		pull: {
			number: '42',
			title: 'Private rooms',
			body: 'Allow optional room names.',
			stats: { files: 2, additions: 35, deletions: 6 },
			url: null,
			state: 'open' as const,
			draft: true,
			base: 'main',
			checks: null,
			review: null
		}
	};
	const read = () => teamWork(team, () => ({ changes, upstream }));
	expect(read().pullDetails['42']).toEqual({ ...upstream.pull, branch: upstream.branch });
	expect(teamWork(team, () => ({ changes, upstream: null })).work).toMatchObject([
		{ title: 'rooms.ts', added: 7, removed: 2, pull: null }
	]);
	expect(read().work).toMatchObject([{ pull: '42', uncommitted: 1 }]);
	const onlyEdits = teamWork(team, () => ({
		changes: { ...changes, unmerged: false },
		upstream
	})).work[0];
	expect(onlyEdits).toMatchObject({ uncommitted: 1, files: 1, added: 7, removed: 2 });
	expect(read().pulls).toMatchObject([
		{
			number: '42',
			draft: true,
			recipientId: root,
			stats: { files: 2, additions: 35, deletions: 6 }
		}
	]);
	const outgoing = {
		commits: 1,
		files: [
			{
				path: 'rooms.ts',
				status: 'modified' as const,
				added: 5,
				removed: 4,
				blobs: { old: 'a', new: 'b' }
			},
			{
				path: 'icon.png',
				status: 'added' as const,
				added: null,
				removed: null,
				blobs: { old: null, new: 'c' }
			}
		]
	};
	const mixed = { ...changes, outgoing, unpushed: 1 };
	expect(teamWork(team, () => ({ changes: mixed, upstream })).work).toMatchObject([
		{
			unpushed: 1,
			uncommitted: 1,
			files: 1,
			added: 7,
			removed: 2
		}
	]);
	// A commit can fully revert the published PR and leave the branch diff empty.
	const reverted = { ...mixed, files: [], uncommitted: 0 };
	expect(teamWork(team, () => ({ changes: reverted, upstream })).work).toMatchObject([
		{ pull: '42', unpushed: 1 }
	]);
	expect(
		teamWork(team, () => ({ changes: { ...mixed, unpushed: null }, upstream: null })).work
	).toMatchObject([{ pull: null, unpushed: 1 }]);
	changes.unpushed = 0;
	const files = changes.files;
	changes.files = [];
	expect(read().work).toMatchObject([{ pull: '42', uncommitted: 1 }]);
	changes.files = files;
	changes.uncommitted = 0;
	changes.unpushed = 1;
	expect(read().work).toMatchObject([{ pull: '42' }]);
	changes.unpushed = 0;
	expect(read().work).toMatchObject([
		{ id: root, branch: 'rooms', pull: '42', uncommitted: 0, unpushed: 0 }
	]);
	changes.files = [];
	expect(read().work).toMatchObject([{ id: root, pull: '42', files: 0 }]);
	expect(teamWork(team, () => ({ changes, upstream: null })).work).toEqual([]);
	changes.files = files;
	changes.branch = 'permissions';
	expect(read().work).toMatchObject([{ pull: null }]);
	expect(read().pulls[0].recipientId).toBeUndefined();
});

it('moves activity off a merged pull as soon as the checkout changes branch', () => {
	const { workspaces: w, createTeam } = setup();
	const [root] = createTeam('Start', ['Ada']);
	w.record(root, { kind: 'worktree', path: '/wt/rooms', branch: 'local-rooms' });
	const pull = {
		number: '42',
		title: 'Private rooms',
		state: 'merged' as const,
		draft: false,
		base: 'main',
		checks: null,
		review: null,
		url: null
	};
	const upstream = {
		repo: 'acme/demo',
		repoUrl: null,
		forge: 'github',
		localBranch: 'local-rooms',
		branch: 'rooms',
		pushed: true,
		createUrl: null,
		pull
	};
	const clean = { branch: 'local-rooms', files: [], uncommitted: 0, unpushed: 0, landed: false };
	const read = (changes: Changes | null) =>
		teamWork(w.teamChat(root)!, () => ({ changes, upstream }));
	// A squash merge can leave a branch diff even with no local changes.
	const merged = read({
		...clean,
		files: [{ path: 'rooms.ts', status: 'modified', added: 1, removed: 0 }]
	});
	expect(merged.work).toEqual([]);
	const linked = (chat: Parameters<typeof teamRoster>[0]) =>
		teamRoster(chat).checkouts.map((c) => c.linked?.number);
	expect(linked(merged)).toEqual(['42']);
	expect(read({ ...clean, uncommitted: 1 }).work).toMatchObject([{ id: root, pull: null }]);
	expect(read({ ...clean, unpushed: 1 }).work).toMatchObject([{ id: root, pull: null }]);

	w.onBranch(root, 'api');
	const switched = { ...clean, branch: 'api', branches: ['rooms'] };
	// The forge still reports the old PR until the next upstream refresh.
	expect(read(null).pulls[0].worktreeId).toBeUndefined();
	expect(read(switched).pulls[0].worktreeId).toBeUndefined();
	const refreshed = teamWork(w.teamChat(root)!, () => ({
		changes: switched,
		upstream: {
			...upstream,
			localBranch: 'api',
			branch: 'api',
			pull: null,
			others: [{ ...pull, branch: 'rooms' }]
		}
	}));
	for (const chat of [read(switched), refreshed]) {
		expect(linked(chat)).toEqual([undefined]);
		expect(teamRoster(chat).history).toMatchObject([{ number: '42' }]);
	}
	w.onBranch(root, 'local-rooms');
	expect(linked(read(clean))).toEqual(['42']);
});

it('keeps a delegated checkout, its PR and its owner in the originating team across replay', () => {
	const { workspaces: w, store, repos, createTeam, dispatch, sent } = setup();
	const [lead] = createTeam('Build');
	const path = mkdtempSync(join(tmpdir(), 'geordi-repo-'));
	execFileSync('git', ['init', '-q', path]);
	const other = repos.register(path).id;
	const child = w.agents.start(lead, {
		worktree: 'own',
		prompt: 'Update the client',
		repository: other
	}).id;
	expect(w.teamRoot(child)).toBe(lead);
	expect(w.agents.inTeam(child)).toBe(false);
	expect(sent.at(-1)).toMatchObject({
		type: 'agent.message',
		workspaceId: child,
		offerPresets: true
	});
	const reviewer = w.agents.start(child, { worktree: 'shared', prompt: 'Review' }).id;
	expect(w.teamRoot(reviewer)).toBe(lead);
	expect(w.agents.inTeam(reviewer)).toBe(false);
	w.record(reviewer, { kind: 'turn.completed' });
	w.record(child, { kind: 'text', text: 'Ready to review' });
	w.record(child, { kind: 'turn.completed' });
	expect(sent.at(-1)).toMatchObject({
		workspaceId: lead,
		prompt: expect.stringContaining('Ready to review')
	});
	w.record(lead, { kind: 'text', text: 'See #42 and https://github.com/acme/client/pull/42' });
	w.record(lead, { kind: 'turn.completed' });
	const replay = createWorkspaces(store, repos, dispatch);
	const view = teamWork(replay.teamChat(lead)!, (id) => {
		const name = id === lead ? 'server' : 'client';
		return {
			changes: { branch: 'topic', uncommitted: 0, unpushed: 0, landed: false, files: [] },
			upstream: {
				repo: 'acme/' + name,
				repoUrl: 'https://github.com/acme/' + name,
				forge: 'github',
				branch: 'topic',
				pushed: true,
				createUrl: null,
				pull: {
					number: '42',
					title: name,
					state: 'open',
					draft: false,
					base: 'main',
					checks: null,
					review: null,
					url: null
				}
			}
		};
	});
	expect(view.handoffs?.map((h) => h.text)).toEqual(['Update the client', 'Review']);
	expect(view.pulls).toMatchObject([
		{ number: '42', title: 'server', worktreeId: lead, recipientId: lead },
		{ number: '42', title: 'client', repoId: other, worktreeId: child, recipientId: child }
	]);
	expect(view.pullDetails['42']?.title).toBe('server');
	expect(view.pullDetails[other + '#42']?.title).toBe('client');
	expect(view.pulls.map((p) => p.linkedUrl)).toEqual([
		undefined,
		'https://github.com/acme/client/pull/42'
	]);
	replay.postToTeam(lead, 'Fix CI', [child], {
		worktree: child,
		reference: { pull: '42', repoId: other, worktreeId: child }
	});
	expect(sent.at(-1)).toMatchObject({ workspaceId: child, prompt: 'Fix CI' });
});

it('finds only the whole link of a message that was cut off in the middle of it', () => {
	const { workspaces: w, createTeam } = setup();
	const [root] = createTeam('Start');
	const said = (text: string) => w.record(root, { kind: 'text', id: 'm1', text });
	said('See https://github.com/acme/demo/pull/4');
	said('See https://github.com/acme/demo/pull/42');
	expect(w.teamChat(root)!.replyCandidates).toEqual(['See https://github.com/acme/demo/pull/42']);
	said('See the pull request.');
	expect(w.teamChat(root)!.replyCandidates).toEqual([]);
	// another message that says the same keeps its link
	const link = 'See https://github.com/acme/demo/pull/4';
	w.record(root, { kind: 'text', id: 'm2', text: link });
	said(link);
	said(link + '2');
	expect(w.teamChat(root)!.replyCandidates).toEqual([link, link + '2']);
});

it('keeps linked pull requests from other checkouts alongside live team work', () => {
	const { workspaces: w, createTeam } = setup();
	const [root, reviewer] = createTeam('Start');
	const tree = w.agents.postMessage(root, 'Review', [reviewer], { worktree: 'own' }).worktreeId!;
	w.agents.postMessage(
		root,
		'See https://github.com/acme/demo/pull/42 and [#43](https://github.com/acme/demo/pull/43). Also https://github.com/other/demo/pull/44',
		[]
	);
	w.record(root, {
		kind: 'text',
		text: 'Ready to review in #42. See https://github.com/acme/demo/pull/43: details.'
	});
	w.record(root, { kind: 'turn.completed' });
	const pull = {
		number: '42',
		title: 'Review me',
		url: null,
		state: 'open' as const,
		draft: false,
		base: 'main',
		checks: null,
		review: null
	};
	const view = teamWork(w.teamChat(root)!, (id) => ({
		changes: null,
		upstream: {
			repo: 'acme/demo',
			repoUrl: 'https://github.com/acme/demo',
			forge: 'github',
			branch: 'topic',
			pushed: true,
			createUrl: null,
			pull: id === tree ? pull : null
		}
	}));
	expect(view).not.toHaveProperty('replyCandidates');
	expect(JSON.stringify(view)).not.toContain('Ready to review in #42.');
	const { transcript } = w.get(root);
	expect(view).not.toHaveProperty('replyLinks');
	expect(teamConversation(root, transcript, view).blocks.at(-1)).toMatchObject({
		kind: 'agent',
		parts: [{ kind: 'text', text: expect.stringContaining('Ready to review in #42.') }]
	});
	// #43 is only mentioned: it gets no row.
	expect(view.pulls.map((p) => p.linkedUrl)).toEqual(['https://github.com/acme/demo/pull/42']);
	expect(view.pulls).toMatchObject([
		{
			number: '42',
			title: 'Review me',
			state: 'open',
			draft: false,
			review: null,
			recipientId: reviewer
		}
	]);
});

it('keeps earlier PRs while the forge is asked about a new branch, and makes no card from a report alone', () => {
	const { workspaces: w, createTeam } = setup();
	const [root, reviewer] = createTeam('Start');
	const tree = w.agents.postMessage(root, 'Review', [reviewer], { worktree: 'own' }).worktreeId!;
	const url = 'https://github.com/acme/demo';
	w.agents.postMessage(reviewer, 'Opened', [], {
		createdPulls: [url + '/pull/41', url + '/pull/42']
	});
	const merged = {
		number: '41',
		title: 'Rooms',
		url: null,
		state: 'merged' as const,
		draft: false,
		base: 'main',
		checks: null,
		review: null,
		branch: 'rooms'
	};
	const upstream = {
		repo: 'acme/demo',
		repoUrl: url,
		forge: 'github',
		branch: 'main',
		pushed: true,
		createUrl: null,
		pull: null
	};
	const read = (other: Standing | null) =>
		teamWork(w.teamChat(root)!, (id) => (id === tree ? other : { changes: null, upstream })).pulls;
	// On a new branch, before the forge has answered about it.
	// #42 was reported, but is on no branch a team worktree is or was on.
	const known = [{ number: '41', title: 'Rooms', state: 'merged' }];
	expect(read({ changes: null, upstream: null, earlier: [merged] })).toMatchObject(known);
	expect(read({ changes: null, upstream: { ...upstream, others: [merged] } })).toMatchObject(known);
	expect(read({ changes: null, upstream: { ...upstream, others: [merged] } })).toHaveLength(1);
	// After a restart nothing is known until the forge answers. The rows then take
	// the order in which the team shared them.
	const open = { ...merged, number: '42', title: 'Topics', state: 'open' as const };
	expect(read(null)).toEqual([]);
	const answered = read({ changes: null, upstream: { ...upstream, pull: open, others: [merged] } });
	expect(answered.map((p) => [p.number, p.title])).toEqual([
		['41', 'Rooms'],
		['42', 'Topics']
	]);
});

it('routes PR discussions by current and earlier branches without agent posts', () => {
	const { workspaces: w, createTeam, legacyMember } = setup();
	const [root] = createTeam('Start', ['Ada']);
	const first = legacyMember(root, 'Rooms');
	const second = legacyMember(root, 'API');
	const chat = w.teamChat(root)!;
	const pull = {
		number: '42',
		title: 'Private rooms',
		url: null,
		state: 'open' as const,
		draft: false,
		base: 'main',
		checks: null,
		review: null
	};
	const shared = {
		repo: 'acme/demo',
		repoUrl: null,
		forge: 'github',
		pushed: true,
		createUrl: null
	};
	const clean = { files: [], uncommitted: 0, unpushed: 0, landed: false };
	const onBranch = {
		changes: { ...clean, branch: 'local-rooms' },
		upstream: { ...shared, localBranch: 'local-rooms', branch: 'rooms', pull }
	};
	const previous = {
		changes: { ...clean, branch: 'api', branches: ['rooms'] },
		upstream: { ...shared, branch: 'api', pull: null, others: [{ ...pull, branch: 'rooms' }] }
	};
	const read = (byId: Record<string, typeof onBranch | typeof previous>) =>
		teamWork(chat, (id) => byId[id]).pulls;
	const linked = teamWork(chat, (id) =>
		id === first
			? {
					...previous,
					changes: {
						...clean,
						branch: 'api',
						extraBranches: ['rooms'],
						extraWorktrees: [{ path: '.context/rooms', branch: 'rooms' }]
					}
				}
			: {
					...onBranch,
					upstream: null,
					changes: {
						...onBranch.changes,
						extraWorktrees: [{ path: '.context/rooms', branch: 'docs' }]
					}
				}
	);
	// Paths are relative to the checkout that reports them, so two can be the same.
	expect(linked.extraWorktrees).toEqual(
		expect.arrayContaining([
			{ owner: first, path: '.context/rooms', branch: 'rooms', pull: '42' },
			{ owner: second, path: '.context/rooms', branch: 'docs' }
		])
	);
	expect(linked.pulls[0].number).toBe('42');
	expect(linked.pulls[0].recipientId).toBeUndefined();
	expect(linked.pulls[0].worktreeId).toBeUndefined();
	expect(linked.work).toHaveLength(0);
	expect(read({ [first]: previous })).toMatchObject([{ number: '42', recipientId: first }]);
	expect(read({ [first]: previous, [second]: onBranch })).toMatchObject([
		{ number: '42', recipientId: second }
	]);
	expect(read({ [first]: onBranch, [second]: previous })[0].recipientId).toBe(first);
	expect(read({ [first]: previous, [second]: previous })[0].recipientId).toBeUndefined();
	expect(
		read({ [root]: previous, [first]: onBranch, [second]: onBranch })[0].recipientId
	).toBeUndefined();
	chat.members.find((m) => m.id === first)!.archived = true;
	expect(read({ [first]: onBranch, [second]: previous })[0].recipientId).toBe(second);
});

it('uses creation reports for teammates sharing a branch or when branch ownership is unclear', () => {
	const { workspaces: w, createTeam, store, repos, dispatch } = setup();
	const [root, teammate, author] = createTeam('Start', ['Ada', 'Linus', 'Grace']);
	const session = w.agents.postMessage(root, 'Other branch', [author], {
		worktree: 'own'
	}).worktreeId!;
	const url = 'https://github.com/acme/demo';
	const linked = url + '/pull/43';
	const opened = url + '/pull/42';
	const other = url + '/pull/44';
	const view = (source: typeof w) =>
		teamWork(source.teamChat(root)!, (id) =>
			id === root
				? {
						changes: null,
						upstream: {
							repo: 'acme/demo',
							repoUrl: url,
							forge: 'github',
							branch: 'rooms',
							pushed: true,
							createUrl: null,
							pull: {
								number: '42',
								title: 'Private rooms',
								url: opened,
								state: 'open',
								draft: false,
								base: 'main',
								checks: null,
								review: null
							}
						}
					}
				: null
		);
	const read = (source: typeof w) => view(source).pulls;
	w.agents.postMessage(root, 'Review ' + opened + ' and ' + linked, []);
	expect(read(w).map((p) => p.number)).toEqual(['42']);
	expect(read(w)[0].recipientId).toBe(root);
	w.agents.postMessage(teammate, 'I opened it', [], { createdPulls: [opened] });
	expect(read(w)[0].recipientId).toBe(teammate);
	w.agents.postMessage(session, 'Opened ' + opened + ' and ' + other, [], {
		createdPulls: [opened, other, 'https://github.com/other/demo/pull/43']
	});
	w.agents.postMessage(root, 'Reviewed ' + other, []);
	w.agents.postMessage(session, 'Opened a follow-up', [], {
		createdPulls: [url + '/pull/45', other + '/files#diff']
	});
	const replay = createWorkspaces(store, repos, dispatch);
	// Two reports no longer name one creator. What has not been looked up yet has no row.
	expect(read(replay).map((p) => [p.number, p.recipientId])).toEqual([['42', root]]);
	expect(view(replay).unavailablePulls).toEqual([
		{ number: '43', url: 'https://github.com/other/demo/pull/43' }
	]);
});

it('lists reported pull requests once they are looked up, and says which could not be', () => {
	const { workspaces: w, createTeam, store, repos, dispatch } = setup();
	const [root, teammate] = createTeam('Start', ['Ada', 'Linus']);
	const address = 'https://github.com/acme/demo';
	const link = (number: number) => `${address}/pull/${number}`;
	const foreign = 'https://github.com/other/demo/pull/43';
	w.agents.postMessage(teammate, 'Opened', [], {
		createdPulls: [...[41, 42, 43, 44, 45].map(link), foreign]
	});
	w.archiveWork(root, '44');
	const pull = (number: string, state: string, more = {}) => ({
		number,
		title: 'Pull ' + number,
		body: 'A long text',
		url: link(Number(number)),
		state,
		draft: false,
		base: 'main',
		checks: null,
		review: null,
		...more
	});
	const read = (known?: Parameters<typeof teamWork>[2], source = w) => {
		const { pulls, pullDetails, unavailablePulls } = teamWork(
			source.teamChat(root)!,
			() => null,
			known
		);
		return {
			pulls: pulls.map((p) => [p.number, p.state, p.recipientId, p.archived]),
			unavailable: unavailablePulls?.map((p) => p.url),
			pullDetails
		};
	};
	// After a restart, before anyone could be asked where the repository is: neither ours nor not.
	const nothing = { pulls: [], unavailable: undefined, pullDetails: {} };
	expect(read(undefined, createWorkspaces(store, repos, dispatch))).toEqual(nothing);
	// The address is known. Only what is elsewhere can be said to be out of reach.
	expect(read({ address })).toEqual({ ...nothing, unavailable: [foreign] });

	const reported = {
		[link(41)]: pull('41', 'open', { branch: 'rooms' }),
		[link(42)]: pull('42', 'merged'),
		[link(43)]: null,
		[link(44)]: pull('44', 'closed')
	};
	// The foreign #43 is never mistaken for the team's own.
	const known = read({ address: 'https://github.com/Acme/Demo', reported });
	expect(known.pulls).toEqual([
		['41', 'open', teammate, undefined],
		['42', 'merged', teammate, undefined],
		['44', 'closed', teammate, true]
	]);
	expect(known.unavailable).toEqual([link(43), foreign]);
	expect(known.pullDetails['41']).toMatchObject({ branch: 'rooms', base: 'main' });
	expect(known.pullDetails['41']).not.toHaveProperty('body');
	// One dismissed is back once reopened, and no row while it cannot be read.
	const dismissed = (it: unknown) => read({ address, reported: { [link(44)]: it } });
	expect(dismissed(pull('44', 'open')).pulls).toEqual([['44', 'open', teammate, undefined]]);
	expect(dismissed(null)).toEqual({ ...nothing, unavailable: [foreign] });
});

it('names the pull requests reported to active teams, and where they may be', () => {
	const { workspaces: w, createTeam } = setup();
	const [root, teammate] = createTeam('Start', ['Ada', 'Linus']);
	expect(w.pullReports()).toEqual([]);
	const urls = [1, 2].map((n) => 'https://github.com/acme/demo/pull/' + n);
	w.agents.postMessage(teammate, 'One', [], { createdPulls: [urls[0]] });
	w.agents.postMessage(root, 'Two', [], { createdPulls: urls });
	const { repoId } = w.summary(root);
	expect(w.pullReports()).toEqual([{ team: root, repoIds: [repoId], urls }]);
	for (const id of [teammate, root]) {
		if (w.summary(id).status === 'running') w.record(id, { kind: 'turn.completed' });
		w.archive(id, 'person');
	}
	expect(w.pullReports()).toEqual([]);
});

it('starts a model picked instead of the team on its own, without a role', () => {
	const { workspaces: w, repo, sent } = setup();
	const roles = [{ name: 'lead', label: 'Ada', agent: 'claude' as const, description: 'Leads' }];
	const id = w.create({
		repoId: repo.id,
		teamChat: true,
		roster: rosterFor(roles, { name: '', agent: 'claude' })!,
		agent: 'claude',
		settings: { model: 'sonnet', effort: 'medium' },
		prompt: 'Fix the typo'
	});
	expect(w.agents.readChat(id).members.map((m) => m.id)).toEqual([id]);
	expect(w.list(repo.id).map((one) => one.id)).toEqual([id]);
	expect(w.summary(id).preset).toBeUndefined();
	expect(sent).toHaveLength(1);
	expect(sent[0]).toMatchObject({
		workspaceId: id,
		settings: { model: 'sonnet', effort: 'medium' },
		lead: true
	});
	expect('preset' in sent[0]).toBe(false);
});

it('seats repository roles before the first turn and starts only the selected lead', () => {
	const { workspaces: w, repo, sent } = setup();
	const roster = [
		{
			name: 'review',
			label: 'Pip',
			agent: 'claude' as const,
			model: 'sonnet',
			description: 'Review changes',
			instructions: 'Only review'
		},
		{
			name: 'web',
			label: 'Atlas',
			agent: 'codex' as const,
			description: 'Build the site',
			model: 'gpt-5',
			effort: 'high'
		}
	];
	const id = w.create({
		repoId: repo.id,
		teamChat: true,
		roster,
		preset: roster[1],
		agent: 'codex',
		base: 'topic',
		settings: { permissionMode: 'sandboxed' },
		prompt: 'Check site'
	});
	expect(sent).toHaveLength(1);
	expect(sent[0]).toMatchObject({
		workspaceId: id,
		preset: 'web',
		settings: { model: 'gpt-5', effort: 'high' },
		offerPresets: false,
		lead: true
	});
	const { members } = w.agents.readChat(id);
	expect(members).toMatchObject([
		{ name: 'Atlas', status: 'running' },
		{ name: 'Pip', role: 'review', description: 'Review changes', status: 'idle' }
	]);
	const pip = members[1].id;
	expect(w.summary(pip)).toMatchObject({
		base: 'topic',
		worktreeId: id,
		preset: { name: 'review', label: 'Pip' }
	});
	w.postToTeam(id, 'Check links', [pip]);
	expect(sent[1]).toMatchObject({
		workspaceId: pip,
		worktreeId: id,
		base: 'topic',
		agent: 'claude',
		preset: 'review',
		settings: { model: 'sonnet', permissionMode: 'sandboxed' }
	});
	// only the lead is told how the team works
	expect('lead' in sent[1]).toBe(false);
	const chat = w.teamChat(id)!;
	expect(chat.members[0]).toMatchObject({
		preset: 'web',
		model: 'gpt-5',
		effort: 'high',
		permissionMode: 'sandboxed'
	});
	expect(chat.members[1]).toMatchObject({ preset: 'review', permissionMode: 'sandboxed' });
	expect(chat.members[1].effort).toBeUndefined();
	// Browsers read them from the repository's file.
	expect(JSON.stringify(chat)).not.toContain('Only review');
	expect(chat.posts.map((p) => p.text)).toEqual(['Check site', 'Check links']);
	w.record(pip, { kind: 'turn.completed' });
	expect(w.agents.readChat(id).messages).toEqual(chat.posts);
	expect(w.agents.readChat(pip).messages).toEqual(chat.posts);
});

describe('legacy workspace presentation', () => {
	it('keeps the original session, role, queue and transcript across replay without granting team access', () => {
		const { workspaces: w, repo, sent, store, repos, dispatch } = setup();
		const id = w.create({
			repoId: repo.id,
			agent: 'claude',
			preset: { name: 'review', label: 'Reviewer' },
			prompt: 'Check this'
		});
		w.send(id, 'Afterwards');
		const before = sent.length;
		for (const domain of [w, createWorkspaces(store, repos, dispatch)]) {
			expect(domain.workspaceChat(id)).toMatchObject({
				legacy: true,
				posts: [],
				members: [{ id, name: 'Reviewer', worktreeId: id, status: 'running' }]
			});
			expect(domain.teamChat(id)).toBeNull();
			expect(domain.teamRoot(id)).toBeUndefined();
			expect(domain.get(id).queue).toEqual(['Afterwards']);
			expect(domain.get(id).transcript).toMatchObject([{ kind: 'user', text: 'Check this' }]);
			expect(() => domain.agents.readChat(id)).toThrow();
		}
		expect(sent).toHaveLength(before);
	});
	it('reserves classic names when a sibling conversation is archived', () => {
		const { workspaces: w, create, store, repos, dispatch } = setup();
		const root = create('');
		const first = w.join(root);
		const next = w.join(root);
		const before = w.workspaceChat(root)!.members.map((m) => m.name);
		w.archive(first);
		const replay = createWorkspaces(store, repos, dispatch);
		for (const domain of [w, replay]) {
			expect(domain.workspaceChat(root)?.members).toMatchObject([
				{ id: root, name: before[0] },
				{ id: next, name: before[2] }
			]);
		}
		replay.restore(first);
		expect(replay.workspaceChat(root)?.members.map((m) => m.name)).toEqual(before);
	});
	it('groups only active conversations in the same checkout and keeps replies independent', () => {
		const { workspaces: w, create, repo } = setup();
		const root = create('');
		const aide = w.join(root);
		const parent = create('');
		const child = w.agents.start(parent, { worktree: 'own', prompt: 'Help' }).id;
		const external = w.create({ repoId: repo.id, agent: 'claude', prompt: '' }, 'external:client');
		const archived = create('');
		w.archive(archived);
		expect(w.workspaceChat(root)?.members.map((m) => m.id)).toEqual([root, aide]);
		w.send(aide, 'Only here');
		expect(w.get(root).transcript).toEqual([]);
		expect(w.get(aide).transcript).toMatchObject([{ kind: 'user', text: 'Only here' }]);
		expect(w.teamChat(root)).toBeNull();
		for (const id of [parent, child, external])
			expect(w.workspaceChat(id)?.members.map((m) => m.id)).toEqual([id]);
		for (const id of [aide, archived]) expect(w.workspaceChat(id)).toBeNull();
		w.restore(archived);
		expect(w.workspaceChat(archived)?.legacy).toBe(true);
	});
});
