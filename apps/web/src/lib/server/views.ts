import type { PullRequest } from '@geordi/protocol';
import { actionsFor, pullsOf, pullStanding, PUBLISHING, standingOf } from '@geordi/ui/actions';
import { error } from '@sveltejs/kit';
import { safeParse } from 'valibot';
import { outcome } from '#lib/attention.ts';
import { effectiveSnooze, withAides } from '#lib/family.ts';
import { stackedPulls } from '#lib/stack.ts';
import { builtOn, type Placed } from './ancestry.ts';
import {
	ancestry,
	detachedPulls,
	hub,
	jobs,
	limits,
	repos,
	repositoryHomes,
	repositoryLists,
	standings,
	terminals,
	watchers,
	workspaces
} from './app.ts';
import { listRequest } from './repository-lists.ts';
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

/**
 * Everything that every page needs. What the sidebar shows: repositories, and the
 * workspaces that stand for themselves (newest first). An agent working in another
 * workspace's directory is part of that one: it makes it `working`, and what it started
 * counts as started there. `outcome` is how all of their work came to rest, `null` while
 * any of it goes on (FDR-008).
 */
type Listed = {
	id: string;
	repoId: string;
	parentId: string | null;
	pulls: { branch: string; base: string | null; state: string; repoId?: string }[];
	detached?: { branch: string; base: string | null; state: string; repoId?: string }[];
};

/**
 * Puts each goal's pull requests back on the merged ones they build on, where the forge moved
 * their base on merging (FDR-024, `builtOn`): what Git doesn't know yet is asked in the
 * background, and the view sent again once it is.
 */
function placeOnMerged(
	listed: Listed[],
	commits: WeakMap<object, Pick<Placed, 'tip' | 'baseSha'>>
) {
	const byId = new Map(listed.map((item) => [item.id, item]));
	const rootOf = (item: Listed): Listed => {
		const parent = item.parentId === null ? undefined : byId.get(item.parentId);
		return parent ? rootOf(parent) : item;
	};
	const goals = Map.groupBy(listed, rootOf);
	for (const [goal, members] of goals) {
		const pulls = [
			...members.flatMap((member) => member.pulls.map((pull) => ({ pull, repoId: member.repoId }))),
			...(goal.detached ?? []).map((pull) => ({ pull, repoId: pull.repoId ?? goal.repoId }))
		];
		const placed = pulls.map(({ pull, repoId }) => ({ ...pull, repoId, ...commits.get(pull) }));
		const found = builtOn(placed, (repoId, below, above) =>
			ancestry().isAncestor(repoId, below, above)
		);
		placed.forEach((each, index) => {
			const base = found.get(each);
			if (base) pulls[index]!.pull.base = base;
		});
	}
	ancestry().flush();
}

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
			const ownerOf = new Map(all.map((workspace) => [workspace.id, workspace.worktreeId]));
			const byId = new Map(all.map((workspace) => [workspace.id, workspace]));
			const operations = new Map(
				Array.from(hub().operations(), ({ worktreeId, action }) => [worktreeId, action])
			);
			// the commits of each pull request listed, to find what it builds on (FDR-024)
			const commits = new WeakMap<object, Pick<Placed, 'tip' | 'baseSha'>>();
			const withCommits = <T extends object>(listed: T, pull: PullRequest) => {
				commits.set(listed, { tip: pull.mergedHead ?? pull.headSha, baseSha: pull.baseSha });
				return listed;
			};
			const listed = withAides(all).map(({ workspace, aides }) => {
				const { id, title, repoId, parentId, status, worktree } = workspace;
				const sidebarPosition = positions?.get(id);
				const busy = [workspace, ...aides].filter((w) => w.status === 'running');
				const working = busy.length > 0;
				const waiting = working && !harnesses && busy.every((w) => w.pendingDelivery);
				// how its work stands, as far as is known: asked about in the background
				const known = standings().get(workspace.worktreeId) ?? { changes: null, upstream: null };
				const activeAction =
					operations.get(workspace.worktreeId) ??
					busy.find(
						(member) =>
							!member.asking && !(member.pendingDelivery && !harnesses) && member.activeAction
					)?.activeAction;
				const state = {
					...known,
					failed: workspace.lastTurn === 'failed',
					child: !!parentId,
					locked: workspace.locked
				};
				const snoozedUntil = effectiveSnooze(byId, id, now);
				if (typeof snoozedUntil === 'number') nextWake = Math.min(nextWake, snoozedUntil);
				return {
					id,
					title,
					repoId,
					// one whose parent is gone stands for itself
					parentId:
						parentId && ownerOf.get(parentId) !== id ? (ownerOf.get(parentId) ?? null) : null,
					...(workspace.agentStarted && parentId && byId.has(parentId) && { delegated: true }),
					...(sidebarPosition !== undefined && { sidebarPosition }),
					status,
					working,
					...(activeAction && { activeAction }),
					...(waiting && { waiting: true }),
					outcome: outcome([workspace, ...aides]),
					standing: standingOf(state),
					// what could happen next (FDR-003): offered in its context menu
					actions: actionsFor(state).filter(
						(action) => !working || !PUBLISHING.includes(action.id)
					),
					branch: worktree?.branch ?? null,
					// so that agent output that names it can link to this workspace (`workspace-links.ts`)
					pull: known.upstream?.pull
						? { number: known.upstream.pull.number, url: known.upstream.pull.url }
						: null,
					// every pull request of its, for the rows under its goal (FDR-024)
					pulls: pullsOf(known.upstream).map((pull) =>
						withCommits(
							{
								number: pull.number,
								title: pull.title,
								state: pull.state,
								branch:
									known.upstream?.others?.find((other) => other.number === pull.number)?.branch ??
									known.upstream!.branch,
								base: pull.base,
								...(pull.mergedAt && { mergedAt: pull.mergedAt }),
								current: pull.number === known.upstream?.pull?.number,
								standing: pullStanding(state, pull)
							},
							pull
						)
					),
					// put aside for later, by itself or with what started it
					...(snoozedUntil !== null && { snoozedUntil }),
					// kept from archiving until a person unlocks it (FDR-015)
					...(workspace.locked && { locked: true }),
					// when anything last happened in it, also in the agents working alongside
					updatedAt: [workspace, ...aides]
						.map((member) => member.updatedAt)
						.reduce((a, b) => (a > b ? a : b))
				};
			});
			// what the goals' archived workspaces left (FDR-024): no workspace works on it now
			const left: { repoId: string; branch: string }[] = [];
			const archived = workspaces().archivedBelow(
				listed.filter((item) => item.parentId === null).map(({ id }) => id)
			);
			const goals = listed.map((item) => {
				if (item.parentId !== null) return item;
				const detached = (archived.get(item.id) ?? []).flatMap(({ repoId, branch }) => {
					left.push({ repoId, branch });
					const pull = detachedPulls().get(repoId, branch);
					if (!pull || pull.state === 'unknown') return [];
					return [
						withCommits(
							{
								number: pull.number,
								title: pull.title,
								state: pull.state,
								branch,
								base: pull.base,
								...(pull.mergedAt && { mergedAt: pull.mergedAt }),
								current: false,
								...(repoId !== item.repoId && { repoId }),
								standing: pullStanding({ changes: null, upstream: null }, pull)
							},
							pull
						)
					];
				});
				return detached.length ? { ...item, detached } : item;
			});
			detachedPulls().want(left);
			placeOnMerged(goals, commits);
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
				workspaces: goals,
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
				detachedPulls().subscribe(notify),
				ancestry().subscribe(notify),
				hub().subscribe(notify),
				hub().followOperations(notify)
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
	let notify: (() => void) | undefined;
	let unwatch: (() => void) | undefined;
	let ancestors = new Set<string>();
	let supervisorSources = new Set<string>();
	/** The workspaces below this one, and the worktrees of those whose pull requests it lists. */
	let below = new Set<string>();
	let listedWorktrees = new Set<string>();
	return {
		incremental: true,
		affects(event) {
			if (event.type === 'workspace.restored' && workspaces().worktreeOf(event.data.id) === id)
				return true;
			if (event.type === 'workspace.created' && event.data.worktreeId === id) return true;
			// An archived aide can still contribute to the workspace total.
			if (event.type === 'workspace.purged') return true;
			if (!event.stream.startsWith('workspace:') || !('id' in event.data)) return false;
			const source = event.data.id;
			if (source === id || transcripts.has(source)) return true;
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
			// a workspace below it, started, archived or renamed: its pull requests are listed here
			if (event.type === 'workspace.created') {
				const parent = workspaces().parentOf(source);
				if (parent && (below.has(parent) || workspaces().worktreeOf(parent) === id)) return true;
			}
			if (
				below.has(source) &&
				(event.type === 'workspace.archived' ||
					event.type === 'workspace.restored' ||
					event.type === 'workspace.titled')
			)
				return true;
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
			owner = workspace.worktreeId;
			// Archived conversations can outlive the local repository. Start following Git
			// only once the conversation is active and has a worktree to show again.
			if (workspace.archivedAt) {
				unwatch?.();
				unwatch = undefined;
			} else if (notify) {
				unwatch ??= watchers().watch(owner, notify);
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
			const family = belowOf([id, ...aides.map((aide) => aide.id)], workspace.repoId);
			// those in a worktree of their own: one sharing another's has its pull request there
			const listed = family.filter((other) => other.worktreeId === other.id);
			below = new Set(family.map((other) => other.id));
			listedWorktrees = new Set(listed.map((other) => other.id));
			return {
				...workspace,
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
				// the pull requests of the workspaces below it, which it shows with its own (FDR-022)
				stacked: stackedPulls(
					listed.map(({ id, title }) => ({
						id,
						title,
						upstream: standings().get(id)?.upstream ?? null
					}))
				),
				startingJobs: jobs().starting(id),
				terminals: terminals().running(id),
				// the jobs among them that are over: their terminals are still there to be read
				finished: terminals().finished(id)
			};
		},
		also: (changed) => {
			const relevant = (source: string) => {
				if (source === id || transcripts.has(source)) changed();
			};
			const stopSession = hub().followSession(relevant);
			const stopUsage = workspaces().followUsage(relevant);
			notify = changed;
			const stopJobs = jobs().subscribe((source) => {
				if (source === id) changed();
			});
			const unsubscribe = terminals().subscribe(changed);
			const stopStandings = standings().subscribe((worktreeId) => {
				if (listedWorktrees.has(worktreeId)) changed();
			});
			return () => {
				stopStandings();
				for (const follower of transcripts.values()) follower.close();
				transcripts.clear();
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
			const owner = workspaces().worktreeOf(source);
			return !!(owner && workspaces().brief(owner)?.archivedAt);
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

/**
 * The workspaces below some (those they started, and theirs in turn) in one repository, not
 * archived: whose pull requests a workspace lists with its own (FDR-022).
 */
function belowOf(ids: string[], repoId: string) {
	const found = new Map<string, WorkspaceSummary>();
	const visit = (parent: string) => {
		for (const child of workspaces().children(parent)) {
			if (child.archivedAt || child.repoId !== repoId || found.has(child.id)) continue;
			found.set(child.id, child);
			visit(child.id);
		}
	};
	for (const id of ids) visit(id);
	for (const id of ids) found.delete(id);
	return [...found.values()];
}

/** The views by the names browsers ask for them by. Each takes a key (an ID), or none. */
export const views = {
	navigation,
	workspace,
	commands,
	archive,
	limits: usageLimits,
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
