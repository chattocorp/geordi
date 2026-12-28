import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { describe, expect, it, vi } from 'vitest';
import { createArchiver } from './archive.ts';
import { EventStore, type GeordiEvent } from './events/index.ts';
import { createRepos } from './repos.ts';
import { createWorkspaces } from './workspaces.ts';

function repositoryPath() {
	const repoPath = mkdtempSync(join(tmpdir(), 'geordi-repo-'));
	execFileSync('git', ['init', '-q', repoPath]);
	return repoPath;
}

function setup() {
	const store = new EventStore<GeordiEvent>(':memory:');
	const repos = createRepos(store);
	const stops: string[] = [];
	/** What agents were told: they read it all before a turn ends. */
	const told: { id: string; deliveryId?: string }[] = [];
	const workspaces = createWorkspaces(store, repos, (message) => {
		if (message.type === 'agent.message')
			told.push({ id: message.workspaceId, deliveryId: message.deliveryId });
		if (message.type === 'agent.stop') stops.push(message.workspaceId);
		return true;
	});
	const repo = repos.register(repositoryPath());

	/** Worktrees a daemon was asked to remove, and ones it refuses to (they have work in them). */
	const removed: string[] = [];
	const dirty = new Set<string>();
	const versions = new Map<string, string>();
	const closed: string[] = [];
	/** The worktrees whose teardown script was to run. */
	const tornDown: string[] = [];
	const archive = createArchiver({
		checkTerminals: vi.fn(),
		checkTeamWorktree: vi.fn(),
		archiveState: async ({ worktreeId }) => versions.get(worktreeId) ?? null,
		workspaces,
		closeTerminals: (id) => closed.push(id),
		removeWorktree: async ({ worktreeId }, discard, teardown) => {
			if (dirty.has(worktreeId) && !discard)
				throw new Error('The worktree has uncommitted or untracked files.');
			removed.push(worktreeId);
			if (teardown) tornDown.push(worktreeId);
		}
	});

	/** Ends turns until the agent is idle: a parent is woken by what its agents report. */
	const finish = (id: string) => {
		while (workspaces.get(id).status === 'running') {
			for (const message of [...told])
				if (message.id === id && message.deliveryId)
					workspaces.record(id, { kind: 'message.received', id: message.deliveryId });
			workspaces.record(id, { kind: 'turn.completed' });
		}
	};
	/** A workspace whose agent has a worktree and is idle. */
	const settle = (id: string) => {
		workspaces.record(id, { kind: 'worktree', path: `/wt/${id}`, branch: `geordi/${id}` });
		finish(id);
		return id;
	};
	const lead = settle(workspaces.create({ repoId: repo.id, agent: 'claude', prompt: 'Lead' }));
	const start = (parent: string, worktree: 'own' | 'shared', prompt: string) => {
		workspaces.send(parent, 'Delegate'); // only a working agent can start others
		const { id } = workspaces.agents.start(parent, { worktree, prompt });
		settle(id);
		finish(parent);
		return id;
	};
	return {
		stops,
		finish,
		workspaces,
		repos,
		store,
		repo,
		archive,
		removed,
		dirty,
		versions,
		closed,
		tornDown,
		lead,
		start
	};
}

/** Matches the error a refused request throws, by its message. */
const refusal = (message: RegExp) =>
	expect.objectContaining({
		body: expect.objectContaining({ message: expect.stringMatching(message) })
	});

describe('archiving', () => {
	it('takes the workspaces an agent started along with it', async () => {
		const { workspaces, repo, archive, removed, closed, lead, start } = setup();
		const child = start(lead, 'own', 'Build');
		const grandchild = start(child, 'own', 'Build a part');
		const reviewer = start(lead, 'shared', 'Review');
		const other = workspaces.create({ repoId: repo.id, agent: 'claude', prompt: 'Unrelated' });

		await archive(lead, {});

		expect(workspaces.list(repo.id).map((workspace) => workspace.id)).toEqual([other]);
		expect([...closed].sort()).toEqual([lead, child, grandchild, reviewer].sort());
		// each worktree once: the lead's only after the reviewer sharing it was archived
		expect([...removed].sort()).toEqual([lead, child, grandchild].sort());
		expect(removed.indexOf(grandchild)).toBeLessThan(removed.indexOf(child));
	});

	it('archives nothing while it or anything archived with it is locked (FDR-015)', async () => {
		const { workspaces, archive, removed, closed, lead, start } = setup();
		const child = start(lead, 'own', 'Build');
		workspaces.lock(child, true);

		await expect(archive(lead, {})).rejects.toEqual(refusal(/“Build” is locked/));
		await expect(archive(child, {})).rejects.toEqual(refusal(/locked/));
		expect(removed).toEqual([]);
		expect(closed).toEqual([]);
		expect(workspaces.get(lead).archivedAt).toBeNull();

		workspaces.lock(child, false);
		await archive(lead, {});
		expect(workspaces.get(child).archivedAt).not.toBeNull();
		expect(() => workspaces.lock(child, true)).toThrow();
	});

	it('locks the workspace an agent works alongside in, not the agent itself', () => {
		const { workspaces, lead, start } = setup();
		const reviewer = start(lead, 'shared', 'Review');
		expect(() => workspaces.lock(reviewer, true)).toThrow();
		expect(workspaces.get(reviewer).locked).toBe(false);
	});

	it('cannot lock a workspace while it is being archived', async () => {
		const { workspaces, lead } = setup();
		const removing = Promise.withResolvers<void>();
		const archive = createArchiver({
			checkTerminals: vi.fn(),
			checkTeamWorktree: vi.fn(),
			archiveState: async () => null,
			workspaces,
			closeTerminals: () => {},
			removeWorktree: () => removing.promise
		});
		const archiving = archive(lead, {});
		expect(() => workspaces.lock(lead, true)).toThrow();
		removing.resolve();
		await archiving;
		expect(workspaces.get(lead).archivedAt).not.toBeNull();
		expect(workspaces.get(lead).locked).toBe(false);
	});

	it('archives the whole tree across repositories, reviewers with their worktrees (FDR-016)', async () => {
		const { workspaces, repos, store, archive, lead, start, finish, removed, closed } = setup();
		const local = start(lead, 'own', 'Local work');
		const other = repos.register(repositoryPath());
		const { id: child } = workspaces.agents.start(local, {
			repository: other.id,
			worktree: 'own',
			prompt: 'Client'
		});
		const { id: reviewer } = workspaces.agents.start(lead, {
			workspace: child,
			worktree: 'own',
			prompt: 'Review'
		});
		const { id: back } = workspaces.agents.start(child, {
			repository: workspaces.get(lead).repoId!,
			worktree: 'own',
			prompt: 'Check compatibility'
		});
		const { id: backReviewer } = workspaces.agents.start(lead, {
			workspace: back,
			worktree: 'shared',
			prompt: 'Review compatibility'
		});
		const family = [local, child, reviewer, back, backReviewer];
		const confirmed = [lead, ...family];
		await expect(archive(lead, {}, null, false, confirmed)).rejects.toEqual(
			refusal(/Stop the agent/)
		);
		while ([lead, ...family].some((id) => workspaces.get(id).status === 'running'))
			for (const id of [lead, ...family]) finish(id);
		await expect(archive(lead, {}, null, false, [lead, local, child])).rejects.toMatchObject({
			status: 428
		});
		expect(closed).toEqual([]);
		expect(removed).toEqual([]);
		await archive(lead, {}, null, false, confirmed);
		const order = (id: string) => closed.indexOf(id);
		for (const id of [lead, ...family]) expect(order(id)).toBeGreaterThanOrEqual(0);
		expect(order(reviewer)).toBeLessThan(order(child));
		expect(order(backReviewer)).toBeLessThan(order(back));
		expect(order(back)).toBeLessThan(order(child));
		expect(order(child)).toBeLessThan(order(local));
		expect(removed).not.toContain(reviewer);
		const replay = createWorkspaces(store, repos, () => true);
		for (const id of [lead, ...family]) expect(replay.get(id).archivedAt).not.toBeNull();
	});

	it('tears down only what a person archives: an agent archiving leaves that to the person', async () => {
		const { archive, tornDown, lead, start } = setup();
		const child = start(lead, 'own', 'Build');
		const other = start(lead, 'own', 'Build more');
		await archive(child, {}, lead);
		expect(tornDown).toEqual([]);
		await archive(other, {});
		expect(tornDown).toEqual([other]);
	});

	it('leaves a shared worktree alone while a workspace that stays still works in it', async () => {
		const { workspaces, archive, removed, lead, start } = setup();
		const reviewer = start(lead, 'shared', 'Review');
		await archive(reviewer, {});
		expect(removed).toEqual([]);
		expect(workspaces.get(lead).archivedAt).toBeNull();
	});

	it('archives a shared agent with its parent when both work in the same checkout', async () => {
		const { workspaces, archive, removed, closed, lead, start } = setup();
		const parent = start(lead, 'shared', 'Pair');
		const child = start(parent, 'shared', 'Check tests');

		await archive(parent, {});
		expect(closed).toEqual([child, parent]);
		expect(removed).toEqual([]);
		expect(workspaces.get(lead).archivedAt).toBeNull();
	});

	it('archives nothing while any of them is still working', async () => {
		const { workspaces, repo, archive, lead, start } = setup();
		const child = start(lead, 'own', 'Build');
		workspaces.send(child, 'More');

		await expect(archive(lead, {})).rejects.toEqual(refusal(/Stop the agent in “Build”/));
		expect(workspaces.list(repo.id)).toHaveLength(2);
	});

	it('waits for every confirmed stop before archiving and keeps queued work from starting', async () => {
		const { workspaces, archive, lead, start, stops, closed } = setup();
		const child = start(lead, 'shared', 'Review');
		workspaces.send(lead, 'Continue');
		workspaces.send(child, 'Continue');
		workspaces.send(child, 'Later');
		await expect(archive(lead, {}, 'agent', true)).rejects.toEqual(refusal(/Stop the agent/));
		expect(stops).toEqual([]);
		const done = archive(lead, {}, null, true);
		await vi.waitFor(() => expect(stops).toEqual([child, lead]));
		workspaces.record(child, { kind: 'turn.completed' });
		expect(workspaces.get(child).status).toBe('idle');
		expect(closed).toEqual([]);
		workspaces.record(lead, { kind: 'turn.failed', error: 'Stopped' });
		await done;
		expect(closed).toEqual([child, lead]);
	});

	it('releases the workspace for retry if an agent does not stop', async () => {
		const { workspaces, archive, lead, closed, removed } = setup();
		workspaces.send(lead, 'Continue');
		vi.useFakeTimers();
		try {
			const failed = expect(archive(lead, {}, null, true)).rejects.toEqual(
				refusal(/still running/)
			);
			await vi.advanceTimersByTimeAsync(30_000);
			await failed;
			expect(closed).toEqual([]);
			expect(removed).toEqual([]);
			workspaces.record(lead, { kind: 'turn.failed', error: 'Stopped' });
			await archive(lead, {});
			expect(closed).toEqual([lead]);
		} finally {
			vi.useRealTimers();
		}
	});

	it('stops at work that would be lost, says where, and carries on when told to discard', async () => {
		const { workspaces, repo, archive, dirty, lead, start } = setup();
		const child = start(lead, 'own', 'Build');
		dirty.add(child);

		await expect(archive(lead, {})).rejects.toEqual(refusal(/“Build”: .*uncommitted/));
		expect(workspaces.list(repo.id)).toHaveLength(2);

		await archive(lead, { [child]: 'approved' });
		expect(workspaces.list(repo.id)).toEqual([]);
	});

	it.each(['same worktree', 'clean sibling'])(
		'refuses the whole archive after a write in the %s',
		async (target) => {
			const { archive, versions, removed, closed, start, lead, workspaces } = setup();
			const sibling = start(lead, 'own', 'Clean');
			const reviewed = start(lead, 'own', 'Dirty');
			const discard = { [reviewed]: 'first' };
			versions.set(reviewed, 'first');
			versions.set(target === 'clean sibling' ? sibling : reviewed, 'second');
			await expect(archive(lead, discard)).rejects.toMatchObject({ status: 412 });
			expect(removed).toEqual([]);
			expect(closed).toEqual([]);
			for (const id of [lead, reviewed, sibling])
				expect(workspaces.summary(id).archivedAt).toBeNull();
			await archive(lead, Object.fromEntries(versions));
			expect(removed.sort()).toEqual([lead, sibling, reviewed].sort());
		}
	);

	it('leaves the shells alone when it is refused', async () => {
		const { archive, dirty, closed, lead } = setup();
		dirty.add(lead);
		await expect(archive(lead, {})).rejects.toMatchObject({ status: 422 });
		expect(closed).toEqual([]);
	});

	it('lets nothing start in a workspace while its worktree is being removed', async () => {
		const { workspaces, lead } = setup();
		let sending: unknown;
		const archive = createArchiver({
			checkTerminals: vi.fn(),
			checkTeamWorktree: vi.fn(),
			archiveState: async () => null,
			workspaces,
			closeTerminals: () => {},
			// while the daemon is at it, someone says something
			removeWorktree: async () => {
				try {
					workspaces.send(lead, 'One more thing');
				} catch (refused) {
					sending = refused;
				}
			}
		});

		await archive(lead, {});
		expect(sending).toEqual(refusal(/being archived/));
		expect(workspaces.get(lead)).toMatchObject({ status: 'idle', queue: [] });
		expect(workspaces.get(lead).archivedAt).not.toBeNull();
	});
});
