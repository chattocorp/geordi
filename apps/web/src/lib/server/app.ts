import { createImages } from './images.ts';
import { createLive } from './live.ts';
import { views } from './views.ts';
import { createStandings } from './standings.ts';
import { join } from 'node:path';
import { error } from '@sveltejs/kit';
import {
	CI_REFRESH_MS,
	NO_WORKTREE,
	REMOVE_TIMEOUT_MS,
	UPSTREAM_TICK_MS,
	type ForgeMessage,
	type PullCheck,
	type PullRequest,
	type RepoIcon,
	type Upstream,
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
import { archiveFamily, createArchiver } from './archive.ts';
import { openTeamPulls } from './team-standing.ts';
import { pullUrl } from './pull-url.ts';
import { store } from './events/index.ts';
import { loadSecret } from './secret.ts';
import { createHub, daemonAdmission } from './daemons.ts';
import { createJobs } from './jobs.ts';
import { createLimits } from './limits.ts';
import { createLinkedIssues } from './linked-issues.ts';
import { createPullStats } from './pull-stats.ts';
import { lazy } from './lazy.ts';
import { createRepos } from './repos.ts';
import { createRepositoryHomes } from './repository-home.ts';
import { createRepositoryLists } from './repository-lists.ts';
import {
	archiveStanding,
	branchPulls,
	branchStanding,
	issueBudget,
	itemAddress,
	knownPull,
	lookUpIssue,
	numberedPull,
	onPullsChanged,
	pollPulls,
	pullStats as readPullStats,
	repositoryList,
	repositoryOverview,
	repositoryUrl,
	settledPull,
	unknownForge,
	warmLists,
	warmMilestones,
	warmThreads
} from '@geordi/upstream';
import { createTerminals } from './terminals.ts';
import { webUrl } from '../url.ts';
import { createWatchers } from './watchers.ts';
import { createArtifactFolders } from './artifact-folders.ts';
import { createWorkspaces } from './workspaces.ts';

/** The forge's services, wired together. Everything is created on first use. */

export const images = lazy(() => createImages(store()));
export const repos = lazy(() => createRepos(store()));
export const workspaces = lazy(() =>
	createWorkspaces(store(), repos(), (message) => hub().send(message), {
		refreshAction: (id) => standings().forQueuedAction(id),
		limits: { depth: GEORDI_AGENT_MAX_DEPTH, children: GEORDI_AGENT_MAX_CHILDREN },
		secret: loadSecret(join(GEORDI_DATA_DIR, 'agent-api-secret'))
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
async function changesOf(ref: WorktreeRef, sidebar: boolean, scan?: string) {
	const [changes, unknown] = await Promise.all([
		hub().request({
			kind: sidebar ? 'sidebarChanges' : 'changes',
			scan,
			...ref,
			includePending:
				!!workspaces().teamRoot(ref.worktreeId) || workspaces().isLegacyOwner(ref.worktreeId),
			worktreeHints: workspaces().worktreeHints(ref.worktreeId)
		}),
		// without it, all the rest still stands
		hub()
			.request({ kind: 'origin', repoPath: ref.repoPath, scan })
			.then(({ url }) => (url ? unknownForge(url) : null))
			.catch(() => null)
	]);
	workspaces().onBranch(ref.worktreeId, changes.branch);
	return unknown ? { ...changes, unknownForge: unknown } : changes;
}

const webCheck = (item: PullCheck) => ({ ...item, url: webUrl(item.url) ?? undefined });

const withWebUrls = <P extends PullRequest>(pull: P): P => ({
	...pull,
	url: webUrl(pull.url),
	checks: pull.checks && { ...pull.checks, url: webUrl(pull.checks.url) }
});

/** What the daemon was told of each worktree's pull request (`worktree.pull`). */
const toldPulls = new Map<string, Extract<ForgeMessage, { type: 'worktree.pull' }>>();

/** Tells the daemon of a worktree's pull request, if it does not know: its work is compared with the target. */
function tellPull(worktreeId: string, branch: string, pull: PullRequest | null) {
	const message = {
		type: 'worktree.pull' as const,
		worktreeId,
		branch,
		pull: pull && knownPull(pull)
	};
	if (JSON.stringify(toldPulls.get(worktreeId)) === JSON.stringify(message)) return;
	toldPulls.set(worktreeId, message);
	hub().send(message);
}

/**
 * How a worktree stands upstream: the daemon says where its branch belongs there, the rest
 * is asked from here (ADR-018). With the pull requests of the other `branches` it has been
 * on (FDR-024), the newest first, for archiving to warn about.
 */
async function upstreamOf(
	ref: WorktreeRef,
	fresh: boolean,
	branches: string[],
	archive?: { known: Upstream | null },
	branchRead?: () => void
): Promise<Upstream | null> {
	const { worktreeId } = ref;
	const initial = !!branchRead && !watchers().isWatched(worktreeId);
	const branch = await hub().request({
		kind: 'upstreamBranch',
		...ref,
		scan: initial ? scanOf(worktreeId) : undefined
	});
	branchRead?.();
	if (!branch) return null;
	if (archive) {
		const { known } = archive;
		const summary = await archiveStanding(branch, branches, !!known?.pull);
		if (summary) {
			summary.repoUrl = webUrl(summary.repoUrl);
			summary.others = summary.others?.length ? summary.others.map(withWebUrls) : undefined;
			if (summary.pull) summary.pull = withWebUrls(summary.pull);
			// A preview need not discard the checks and reviews we already have.
			if (
				known &&
				known.repoUrl === summary.repoUrl &&
				known.branch === summary.branch &&
				known.pushed === summary.pushed &&
				known.pull?.number === summary.pull?.number &&
				known.pull?.state === summary.pull?.state &&
				known.pull?.draft === summary.pull?.draft &&
				known.pull?.title === summary.pull?.title
			) {
				return { ...known, checkedAt: summary.checkedAt, others: summary.others };
			}
			return summary;
		}
	}
	const [upstream, pulls] = await Promise.all([
		branchStanding(worktreeId, branch, {
			initial,
			fresh,
			includeChecks:
				watchers().isWatched(worktreeId) ||
				workspaces()
					.sharing(worktreeId)
					.some((w) => w.queuedActions?.some((q) => q?.id === 'fix-checks'))
		}),
		branchPulls(branch.remote, branches, {
			fresh,
			sidebar: !!scanOf(worktreeId) && !watchers().isWatched(worktreeId)
		})
	]);
	if (!upstream) return null;
	const { pull } = upstream;
	tellPull(worktreeId, branch.local, pull);
	const others = pulls
		.filter((other) => other.number !== pull?.number)
		.map(withWebUrls)
		.sort((a, b) => Number(b.number) - Number(a.number) || b.number.localeCompare(a.number));
	return {
		...upstream,
		repoUrl: webUrl(upstream.repoUrl),
		createUrl: webUrl(upstream.createUrl),
		pull: pull && {
			...pull,
			url: webUrl(pull.url),
			otherChecks: pull.otherChecks?.map(webCheck),
			commitChecks: pull.commitChecks?.map(webCheck),
			checks: pull.checks && {
				...pull.checks,
				url: webUrl(pull.checks.url),
				items: pull.checks.items?.map(webCheck)
			}
		},
		...(others.length && { others })
	};
}

/** Where a repository is on its forge; `null` if on none we know. */
async function repositoryAddress(repoId: string): Promise<string | null> {
	const { url, problem } = await hub().request({
		kind: 'origin',
		repoPath: repos().get(repoId).path
	});
	if (problem) throw new Error(problem);
	return url ? (webUrl(await repositoryUrl(url)) ?? null) : null;
}

/** The issues teams work on, and how they stand (`createLinkedIssues`), asked about in the background. */
export const linkedIssues = lazy(() => {
	const issues = createLinkedIssues({
		workspaces: workspaces(),
		locate: itemAddress,
		address: repositoryAddress,
		load: lookUpIssue,
		budget: issueBudget,
		warn: (problem) => console.warn(`[upstream] could not ask about issue ${problem}`)
	});
	setInterval(() => void issues.tick(), UPSTREAM_TICK_MS).unref();
	onPullsChanged(issues.pullsChanged);
	void issues.tick();
	return issues;
});

/** Only worktrees already present when the daemon connected share the initial Git reads. */
let startupScan: { id: string; worktrees: Set<string> } | undefined;
function scanOf(id: string) {
	return startupScan?.worktrees.has(id) ? startupScan.id : undefined;
}

/**
 * How every worktree in use stands (see `createStandings`): asked about in the background,
 * the stalest first, for as long as the forge runs.
 */
export const standings = lazy(() => {
	const standings = createStandings({
		connected: () => hub().connected().length > 0,
		worktrees: () => [
			...new Set([
				...workspaces()
					.all()
					.filter((workspace) => workspace.worktree)
					.map((workspace) => workspace.worktreeId),
				...watchers().ids()
			])
		],
		loadLocal: (id, sidebar = false) =>
			Promise.resolve()
				.then(() => changesOf(workspaces().ref(id), sidebar, sidebar ? scanOf(id) : undefined))
				.then(
					(changes) =>
						'hasFiles' in changes
							? { changes: null, summary: changes, unavailable: null, missing: false }
							: { changes, unavailable: null, missing: false },
					(error) => {
						const unavailable = reason(error);
						return { changes: null, unavailable, missing: unavailable === NO_WORKTREE };
					}
				),
		loadUpstream: async (id, fresh, branches, archive, branchRead) =>
			upstreamOf(workspaces().ref(id), fresh, branches, archive, branchRead),
		reports: () =>
			workspaces()
				.pullReports()
				.map(({ urls, ...team }) => ({
					...team,
					pulls: urls.flatMap((url) => pullUrl(url) ?? [])
				})),
		loadAddress: async (repoId) => {
			if (!hub().connected().length) return undefined;
			return repositoryAddress(repoId);
		},
		loadPull: async (origin, number) => {
			const { pull, refreshAfterMs } = await numberedPull(origin, number);
			return { pull: pull && withWebUrls(pull), refreshAfterMs };
		},
		busy: (id) =>
			workspaces()
				.sharing(id)
				.some((workspace) => workspace.status === 'running'),
		open: (id) => {
			const root = workspaces().teamRoot(id);
			return watchers().isWatched(id) || (!!root && watchers().isWatched(root));
		},
		watch: (ids) =>
			hub().send({
				type: 'watch',
				scope: 'background',
				worktrees: ids.flatMap((id) => {
					try {
						return [
							{ ...workspaces().ref(id), ...(workspaces().teamRoot(id) && { includeLinked: true }) }
						];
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
	onPullsChanged(standings.pullsChanged);
	setInterval(
		() => void pollPulls().catch((cause) => console.warn(`[upstream] ${reason(cause)}`)),
		CI_REFRESH_MS
	).unref();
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

/** The branch a worktree is on and its pull request, as of now: merged or closed, and the `expected` one. */
async function settledOn(ref: WorktreeRef, expected?: { branch: string; pullNumber: string }) {
	const branch = await hub().request({ kind: 'upstreamBranch', ...ref });
	if (!branch || (expected && branch.local !== expected.branch))
		throw new Error(
			expected
				? 'This checkout has changed branches. Check Outline again.'
				: 'Continue requires a merged or closed pull request on the current branch'
		);
	return { branch: branch.local, pull: await settledPull(branch, expected?.pullNumber) };
}

/**
 * Has a workspace carry on with new work (FDR-001): a daemon fetches and moves its worktree
 * to a new branch off where work in the repository starts; the conversation goes on, and
 * its agent hears of it with its next message.
 */
export async function continueWorkspace(
	id: string,
	actor: string | null = null,
	expected?: { branch: string; pullNumber: string }
) {
	const workspace = workspaces().summary(id);
	if (workspace.archivedAt) error(409, 'This workspace is archived');
	if (!workspace.worktree) error(409, 'This workspace has no worktree yet');
	if (actor !== null && (actor !== id || workspace.worktreeId !== id))
		error(409, 'Only the agent that owns this worktree can continue it');
	const sharing = workspaces().sharing(id);
	const busy = sharing.find(
		(other) =>
			other.id !== actor &&
			(other.status === 'running' || (expected && hub().background(other.id).length > 0))
	);
	if (busy) error(409, `Stop the agent in “${busy.title}” first`);

	// nobody in it is given anything to do until it is on its new branch, and told so
	const release = workspaces().hold(
		[workspace.worktreeId, ...sharing.map((other) => other.id)],
		'moving to a new branch'
	);
	try {
		let result;
		try {
			const ref = workspaces().ref(id);
			const byAgent = actor !== null;
			const settled = byAgent || expected ? await settledOn(ref, expected) : undefined;
			result = await hub().request({ kind: 'continueWorktree', ...ref, byAgent, settled }, 90_000);
		} catch (cause) {
			if (expected) void standings().look(workspace.worktreeId, { fresh: true });
			error(422, cause instanceof Error ? cause.message : String(cause));
		}
		workspaces().continued(id, result.branch, actor);
		void standings().look(workspace.worktreeId, { fresh: true, announce: true });
		return result;
	} finally {
		release();
	}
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
 * the daemon does it with git, at once. Returns false when an agent needs to take over.
 */
export async function tryUpdateWorkspace(id: string) {
	const idle = workspaces()
		.sharing(id)
		.every((other) => other.status !== 'running');
	if (!idle) return false;
	let ref: WorktreeRef;
	try {
		ref = workspaces().ref(id);
	} catch (cause) {
		console.warn(`[update] ${cause instanceof Error ? cause.message : String(cause)}`);
		return false;
	}
	// Under way, in the ribbon and the sidebar, until both show the branch as it is now.
	return hub().during(ref.worktreeId, 'merge-upstream', async () => {
		try {
			if (!(await hub().request({ kind: 'updateWorktree', ...ref }, 90_000))) return false;
		} catch (cause) {
			// no daemon, no worktree: the agent's turn says what is wrong
			console.warn(`[update] ${cause instanceof Error ? cause.message : String(cause)}`);
			return false;
		}
		await standings()
			.look(ref.worktreeId)
			.catch(() => {});
		return true;
	});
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

/** The folders of `.context` someone has open in Artifacts (FDR-029). */
export const artifactFolders = lazy(() =>
	createArtifactFolders(watchers(), async (id, folder) =>
		hub().request({ kind: 'artifacts', folder, ...workspaces().ref(id) })
	)
);

export const hub: () => ReturnType<typeof createHub> = lazy(() =>
	createHub(GEORDI_DAEMON_PORT, loadSecret(join(GEORDI_DATA_DIR, 'daemon-token')), {
		agentExecutables: () => workspaces().preferences.get().executables,
		keepAwake: () => workspaces().preferences.get().keepAwake,
		admit: daemonAdmission(store(), () => workspaces().hasRunningTurn()),
		onHello: (_daemonId, running, runningTerminals, ended, skippedSetups) => {
			workspaces().reconcile(running);
			void releasePurgedTurnRefs();
			for (const id of workspaces().unplaced())
				prepareWorktree(id).catch((cause) => console.warn(`[worktree] ${cause?.message ?? cause}`));
			terminals().reconcile(runningTerminals, ended, skippedSetups);
			watchers().resync();
			// before it is asked to compare anything: a daemon that restarted knows of none
			for (const [id, message] of toldPulls)
				if (workspaces().sharing(id).length) hub().send(message);
				else toldPulls.delete(id);
			// a daemon is there to ask: how the workspaces stand is wanted right away
			const scan = {
				id: crypto.randomUUID(),
				worktrees: new Set(
					workspaces()
						.all()
						.filter((w) => w.worktree)
						.map((w) => w.worktreeId)
				)
			};
			startupScan = scan;
			setTimeout(() => {
				if (startupScan === scan) startupScan = undefined;
			}, 15_000).unref();
			void standings().tick(true);
			// and the repositories' home pages, before anyone opens one
			void repositoryHomes().warm();
			repositoryLists().recover();
		},
		onUsage: (workspaceId, usage) => workspaces().measure(workspaceId, usage),
		onSuggestion: (workspaceId, text) => workspaces().suggest(workspaceId, text),
		onLimits: (workspaceId, known, at) =>
			limits().note(workspaces().summary(workspaceId).agent, known, at),
		onMessage: (message) => {
			if (message.type === 'workspace.event') {
				const domain = workspaces();
				const owner =
					message.event.kind === 'tool.result' && domain.worktreeOf(message.workspaceId);
				const before = owner && domain.worktreeHints(owner);
				domain.record(message.workspaceId, message.event, message.cursor);
				// A checkout elsewhere need not touch a single file we watch.
				if (owner && domain.worktreeHints(owner) !== before) void standings().look(owner);
				if (owner && message.event.kind === 'tool.result')
					standings().toolSaid(owner, message.event.output);
				if (message.event.kind === 'turn.completed' || message.event.kind === 'turn.failed')
					upstreamMayHaveChanged(message.workspaceId);
			} else if (message.type === 'terminal.output')
				terminals().output(message.terminalId, message.data, message.offset);
			else if (message.type === 'terminal.exit') terminals().exit(message.terminalId);
			else if (message.type === 'terminal.ended')
				terminals().ended(message.terminalId, message.status);
			else if (message.type === 'terminal.opened')
				terminals().opened(message.terminalId, message.run, message.skippedSetup);
			else if (message.type === 'worktree.changed') standings().changed(message.worktreeId);
		}
	})
);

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

/** The counts of pull requests their listing left out (`createPullStats`). */
export const pullStats = lazy(() =>
	createPullStats(async (repoId, number, revision) => {
		const { url, problem } = await hub().request(
			{ kind: 'origin', repoPath: repos().get(repoId).path },
			30_000
		);
		if (problem || !url) return undefined;
		return readPullStats(url, number, revision);
	})
);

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

export const repositoryLists = lazy(() =>
	createRepositoryLists(async ([id, kind, filter, search]) => {
		const { url, problem } = await hub().request(
			{ kind: 'origin', repoPath: repos().get(id).path },
			30_000
		);
		if (problem) throw new Error(problem);
		if (!url) throw new Error('This repository has no origin remote.');
		return (after, options) => repositoryList(url, kind, filter, after, search, options);
	})
);

async function checkTeamWorktree(id: string) {
	const known = await standings()
		.forTeamArchive(id)
		.catch((cause) => error(503, reason(cause)));
	const [open] = openTeamPulls(known.upstream);
	if (open) error(409, `Close or merge pull request #${open.number} before archiving.`);
	return known;
}

const archiveState = (ref: WorktreeRef) =>
	hub()
		.request({ kind: 'archiveState', ...ref })
		.catch((cause) => error(503, reason(cause)));

// The daemon distinguishes an idle prompt from a command. An unavailable
// process list needs the same confirmation as a running task.
async function terminalActivity(ids: string[]) {
	const open = ids.filter((id) => terminals().running(id).length);
	const states = await Promise.all(
		open.map((workspaceId) =>
			hub()
				.request({ kind: 'terminalActivity', workspaceId })
				.catch(() => null)
		)
	);
	return {
		active: states.includes(true),
		stopProcesses: open.filter((_, i) => states[i] !== false)
	};
}

/** Check every workspace affected by the archive, including agents sharing a worktree. */
export async function concernsAboutArchiving(id: string) {
	const { family, repositories } = archiveFamily(workspaces(), id);
	const affected =
		repositories.size > 1 ? Array.from(repositories.keys(), (id) => repos().get(id)) : undefined;
	workspaces().refuseLocked(family.map((workspace) => workspace.id));
	const previews = await Promise.all(
		family.map(async (workspace) => {
			let standing: Standing = { changes: null };
			if (workspace.worktree && workspace.worktreeId === workspace.id) {
				if (workspace.team) standing = await checkTeamWorktree(workspace.id);
				else {
					await standings().look(workspace.id, { fresh: true });
					const known = standings().state(workspace.id);
					if (known && !known.missing) {
						if (!known.changes) throw new Error(known.unavailable ?? 'No daemon could say');
						// where the forge cannot be asked, what was last known of the pull request
						standing = { changes: known.changes, upstream: known.upstream };
					}
				}
			}
			const concerns = archiveConcerns(standing);
			const stopAgents = workspaces().summary(workspace.id).status === 'running';
			if (stopAgents) concerns.push('Busy agents will be stopped.');
			return {
				concerns,
				discard: standing.changes?.uncommitted
					? await archiveState(workspaces().ref(workspace.id))
					: null,
				id: workspace.id,
				stopAgents
			};
		})
	);
	const concerns = [...new Set(previews.flatMap((preview) => preview.concerns))];
	// A running command can be the only reason to confirm a clean archive.
	const { active, stopProcesses } = await terminalActivity(family.map((w) => w.id));
	if (active) concerns.push('Running processes will be stopped.');
	else if (stopProcesses.length) concerns.push('Any running terminal processes will be stopped.');
	return {
		concerns,
		...(affected && {
			scope: affected.map((repo) => ({
				name: affected.some((other) => other.id !== repo.id && other.name === repo.name)
					? repo.path
					: repo.name,
				members: repositories.get(repo.id)!.map(({ id, title, worktreeId }) => ({
					id,
					title,
					shared: id !== worktreeId
				}))
			}))
		}),
		...(stopProcesses.length && { stopProcesses }),
		discard: Object.fromEntries(
			previews.flatMap(({ id, discard }) => (discard ? [[id, discard] as const] : []))
		),
		stopAgents: previews.some((preview) => preview.stopAgents)
	};
}

// Save the notes before deleting the only file. A retry after a lost removal reply
// must leave the saved copy alone if the directory has already gone.
async function saveArchiveNotes(ref: WorktreeRef) {
	const root = workspaces().teamRoot(ref.worktreeId);
	if (root && root !== ref.worktreeId) return;
	const snapshot = await hub().request({ kind: 'archiveScratchpad', ...ref });
	if (snapshot) workspaces().saveScratchpad(ref.worktreeId, snapshot.text);
	return snapshot?.text ?? null;
}

/** Archives a workspace and the workspaces its agent started; see `createArchiver`. */
export const archiveWorkspace = (
	id: string,
	discard: Record<string, string>,
	actor: string | null = null,
	stopAgents = false,
	stopProcesses: string[] = [],
	confirmedIds: string[] = []
) =>
	createArchiver({
		async checkTerminals(ids) {
			const pending = actor === null ? ids.filter((id) => !stopProcesses.includes(id)) : ids;
			if ((await terminalActivity(pending)).stopProcesses.length)
				error(actor === null ? 428 : 409, 'Check running terminal processes before archiving.');
		},
		archiveState,
		workspaces: workspaces(),
		checkTeamWorktree,
		closeTerminals: (workspaceId) => terminals().closeAll(workspaceId),
		// with the repository's teardown script first, which may take a while
		removeWorktree: async (ref, reviewed, teardown) => {
			const savedScratchpad = await saveArchiveNotes(ref);
			const { branch } = await hub().request(
				{ kind: 'removeWorktree', reviewed, savedScratchpad, teardown, ...ref },
				REMOVE_TIMEOUT_MS
			);
			workspaces().onBranch(ref.worktreeId, branch);
		}
	})(id, discard, actor, stopAgents, confirmedIds);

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
					savedScratchpad: await saveArchiveNotes(domain.ref(owner)),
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
