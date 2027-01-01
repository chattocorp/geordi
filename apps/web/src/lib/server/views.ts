import { gitRun } from '#lib/worktree-run.ts';
import { pendingFiles, teamWork } from './team-work.ts';
import { hasOutgoing, reviewable, teamStanding } from './team-standing.ts';
import { actionsFor, hasFiles, PUBLISHING, standingOf } from '@geordi/ui/actions';
import { error } from '@sveltejs/kit';
import { safeParse } from 'valibot';
import { outcome } from '#lib/attention.ts';
import { effectiveSnooze, withAides } from '#lib/family.ts';
import { pullRevision } from '#lib/review.ts';
import {
	hub,
	jobs,
	limits,
	linkedIssues,
	pullStats,
	repos,
	repositoryHomes,
	repositoryLists,
	standings,
	terminals,
	watchers,
	workspaces
} from './app.ts';
import { complete, withRead } from './pull-stats.ts';
import { listRequest } from './repository-lists.ts';
import type { Artifacts, SessionModel } from '@geordi/protocol';
import type { GeordiEvent } from './events/index.ts';
import {
	UNTITLED,
	type TranscriptFollower,
	type Workspace,
	type WorkspaceSummary
} from './workspaces.ts';

/**
 * What pages show that is live, each as something to read now and again whenever it may
 * have changed: after a relevant event, and when `also` says so. They reach browsers over the
 * one connection each window has (`live.ts`), by these names.
 */
export type View<T> = {
	read: () => T;
	incremental?: boolean;
	affects?: (event: GeordiEvent) => boolean;
	also?: (changed: () => void) => () => void;
};

const backgroundCount = (id: string) => hub().background(id).length;
/** Subagents still at work after the turn. A command left running is no agent's work. */
const subagentCount = (id: string) =>
	hub()
		.background(id)
		.filter((task) => task.type === 'subagent').length;

/** A listing may leave out a pull request's counts: the forge reads them itself and sends them along.
 * Not for those only reported, which can be many. */
function withStats(chat: ReturnType<typeof teamWork>, repoId: string): ReturnType<typeof teamWork> {
	return {
		...chat,
		pulls: chat.pulls.map((pull) => {
			if (pull.reported || complete(pull.stats)) return pull;
			const read = pullStats().get(pull.repoId ?? repoId, pull.number, pull.revision ?? '');
			return read ? { ...pull, stats: withRead(pull.stats, read) } : pull;
		})
	};
}

/** What the sessions of a team said they run on, by their IDs, whichever checkout they use. */
function sessionModelsOf(members: { id: string; sessionId?: string; sessions?: object[] }[]) {
	const models: Partial<Record<string, SessionModel>> = {};
	for (const member of members)
		for (const { id, sessionId = id } of (member.sessions ?? [member]) as typeof members) {
			const model = hub().sessionModel(sessionId);
			if (model) models[sessionId] = model;
		}
	return { ...(Object.keys(models).length && { sessionModels: models }) };
}

/** Regular workspaces have one checkout and can act directly on its branch. */
function workspaceStanding(workspace: WorkspaceSummary, working: boolean) {
	const row = standings().sidebar(workspace.worktreeId, true);
	const changes = row?.changes ?? null;
	const upstream = row?.upstream ?? null;
	const state = {
		changes,
		upstream,
		failed: workspace.lastTurn === 'failed',
		interrupted: workspace.interrupted,
		child: !!workspace.parentId,
		locked: workspace.locked
	};
	const pull = upstream?.pull;
	return {
		standing: standingOf(state),
		actions: actionsFor(state).filter((action) => !working || !PUBLISHING.includes(action.id)),
		branch: workspace.worktree?.branch ?? null,
		pull:
			pull && pull.state !== 'unknown'
				? {
						number: pull.number,
						url: pull.url,
						title: pull.title,
						state: pull.state,
						branch: upstream.branch,
						base: pull.base,
						...(pull.mergedAt && { mergedAt: pull.mergedAt })
					}
				: null
	};
}

/**
 * Everything that every page needs. What the sidebar shows: repositories, and the
 * workspaces that stand for themselves (newest first). An agent working in another
 * workspace's directory is part of that one: it makes it `working`, and what it started
 * counts as started there. `outcome` is how all of their work came to rest, `null` while
 * any of it goes on (FDR-008).
 */
export const navigation = () => {
	let changed: (() => void) | undefined;
	let wakeTimer: ReturnType<typeof setTimeout> | undefined;
	return {
		read: () => {
			const all = workspaces().all();
			const positions = workspaces().sidebarPositions();
			const now = Date.now();
			let nextWake = Infinity;
			const harnesses = hub().harnesses();
			const byId = new Map(all.map((workspace) => [workspace.id, workspace]));
			const operations = new Map(
				Array.from(hub().operations(), ({ worktreeId, action }) => [worktreeId, action])
			);
			const rowOf = (w: WorkspaceSummary) => w.team?.root ?? w.worktreeId;
			const listed = withAides(all, rowOf).map(({ workspace, aides }) => {
				const { id, title, repoId, parentId, status } = workspace;
				const sidebarPosition = positions?.get(id);
				const members = [workspace, ...aides];
				const busy = members.filter(
					(w) => w.status === 'running' || (w.team && subagentCount(w.id) > 0)
				);
				const { rest, failed } = outcome(members);
				// Not one waiting for the person's answer, or for a daemon to take its message.
				const atWork = busy.filter((w) => !w.asking && !(w.pendingDelivery && !harnesses));
				const working = atWork.length > 0;
				// Its result wakes the agent: not the end of the work yet, though nobody is at it.
				const unfinished =
					busy.length > 0 || members.some((w) => w.team && backgroundCount(w.id) > 0);
				const waiting = busy.length > 0 && !harnesses && busy.every((w) => w.pendingDelivery);
				const trees = workspace.team ? members.filter((w) => w.worktreeId === w.id) : [workspace];
				const activeAction =
					trees.map((tree) => operations.get(tree.worktreeId)).find(Boolean) ??
					atWork.find((member) => member.activeAction)?.activeAction;
				const states = trees.map((tree) => standings().sidebar(tree.worktreeId));
				const team =
					workspace.team &&
					teamStanding(
						trees.map((tree, i) => {
							const state = states[i];
							return state && tree.repoId !== workspace.repoId
								? { ...state, repoId: tree.repoId }
								: state;
						}),
						members.some((m) => m.locked),
						rest
					);
				const reviewTree =
					!unfinished && (rest === 'completed' || rest === null) && !team?.teamOpenPulls
						? trees.find((_, i) => reviewable(states[i]))?.id
						: undefined;
				const parent = parentId && byId.get(parentId);
				const parentRow = parent ? rowOf(parent) : null;
				const snoozedUntil = effectiveSnooze(byId, id, now);
				if (typeof snoozedUntil === 'number') nextWake = Math.min(nextWake, snoozedUntil);
				return {
					id,
					title,
					repoId,
					// one whose parent is gone stands for itself
					parentId: parentRow === id ? null : parentRow,
					...(workspace.agentStarted && parentId && byId.has(parentId) && { delegated: true }),
					...(sidebarPosition !== undefined && { sidebarPosition }),
					status,
					working,
					...(unfinished && { unfinished: true }),
					...(activeAction && { activeAction }),
					...(waiting && { waiting: true }),
					outcome: unfinished && rest === 'completed' ? null : rest,
					...(states.some((state) => !state || state.awaiting) && {
						awaitingStanding: true as const
					}),
					...(reviewTree && { reviewTree }),
					...(failed && { failedSession: failed.id }),
					...(team?.attentionPull && { attentionPull: team.attentionPull }),
					...(team && { teamOpenPulls: team.teamOpenPulls }),
					...(team
						? {
								standing: team.standing,
								pull: team.pull,
								branch: team.pull?.branch ?? null,
								// Archive would end the command the agent still waits for.
								actions: unfinished || activeAction ? [] : team.actions
							}
						: workspaceStanding(workspace, busy.length > 0)),
					// for the pages of the issues it works on, also those of another repository (FDR-031)
					...(workspace.linkedIssues?.length && {
						issues: workspace.linkedIssues.map(({ repoId, number }) => ({ repoId, number }))
					}),
					// put aside for later, by itself or with what started it
					...(snoozedUntil !== null && { snoozedUntil }),
					// kept from archiving until a person unlocks it (FDR-015)
					...(workspace.locked && { locked: true }),
					// when anything last happened in it, also in the agents working alongside
					updatedAt: members.map((member) => member.updatedAt).reduce((a, b) => (a > b ? a : b))
				};
			});
			// A deadline can change the list without a workspace event.
			clearTimeout(wakeTimer);
			if (changed && Number.isFinite(nextWake))
				wakeTimer = setTimeout(changed, Math.min(2 ** 31 - 1, nextWake - Date.now()));
			return {
				repos: repos()
					.list()
					.map((repo) => {
						const own = listed.filter((workspace) => workspace.repoId === repo.id);
						return {
							...repo,
							workspaceCount: own.length,
							working: own.filter((workspace) => workspace.working).length
						};
					}),
				workspaces: listed,
				referencePulls: standings().referencePulls(all),
				access: workspaces().access.list(),
				preferences: workspaces().preferences.get(),
				/**
				 * What each agent can be asked to run: its models and their effort levels, as the
				 * connected daemon reports them. `null` while no daemon is connected.
				 */
				activeAgents: all.filter((w) => w.status === 'running').map((w) => w.agent),
				harnesses
			};
		},
		also: (notify) => {
			changed = notify;
			const stops = [
				standings().subscribe(notify),
				hub().subscribe(notify),
				hub().followOperations(notify),
				hub().followSession((source) => {
					if (workspaces().teamRoot(source)) notify();
				})
			];
			return () => {
				changed = undefined;
				clearTimeout(wakeTimer);
				stops.forEach((stop) => stop());
			};
		}
	} satisfies View<unknown>;
};

/**
 * One workspace with its conversation.
 *
 * While someone has this open, a daemon watches the workspace's files, and `git` is how
 * its changes and its pull request stand: loaded here once for everyone looking, and again
 * whenever something changes. `null` until first loaded.
 * `terminals` names the workspace's terminals whose shells are running.
 */
export const workspace = (id: string) => {
	const transcripts = new Map<string, TranscriptFollower>();
	const readTranscript = (id: string) => {
		let follower = transcripts.get(id);
		if (!follower) {
			follower = workspaces().followTranscript(id);
			transcripts.set(id, follower);
		}
		return follower.read();
	};
	let owner = id;
	let root = id;
	let notify: (() => void) | undefined;
	let unwatch: (() => void) | undefined;
	let ancestors = new Set<string>();
	let supervisorSources = new Set<string>();
	return {
		incremental: true,
		affects(event) {
			if (
				event.type === 'workspace.restored' &&
				(event.data.id === root || workspaces().worktreeOf(event.data.id) === id)
			)
				return true;
			if (
				(event.type === 'workspace.created' || event.type === 'workspace.restored') &&
				workspaces().parentOf(event.data.id) === id
			)
				return true;
			if (event.type === 'workspace.created' && event.data.worktreeId === id) return true;
			// An archived aide can still contribute to the workspace total.
			if (event.type === 'workspace.purged') return true;
			if (!event.stream.startsWith('workspace:') || !('id' in event.data)) return false;
			const source = event.data.id;
			if (source === id || transcripts.has(source)) return true;
			// A shared session may already be open when its owner finishes archiving.
			if (source === root && event.type === 'workspace.archived') return true;
			if (workspaces().teamRoot(source) === id) return true;
			if (
				supervisorSources.has(source) &&
				(event.type === 'workspace.archived' ||
					event.type === 'workspace.restored' ||
					event.type === 'workspace.titled')
			)
				return true;
			if (tokenUsageSource(event) && workspaces().worktreeOf(source) === id) return true;
			if (
				event.type === 'workspace.questionForwarded' ||
				event.type === 'workspace.answered' ||
				event.type === 'workspace.archived' ||
				event.type === 'workspace.titled' ||
				(event.type === 'workspace.output' &&
					['turn.completed', 'turn.failed', 'question.closed'].includes(event.data.event.kind))
			) {
				const parent = workspaces().parentOf(source);
				if (parent && (parent === id || transcripts.has(parent))) return true;
			}
			if (event.type === 'workspace.titled' && ancestors.has(source)) return true;
			if (
				source === owner &&
				(event.type === 'workspace.continued' ||
					event.type === 'workspace.switched' ||
					event.type === 'workspace.based')
			)
				return true;
			return (
				event.type === 'workspace.output' &&
				event.data.event.kind === 'worktree' &&
				workspaces().worktreeOf(source) === owner
			);
		},
		read: () => {
			const workspace = workspaces().summary(id);
			const chat = workspaces().workspaceChat(id, hub().background);
			owner = workspace.worktreeId;
			root = workspace.team?.root ?? owner;
			// Archived conversations can outlive the local repository. Start following Git
			// only once the conversation is active and has a worktree to show again.
			if (workspace.archivedAt) {
				unwatch?.();
				unwatch = undefined;
			} else if (notify && !unwatch) {
				unwatch = watchers().watch(owner, notify);
				// The Outline also shows files from the team's other active checkouts.
				if (chat) {
					const trees = new Set(
						chat.members
							.flatMap((m) => m.sessions ?? [m])
							.filter((m) => !m.archived)
							.map((m) => m.worktreeId)
					);
					for (const tree of trees)
						if (tree !== owner && !watchers().isWatched(tree) && !standings().state(tree)?.changes)
							void standings().look(tree);
				}
			}
			const parents = workspaces().ancestors(id);
			ancestors = new Set(parents.map((parent) => parent.id));
			supervisorSources = new Set();
			function supervisorOf(conversation: Pick<Workspace, 'agentStarted' | 'parentId'>) {
				const { parentId } = conversation;
				if (!conversation.agentStarted || !parentId) return null;
				supervisorSources.add(parentId);
				const parent = workspaces().brief(parentId);
				if (!parent || parent.archivedAt) return null;
				supervisorSources.add(parent.worktreeId);
				const owner = workspaces().brief(parent.worktreeId);
				return {
					id: parentId,
					title: parent.title,
					viewId: owner?.archivedAt === null ? parent.worktreeId : parentId
				};
			}
			// the agents working in this workspace's directory are part of it: shown in it, as
			// conversations beside its own, and not among what it started
			const aides = workspaces()
				.sharing(id)
				.filter((other) => other.id !== id && workspace.worktreeId === id);
			for (const [other, follower] of transcripts) {
				if (other !== id && !aides.some((aide) => aide.id === other)) {
					follower.close();
					transcripts.delete(other);
				}
			}
			return {
				...workspace,
				...(workspace.archivedAt && { archivedScratchpad: workspaces().archivedScratchpad(id) }),
				// The owner can be restored while this session is already open.
				...(!workspace.archivedAt &&
					root !== id &&
					workspaces().brief(root)?.archivedAt === null && { activeChatId: root }),
				...(chat && {
					chat: {
						...withStats(teamWork(chat, standings()), workspace.repoId),
						...(chat.issues && { issues: chat.issues.map(linkedIssues().describe) }),
						...sessionModelsOf(chat.members)
					}
				}),
				supervisor: supervisorOf(workspace),
				workspaceTokenUsage: workspaces().workspaceTokenUsage(id),
				forwardedQuestions: workspaces().forwardedQuestions(id),
				background: hub().background(id),
				sessionModel: hub().sessionModel(id),
				transcript: readTranscript(id),
				// who but the person may have written in its conversation: the agents above it
				senders: Object.fromEntries(parents.map(({ id, title }) => [id, title])),
				// Each aide has its own snapshot and subsequent edits.
				aides: aides.map((aide) => ({
					...aide,
					supervisor: supervisorOf(aide),
					forwardedQuestions: workspaces().forwardedQuestions(aide.id),
					background: hub().background(aide.id),
					sessionModel: hub().sessionModel(aide.id),
					transcript: readTranscript(aide.id),
					title: aide.title === UNTITLED ? 'New conversation' : aide.title
				})),
				git: watchers().state(workspace.worktreeId),
				...runState(id)
			};
		},
		also: (changed) => {
			const relevant = (source: string) => {
				if (source === id || transcripts.has(source)) changed();
			};
			// A classic owner can be restored while this subscription stays open.
			const isRoot = (workspaces().teamRoot(id) ?? workspaces().worktreeOf(id)) === id;
			const stopStandings = isRoot
				? standings().subscribe((source) => {
						if (source === id || workspaces().teamRoot(source) === id) changed();
					})
				: undefined;
			const stopIssues = isRoot
				? linkedIssues().subscribe((team) => team === id && changed())
				: undefined;
			const stopStats = isRoot ? pullStats().subscribe(changed) : undefined;
			const stopSession = hub().followSession((source) => {
				if (workspaces().teamRoot(source) === id) changed();
				else relevant(source);
			});
			const stopUsage = workspaces().followUsage(relevant);
			notify = changed;
			const stopJobs = jobs().subscribe((source) => {
				if (source === id) changed();
			});
			const unsubscribe = terminals().subscribe(changed);
			return () => {
				for (const follower of transcripts.values()) follower.close();
				transcripts.clear();
				stopStandings?.();
				stopStats?.();
				stopIssues?.();
				stopSession();
				stopUsage();
				notify = undefined;
				unwatch?.();
				unwatch = undefined;
				stopJobs();
				unsubscribe();
			};
		}
	} satisfies View<unknown>;
};

/**
 * The commands a workspace's agent offers (its slash commands and skills), for its reply box.
 * A view of its own, apart from the workspace's: some hundred of them, which change seldom,
 * and are sent only when they do. `null` until the agent has said.
 */
export const commands = (id: string) =>
	({
		read: () => hub().commands(id),
		also: (changed) => hub().followCommands((source) => source === id && changed())
	}) satisfies View<unknown>;

function tokenUsageSource(event: GeordiEvent) {
	if (
		event.type === 'workspace.output' &&
		(event.data.event.kind === 'turn.completed' || event.data.event.kind === 'turn.failed') &&
		event.data.event.usage
	)
		return event.data.id;
}

const archive = () => ({
	read: () => {
		const names = new Map(
			repos()
				.list()
				.map((repo) => [repo.id, repo.name])
		);
		return workspaces()
			.archived()
			.map((entry) => ({
				...entry,
				repository: names.get(entry.repoId) ?? entry.repoId
			}));
	},
	affects: (event: GeordiEvent) => {
		const source = tokenUsageSource(event);
		if (source) {
			const owner = workspaces().teamRoot(source) ?? workspaces().worktreeOf(source);
			return !!(
				workspaces().brief(source)?.archivedAt ||
				(owner && workspaces().brief(owner)?.archivedAt)
			);
		}
		return [
			'workspace.archived',
			'workspace.restored',
			'workspace.purged',
			'workspace.titled',
			'repo.registered',
			'repo.removed'
		].includes(event.type);
	}
});
export type ArchiveEntry = ReturnType<ReturnType<typeof archive>['read']>[number];

/** The usage limits of the agents' subscriptions, for the context meter and the model picker (`limits.ts`). */
export const usageLimits = () =>
	({
		read: () => limits().read(),
		also: (changed) => limits().subscribe(changed)
	}) satisfies View<unknown>;

/** How signing in to Codex goes on the daemon's machine (FDR-030), for `signInStep`. */
const codexLogin = () =>
	({
		read: () => hub().codexLogin(),
		also: (changed) => hub().followCodexLogin(changed)
	}) satisfies View<unknown>;

/** A repository's home page (FDR-013): looked at upstream while anyone follows it. */
export const repository = (id: string) =>
	({
		read: () => {
			const { name } = repos().get(id);
			return { name, ...repositoryHomes().read(id) };
		},
		also: (changed) => repositoryHomes().follow(id, changed),
		affects: (event: GeordiEvent) =>
			event.type === 'repo.registered' || event.type === 'repo.removed'
	}) satisfies View<unknown>;
export type RepositoryView = ReturnType<ReturnType<typeof repository>['read']>;

/** A repository's Issues or Pull requests list (FDR-013). */
const repoList = (key: string) => {
	const request = () => {
		let decoded: unknown;
		try {
			decoded = JSON.parse(key);
		} catch {
			error(400, 'Invalid repository list.');
		}
		const parsed = safeParse(listRequest, decoded);
		if (!parsed.success) error(400, 'Invalid repository list.');
		return parsed.output;
	};
	return {
		read: () => ({ key, ...repositoryLists().read(request()) }),
		also: (changed) => repositoryLists().follow(request(), changed),
		affects: () => false
	} satisfies View<unknown>;
};
export type RepositoryListView = ReturnType<ReturnType<typeof repoList>['read']>;

// The Outline needs command approvals, ports and job status even before the
// first diff. Keep transcripts, patches and terminal output off this channel.
const worktreeRun = (id: string) =>
	({
		read: () => {
			const owner = workspaces().summary(id);
			const state = watchers().state(id);
			const config = state?.config;
			return {
				...(owner.worktreeId === id &&
					owner.worktree &&
					!owner.archivedAt &&
					state?.missing && { missing: true as const }),
				available:
					owner.worktreeId === id && !!owner.worktree && !owner.archivedAt && !state?.missing,
				repoId: owner.repoId,
				base: owner.base,
				...gitRun(state),
				root: owner.worktree?.path,
				branch: state?.changes?.branch ?? owner.worktree?.branch,
				config: config
					? {
							tasks: config.tasks,
							...(config.sections?.length ? { sections: config.sections } : {}),
							...(config.presets?.length ? { presets: config.presets } : {}),
							...(config.workflow === undefined ? {} : { workflow: config.workflow }),
							file: config.file,
							problem: config.problem,
							setup: config.setup,
							teardown: config.teardown
						}
					: null,
				...runState(id)
			};
		},
		also: (changed) => {
			const unwatch = watchers().watch(id, changed);
			const stopJobs = jobs().subscribe((source) => {
				if (source === id) changed();
			});
			const stopTerminals = terminals().subscribe(changed);
			return () => {
				unwatch();
				stopJobs();
				stopTerminals();
			};
		},
		affects: (event) =>
			event.stream === 'workspace:' + id &&
			(event.type !== 'workspace.output' || event.data.event.kind === 'worktree')
	}) satisfies View<unknown>;
export type WorktreeRun = ReturnType<ReturnType<typeof worktreeRun>['read']>;

function runState(id: string) {
	return {
		startingJobs: jobs().starting(id),
		skippedSetup: terminals().skippedSetup(id),
		terminalsReady: terminals().reconciled,
		terminals: terminals().running(id),
		// Finished jobs still have a terminal for reading their output.
		finished: terminals().finished(id)
	};
}

/** Follow one worktree's diff without sending its agent's transcript to the team chat. */
const worktreeChanges = (id: string) =>
	({
		read: () => {
			const state = watchers().state(id);
			return {
				id,
				version: state?.version ?? 0,
				branch: state?.changes?.branch,
				sections: state?.config?.sections,
				comparisonTarget: state?.changes?.comparisonTarget,
				files: state?.changes?.files,
				uncommittedFiles: state?.changes ? pendingFiles(state.changes) : undefined,
				unpushedFiles:
					state?.changes?.outgoing?.files.map(({ blobs: _blobs, ...file }) => file) ??
					(state?.changes && !state.changes.unpushed ? [] : undefined),
				unavailable: state?.missing ? 'This worktree is no longer available.' : state?.unavailable
			};
		},
		also: (changed) => watchers().watch(id, changed),
		affects: () => false
	}) satisfies View<unknown>;
export type WorktreeChanges = ReturnType<ReturnType<typeof worktreeChanges>['read']>;

/**
 * A folder in a worktree's `.context`, by the worktree's ID and the folder's path there
 * (`<id>`, `<id>/shots/dark`); `null` until a daemon has said. A view for each, so that only
 * the ones someone has open are listed, again whenever the worktree's files changed.
 */
const artifacts = (key: string) => {
	const [id, ...path] = key.split('/');
	let listing: Artifacts | null = null;
	return {
		read: () => listing,
		also: (changed) => {
			let listed: number | undefined;
			let loading = false;
			let stopped = false;
			async function load() {
				const version = watchers().state(id)?.version ?? 0;
				if (stopped || loading || listed === version) return;
				listed = version;
				loading = true;
				try {
					const ref = workspaces().ref(id);
					listing = await hub().request({ kind: 'artifacts', folder: path.join('/'), ...ref });
					if (!stopped) changed();
				} catch {
					// nobody could say: what was known stays
				}
				loading = false;
				void load(); // the files may have changed meanwhile
			}
			const unwatch = watchers().watch(id, () => void load());
			void load();
			return () => {
				stopped = true;
				unwatch();
			};
		},
		affects: () => false
	} satisfies View<unknown>;
};

/** The Outline follows this checkout. No transcript, patches or PR body. */
const pullActions = (id: string) =>
	({
		read: () => {
			const state = standings().sidebar(id);
			if (!state || state.missing) return null;
			const { changes, upstream } = state;
			const pull = upstream?.pull;
			if (
				!changes?.branch ||
				(pull && pull.state !== 'open') ||
				(upstream && (upstream.localBranch ?? upstream.branch) !== changes.branch) ||
				(!pull &&
					!hasFiles(changes) &&
					!changes.uncommitted &&
					!changes.unpushed &&
					!hasOutgoing(changes) &&
					!changes.incoming?.commits) ||
				workspaces().worktreeOf(id) !== id
			)
				return null;
			const agents = workspaces().sharing(id);
			const owner = agents.find((agent) => agent.id === id);
			if (!owner) return null;
			const working = agents.some((agent) => agent.status === 'running');
			const queued = agents.flatMap(
				(agent) => agent.queuedActions?.flatMap((q) => (q ? [q.id] : [])) ?? []
			);
			const pending = [
				...agents.flatMap((agent) => (agent.activeAction ? [agent.activeAction] : [])),
				...queued
			];
			const current = {
				changes,
				upstream,
				failed: owner.lastTurn === 'failed',
				interrupted: owner.interrupted
			};
			return {
				id,
				number: pull?.number ?? null,
				branch: changes.branch,
				revision: pull ? pullRevision(pull) : null,
				standing: standingOf(current),
				actions: actionsFor(current).filter(
					(action) =>
						(action.prompt || action.pullNumber) &&
						(!working || !PUBLISHING.includes(action.id) || pending.includes(action.id))
				),
				pending,
				...(queued.length && { queued }),
				unreachable: state.upstreamProblem
			};
		},
		also: (changed) => watchers().watch(id, changed),
		affects: (event) => {
			if (event.type === 'workspace.purged') return true;
			if (!event.stream.startsWith('workspace:') || !('id' in event.data)) return false;
			if (event.type === 'workspace.output' && !event.data.event.kind.startsWith('turn.'))
				return false;
			return workspaces().worktreeOf(event.data.id) === id;
		}
	}) satisfies View<unknown>;
export type PullActions = NonNullable<ReturnType<ReturnType<typeof pullActions>['read']>>;

/** The views by the names browsers ask for them by. Each takes a key (an ID), or none. */
export const views = {
	navigation,
	workspace,
	worktreeChanges,
	worktreeRun,
	artifacts,
	pullActions,
	commands,
	archive,
	limits: usageLimits,
	codexLogin,
	repository,
	repoList
};

export type Navigation = ReturnType<ReturnType<typeof navigation>['read']>;
export type WorkspaceUpdate = ReturnType<ReturnType<typeof workspace>['read']>;
export type WorkspaceLive = Omit<WorkspaceUpdate, 'transcript' | 'aides'> &
	Workspace & {
		aides: (Workspace &
			Pick<
				WorkspaceUpdate,
				| 'background'
				| 'suggestion'
				| 'sessionModel'
				| 'pendingDelivery'
				| 'forwardedQuestions'
				| 'supervisor'
			>)[];
	};
