import { createImages } from './images.ts';
import { createLive } from './live.ts';
import { views } from './views.ts';
import { createStandings } from './standings.ts';
import { join } from 'node:path';
import { error } from '@sveltejs/kit';
import {
	NO_WORKTREE,
	REMOVE_TIMEOUT_MS,
	UPSTREAM_TICK_MS,
	type RepoIcon,
	type WorktreeRef
} from '@geordi/protocol';
import {
	GEORDI_AGENT_MAX_CHILDREN,
	GEORDI_AGENT_MAX_DEPTH,
	GEORDI_ALLOWED_HOSTS,
	GEORDI_DAEMON_PORT,
	GEORDI_DATA_DIR,
	GEORDI_LIVE_PORT
} from '$app/env/private';
import { archiveConcerns, type Standing } from '../archiving.ts';
import { createArchiver } from './archive.ts';
import { store } from './events/index.ts';
import { loadSecret } from './secret.ts';
import { createHub, daemonAdmission } from './daemons.ts';
import { createJobs } from './jobs.ts';
import { createLimits } from './limits.ts';
import { lazy } from './lazy.ts';
import { createRepos } from './repos.ts';
import { createRepositoryHomes } from './repository-home.ts';
import { repositoryOverview, warmLists, warmMilestones, warmThreads } from '@geordi/upstream';
import { createTerminals } from './terminals.ts';
import { webUrl } from '../url.ts';
import { createWatchers } from './watchers.ts';
import { createWorkflows } from './workflows.ts';
import { createWorkspaces } from './workspaces.ts';

/** The forge's services, wired together. Everything is created on first use. */

export const images = lazy(() => createImages(store()));
export const repos = lazy(() => createRepos(store()));
export const workspaces = lazy(() =>
	createWorkspaces(store(), repos(), (message) => hub().send(message), {
		limits: { depth: GEORDI_AGENT_MAX_DEPTH, children: GEORDI_AGENT_MAX_CHILDREN },
		secret: loadSecret(join(GEORDI_DATA_DIR, 'agent-api-secret')),
		workflow: (id) => workflows().brief(id)
	})
);
export const terminals = lazy(() =>
	createTerminals(
		(message) => hub().send(message),
		(terminalId) => hub().request({ kind: 'scrollback', terminalId }),
		(id) => workspaces().ref(id)
	)
);

const reason = (error: unknown) => (error instanceof Error ? error.message : String(error));

/**
 * Asks a daemon what a worktree has changed, and notes the branch it says the worktree is on,
 * which its agent may have renamed: that is what the worktree comes back from.
 */
const changesOf = (ref: WorktreeRef) =>
	hub()
		.request({ kind: 'changes', ...ref })
		.then((changes) => {
			workspaces().onBranch(ref.worktreeId, changes.branch);
			return changes;
		});

function upstreamOf(ref: WorktreeRef, fresh = false) {
	return hub()
		.request({
			kind: 'upstream',
			includeChecks: watchers().isWatched(ref.worktreeId),
			fresh,
			...ref
		})
		.then((upstream) => {
			if (!upstream) return null;
			const { pull } = upstream;
			return {
				...upstream,
				repoUrl: webUrl(upstream.repoUrl),
				createUrl: webUrl(upstream.createUrl),
				pull: pull && {
					...pull,
					url: webUrl(pull.url),
					checks: pull.checks && {
						...pull.checks,
						url: webUrl(pull.checks.url),
						items: pull.checks.items?.map((item) => ({
							...item,
							url: webUrl(item.url) ?? undefined
						}))
					}
				}
			};
		});
}

/**
 * How every worktree in use stands (see `createStandings`): asked about in the background,
 * the stalest first, for as long as the forge runs.
 */
export const standings = lazy(() => {
	const standings = createStandings({
		worktrees: () => [
			...new Set([
				...workspaces()
					.all()
					.filter((workspace) => workspace.worktree)
					.map((workspace) => workspace.worktreeId),
				...watchers().ids()
			])
		],
		loadLocal: (id) =>
			Promise.resolve()
				.then(() => changesOf(workspaces().ref(id)))
				.then(
					(changes) => ({ changes, unavailable: null, missing: false }),
					(error) => {
						const unavailable = reason(error);
						return { changes: null, unavailable, missing: unavailable === NO_WORKTREE };
					}
				),
		loadUpstream: async (id, fresh) => upstreamOf(workspaces().ref(id), fresh),
		busy: (id) =>
			workspaces()
				.sharing(id)
				.some((workspace) => workspace.status === 'running'),
		open: (id) => watchers().isWatched(id),
		watch: (ids) =>
			hub().send({
				type: 'watch',
				scope: 'background',
				worktrees: ids.flatMap((id) => {
					try {
						return [workspaces().ref(id)];
					} catch {
						return [];
					}
				})
			}),
		// Not while no daemon is there to ask, nor for a worktree that is yet to be made:
		// neither is a problem with the forge.
		warn: (id, problem) => {
			if (hub().connected().length && problem !== NO_WORKTREE)
				console.warn(`[upstream] could not ask about worktree ${id}: ${problem}`);
		}
	});
	setInterval(() => void standings.tick(), UPSTREAM_TICK_MS).unref();
	// not from in here: what it asks (`watchers`) asks for this in turn
	setImmediate(() => void standings.tick());
	return standings;
});

/**
 * Has a daemon make sure a workspace's worktree is there, and notes where it is: for a
 * workspace that has had no turn to make one in, or whose worktree went missing.
 */
export async function prepareWorktree(id: string) {
	const domain = workspaces();
	const workspace = domain.summary(id);
	if (workspace.archivedAt) error(409, 'This workspace is archived');
	const ref = domain.ref(id);
	domain.refuseHeld(ref.worktreeId);
	const { path, branch } = await hub().request({ kind: 'prepareWorktree', ...ref }, 90_000);
	domain.record(id, { kind: 'worktree', path, branch });
	void standings().look(ref.worktreeId);
}

/**
 * Has a workspace carry on with new work (FDR-001): a daemon fetches and moves its worktree
 * to a new branch off where work in the repository starts; the conversation goes on, and
 * its agent hears of it with its next message.
 */
export async function continueWorkspace(id: string, actor: string | null = null) {
	const workspace = workspaces().summary(id);
	if (workspace.archivedAt) error(409, 'This workspace is archived');
	if (!workspace.worktree) error(409, 'This workspace has no worktree yet');
	// everyone in that directory is moved along: none of them may be in the middle of something
	const sharing = workspaces().sharing(id);
	const busy = sharing.find((other) => other.status === 'running');
	if (busy) error(409, `Stop the agent in “${busy.title}” first`);

	// nobody in it is given anything to do until it is on its new branch, and told so
	const release = workspaces().hold(
		[workspace.worktreeId, ...sharing.map((other) => other.id)],
		'moving to a new branch'
	);
	try {
		let branch;
		try {
			({ branch } = await hub().request(
				{ kind: 'continueWorktree', ...workspaces().ref(id) },
				90_000
			));
		} catch (cause) {
			error(422, cause instanceof Error ? cause.message : String(cause));
		}
		workspaces().continued(id, branch, actor);
	} finally {
		release();
	}
	void standings().look(workspace.worktreeId, { fresh: true, announce: true });
}

/**
 * The branches a new worktree in a repository may start from, as a daemon finds them: the
 * most recently committed to first, and the one work starts from unless another is named.
 */
export function branchesOf(repoPath: string) {
	return hub()
		.request({ kind: 'branches', repoPath })
		.catch((cause) => error(502, cause instanceof Error ? cause.message : String(cause)));
}

/**
 * Measures a workspace's work against another branch from now on (FDR-001), one there is:
 * `base`, or where work in the repository starts where that is `null` (or names that one).
 * The branch itself stays where it is. A pull request's target still comes first.
 */
export async function changeBase(id: string, base: string | null, actor: string | null = null) {
	const ref = workspaces().ref(id);
	if (base !== null) {
		const { start, branches } = await branchesOf(ref.repoPath);
		if (base === start) base = null;
		else if (!branches.includes(base)) error(404, `There is no branch ${base}`);
	}
	workspaces().setBase(id, base, actor);
	void standings().look(ref.worktreeId);
}

/**
 * Brings the latest of the branch a workspace's work is based on into it (FDR-003). Where
 * there is nothing to decide (no agent at work in it, local edits can be preserved, no conflicts),
 * the daemon does it with git, at once. Otherwise the agent is asked to, with `prompt`.
 */
export async function updateWorkspace(id: string, prompt: string) {
	const idle = workspaces()
		.sharing(id)
		.every((other) => other.status !== 'running');
	if (idle)
		try {
			const ref = workspaces().ref(id);
			if (await hub().request({ kind: 'updateWorktree', ...ref }, 90_000)) {
				void standings().look(ref.worktreeId);
				return;
			}
		} catch (cause) {
			// no daemon, no worktree: the agent's turn says what is wrong
			console.warn(`[update] ${cause instanceof Error ? cause.message : String(cause)}`);
		}
	workspaces().send(id, prompt, null, [], 'merge-upstream');
}

/**
 * Something happened that may show upstream, and nothing in the worktree says so: the end
 * of a turn (agents push, open pull requests, answer reviews), a merge. Looked at as of now.
 */
export function upstreamMayHaveChanged(workspaceId: string) {
	let ref: WorktreeRef;
	try {
		ref = workspaces().ref(workspaceId);
	} catch {
		// A late turn event can refer to a workspace that is gone.
		return;
	}
	return standings().look(ref.worktreeId, { fresh: true, announce: true });
}

/**
 * Workspaces' workflows (FDR-022). Created before anything a daemon says of terminals is
 * heard (see `hub`), so that no check's ending goes unrecorded.
 */
export const workflows = lazy(() => {
	const domain = createWorkflows(store(), {
		terminals: terminals(),
		scrollback: (terminalId) => hub().request({ kind: 'scrollback', terminalId }),
		send: (id, text, actor) => workspaces().send(id, text, actor),
		standing: (id) => {
			const known = standings().state(workspaces().summary(id).worktreeId);
			return (
				known && {
					changes: known.changes,
					// what the forge has not answered yet says nothing of a pull request
					upstream: known.upstreamKnown ? known.upstream : undefined,
					settled: !known.checking
				}
			);
		},
		failedAt: (id) => {
			try {
				const workspace = workspaces().summary(id);
				const failed =
					!workspace.archivedAt &&
					workspace.status === 'idle' &&
					workspace.lastTurn === 'failed' &&
					workspace.queue.length === 0;
				return failed ? (workspaces().lastTurn(id)?.at ?? workspace.updatedAt) : null;
			} catch {
				return null;
			}
		},
		idle: (id) => {
			try {
				const workspace = workspaces().summary(id);
				return (
					!workspace.archivedAt &&
					workspace.status === 'idle' &&
					workspace.lastTurn === 'completed' &&
					workspace.queue.length === 0
				);
			} catch {
				return false;
			}
		},
		ready: (id) => {
			if (workspaces().summary(id).archivedAt) error(409, 'This workspace is archived');
			workspaces().refuseHeld(id);
		},
		config: async (id) => {
			const { workflow = [], problem } = await hub().request({
				kind: 'config',
				...workspaces().ref(id)
			});
			if (problem) throw new Error(problem);
			// whether a person agreed to a command is the daemon's to know, when it runs
			return workflow.map((step) => ({
				...step,
				checks: step.checks.map((check) =>
					'run' in check
						? { run: check.run, ...(check.name && { name: check.name }) }
						: { builtin: check.builtin }
				)
			}));
		}
	});
	terminals().followEnds((terminalId, status) => void domain.ended(terminalId, status));
	// auto mode looks again when the work's standing changes: CI passing, a merge
	standings().subscribe(() => domain.standingsChanged());
	return domain;
});

/** The jobs repositories have run for their workspaces (FDR-006). */
export const jobs = lazy(() =>
	createJobs(
		terminals(),
		(request, timeoutMs) => hub().request(request, timeoutMs),
		(id) => workspaces().ref(id)
	)
);

export const watchers = lazy(() =>
	createWatchers(
		(message) => hub().send(message),
		(id) => workspaces().ref(id),
		standings(),
		(id) => {
			const ref = Promise.resolve().then(() => workspaces().ref(id));
			return {
				config: ref.then((ref) => hub().request({ kind: 'config', ...ref })).catch(() => null),
				release: ref.then((ref) => hub().request({ kind: 'release', ...ref })).catch(() => null),
				scratchpad: ref
					.then((ref) => hub().request({ kind: 'scratchpad', ...ref }))
					.catch(() => null)
			};
		}
	)
);

export const hub: () => ReturnType<typeof createHub> = lazy(() =>
	createHub(GEORDI_DAEMON_PORT, loadSecret(join(GEORDI_DATA_DIR, 'daemon-token')), {
		admit: daemonAdmission(store(), () => workspaces().hasRunningTurn()),
		onHello: (_daemonId, running, runningTerminals, ended) => {
			// turns the daemon lost are recorded as failed there: a workflow hears of them too
			const working = workspaces()
				.all()
				.filter((workspace) => isWorking(workspace.id))
				.map((workspace) => workspace.id);
			workspaces().reconcile(running);
			for (const id of working)
				if (!isWorking(id) && workspaces().summary(id).lastTurn === 'failed')
					workflows().turnFailed(id, 'The daemon lost this turn (it may have restarted)');
			void releasePurgedTurnRefs();
			for (const id of workspaces().unplaced())
				prepareWorktree(id).catch((cause) => console.warn(`[worktree] ${cause?.message ?? cause}`));
			workflows();
			terminals().reconcile(runningTerminals, ended);
			watchers().resync();
			// a daemon is there to ask: how the workspaces stand is wanted right away
			void standings().tick(true);
			// and the repositories' home pages, before anyone opens one
			void repositoryHomes().warm();
		},
		onUsage: (workspaceId, usage) => workspaces().measure(workspaceId, usage),
		onSuggestion: (workspaceId, text) => workspaces().suggest(workspaceId, text),
		onLimits: (workspaceId, known, at) =>
			limits().note(workspaces().summary(workspaceId).agent, known, at),
		onMessage: (message) => {
			if (message.type === 'workspace.event') {
				const working = isWorking(message.workspaceId);
				workspaces().record(message.workspaceId, message.event, message.cursor);
				if (message.event.kind === 'turn.completed' || message.event.kind === 'turn.failed')
					upstreamMayHaveChanged(message.workspaceId);
				// A turn that ended here, with no other begun after it (a message that was waiting):
				// not one reported twice, or late, nor one in a workspace that is archived.
				const ended = working && !isWorking(message.workspaceId);
				if (message.event.kind === 'turn.completed' && ended)
					workflows().turnEnded(
						message.workspaceId,
						workspaces().lastTurn(message.workspaceId)?.fromPerson ?? false
					);
				// one that failed by itself, not stopped by a person: auto mode carries on later
				if (message.event.kind === 'turn.failed' && message.event.error !== 'Stopped' && ended)
					workflows().turnFailed(message.workspaceId, message.event.error);
			} else if (message.type === 'terminal.output')
				terminals().output(message.terminalId, message.data, message.offset);
			else if (message.type === 'terminal.exit') terminals().exit(message.terminalId);
			else if (message.type === 'terminal.ended') {
				workflows();
				terminals().ended(message.terminalId, message.status);
			} else if (message.type === 'terminal.opened')
				terminals().opened(message.terminalId, message.run);
			else if (message.type === 'worktree.changed') standings().changed(message.worktreeId);
		}
	})
);

/** Whether a workspace's agent is at work, as far as the forge knows. */
function isWorking(id: string) {
	try {
		const workspace = workspaces().summary(id);
		return !workspace.archivedAt && workspace.status === 'running';
	} catch {
		return false; // a late report of a workspace that is gone
	}
}

/** Replay purge tombstones on reconnect, including purges made while the daemon was offline. */
export async function releasePurgedTurnRefs() {
	const purged = new Map<string, string[]>();
	for (const event of store().readStream('purges')) {
		if (event.type !== 'workspace.purged') continue;
		for (const { id, repoId } of event.data.workspaces) {
			if (!repoId) continue;
			const ids = purged.get(repoId) ?? [];
			ids.push(id);
			purged.set(repoId, ids);
		}
	}
	for (const repo of repos().list()) {
		const ids = purged.get(repo.id);
		if (ids)
			await hub()
				.request({ kind: 'releaseTurnRefs', repoPath: repo.path, workspaceIds: ids })
				.catch(() => {});
	}
}

/** The usage limits of the agents' subscriptions, as their sessions last said (`createLimits`). */
export const limits = lazy(() => createLimits());

/** Each repository's home page, from its upstream forge and its README (`createRepositoryHomes`). */
export const repositoryHomes = lazy(() =>
	createRepositoryHomes({
		repositories: () =>
			repos()
				.list()
				.map((repo) => repo.id),
		origin: (repoId) => hub().request({ kind: 'origin', repoPath: repos().get(repoId).path }),
		overview: async (remote) => {
			// the first page of each list too, so that the tabs open at once
			warmLists(remote);
			const overview = await repositoryOverview(remote);
			// and what the overview shows, so that each opens at once
			warmThreads(remote, [...overview.needsYou, ...overview.openPulls, ...overview.newIssues]);
			// and the open milestones' contents, where there are milestones
			if (overview.milestones) void warmMilestones(remote);
			return overview;
		}
	})
);

/** Check every workspace affected by the archive, including agents sharing a worktree. */
export async function concernsAboutArchiving(id: string) {
	const family = [id, ...workspaces().descendants(id)].map(workspaces().summary);
	workspaces().refuseLocked(family.map((workspace) => workspace.id));
	const previews = await Promise.all(
		family.map(async (workspace) => {
			let standing: Standing = { changes: null };
			if (workspace.worktree && workspace.worktreeId === workspace.id) {
				await standings().look(workspace.id, { fresh: true });
				const known = standings().state(workspace.id);
				if (known && !known.missing) {
					if (!known.changes) throw new Error(known.unavailable ?? 'No daemon could say');
					// where the forge cannot be asked, what was last known of the pull request
					standing = { changes: known.changes, upstream: known.upstream };
				}
			}
			const concerns = archiveConcerns(standing);
			const stopAgents = workspaces().summary(workspace.id).status === 'running';
			if (stopAgents) concerns.push('Busy agents will be stopped.');
			return {
				concerns,
				discard: !!standing.changes?.uncommitted,
				stopAgents
			};
		})
	);
	const concerns = [...new Set(previews.flatMap((preview) => preview.concerns))];
	if (concerns.length) {
		const activity = await Promise.all(
			family
				.filter((workspace) => terminals().running(workspace.id).length)
				.map((workspace) =>
					hub()
						.request({ kind: 'terminalActivity', workspaceId: workspace.id })
						.catch(() => null)
				)
		);
		if (activity.includes(true)) concerns.push('Running processes will be stopped.');
		else if (activity.includes(null))
			concerns.push('Any running terminal processes will be stopped.');
	}
	return {
		concerns,
		discard: previews.some((preview) => preview.discard),
		stopAgents: previews.some((preview) => preview.stopAgents)
	};
}

/** Archives a workspace and the workspaces its agent started; see `createArchiver`. */
export const archiveWorkspace = (
	id: string,
	discard: boolean,
	actor: string | null = null,
	stopAgents = false
) =>
	createArchiver({
		workspaces: workspaces(),
		closeTerminals: (workspaceId) => terminals().closeAll(workspaceId),
		// with the repository's teardown script first, which may take a while
		removeWorktree: async (ref, force, teardown) => {
			const { branch } = await hub().request(
				{ kind: 'removeWorktree', force, teardown, ...ref },
				REMOVE_TIMEOUT_MS
			);
			workspaces().onBranch(ref.worktreeId, branch);
		}
	})(id, discard, actor, stopAgents);

/** Remove the registration only after its worktrees have been cleaned up by the daemon. */
export async function removeRepository(id: string) {
	const domain = workspaces();
	repos().get(id);
	const members = domain.list(id, true);
	const ids = members.map((member) => member.id);
	domain.refuseLocked(ids);
	const release = domain.hold([`repo:${id}`, ...ids], 'being removed', ids);
	try {
		await domain.stopForArchive(ids);
		for (const [owner, sharing] of Map.groupBy(members, (member) => member.worktreeId)) {
			const { branch } = await hub().request(
				{
					kind: 'removeWorktree',
					...domain.ref(owner),
					force: true,
					teardown: true,
					removingRepository: true
				},
				REMOVE_TIMEOUT_MS
			);
			domain.onBranch(owner, branch);
			for (const member of sharing) {
				if (member.archivedAt) continue;
				terminals().closeAll(member.id);
				domain.archive(member.id, 'person');
			}
		}
		repos().remove(id, 'person');
	} catch (cause) {
		if (cause instanceof Error) error(422, cause.message);
		throw cause;
	} finally {
		release();
	}
}

/** How long a repository's picture is good for, found or not, before a daemon is asked again. */
const ICON_MS = 10 * 60_000;
const icons = new Map<string, { at: number; icon: Promise<RepoIcon | null | undefined> }>();

/**
 * The picture a repository has of itself, as a daemon finds it there (ADR-003: live data,
 * asked for and kept a while, never stored). `null` if it has none; `undefined` if no
 * daemon can say (none is connected yet, say), which is asked again next time.
 */
export function repoIcon(repoId: string): Promise<RepoIcon | null | undefined> {
	const known = icons.get(repoId);
	if (known && Date.now() - known.at < ICON_MS) return known.icon;
	const icon = hub()
		.request({ kind: 'repoIcon', repoPath: repos().get(repoId).path })
		.catch(() => {
			icons.delete(repoId); // nobody could say: ask again next time
			return undefined;
		});
	icons.set(repoId, { at: Date.now(), icon });
	return icon;
}

/** The port browsers connect to for what is live on their pages (see `createLive`). */
export const livePort = () => GEORDI_LIVE_PORT || GEORDI_DAEMON_PORT + 1;

/** What a page shows to be let in there: only the forge's own pages are given it. */
export const liveToken = lazy(() => loadSecret(join(GEORDI_DATA_DIR, 'live-token')));

/**
 * What is live on a page, over one WebSocket per window (see `createLive`). It listens
 * where the forge itself does: on this machine only, unless the forge was told otherwise.
 */
export const liveServer = lazy(() =>
	createLive({
		port: livePort(),
		host: process.env.HOST || '127.0.0.1',
		allowed: GEORDI_ALLOWED_HOSTS,
		token: liveToken(),
		views,
		values: (view, signal) => store().live(view.read, view.also, signal, view.affects),
		terminal: (at, listener) => terminals().attach(at, listener)
	})
);
