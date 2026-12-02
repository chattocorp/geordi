import { actionsFor, PUBLISHING, standingOf } from '@geordi/ui/actions';
import { outcome } from '#lib/attention.ts';
import { flowOf } from '#lib/workflow.ts';
import { isInactive, withAides } from '#lib/family.ts';
import { outlineView } from './items.ts';
import {
	hub,
	jobs,
	limits,
	repos,
	repositoryHomes,
	standings,
	terminals,
	watchers,
	workflows,
	workspaces
} from './app.ts';
import type { GeordiEvent } from './events/index.ts';
import {
	UNTITLED,
	type TranscriptFollower,
	type Workspace,
	type WorkspaceSummary
} from './workspaces.ts';
import { steered, type Turn } from './turns.ts';
import type { TranscriptItem } from './workspace-projection.ts';
import type { Question } from '@geordi/protocol';
import { iconOf, titleOf, type TitlePart } from '@geordi/ui/tools';
import { agentName } from '@geordi/ui/agents';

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
export const navigation = () =>
	({
		read: () => {
			const all = workspaces().all();
			const harnesses = hub().harnesses();
			const ownerOf = new Map(all.map((workspace) => [workspace.id, workspace.worktreeId]));
			const byId = new Map(all.map((workspace) => [workspace.id, workspace]));
			const operations = new Map(
				Array.from(hub().operations(), ({ worktreeId, action }) => [worktreeId, action])
			);
			const listed = withAides(all).map(({ workspace, aides }) => {
				const { id, title, repoId, parentId, status, worktree } = workspace;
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
				const flow = flowOf(workflows().of(workspace.id));
				const state = {
					...known,
					failed: workspace.lastTurn === 'failed',
					child: !!parentId,
					locked: workspace.locked
				};
				return {
					id,
					title,
					repoId,
					// one whose parent is gone stands for itself
					parentId: (parentId && ownerOf.get(parentId)) ?? null,
					status,
					working,
					...(activeAction && { activeAction }),
					...(waiting && { waiting: true }),
					outcome: outcome([workspace, ...aides], flow),
					// its workflow goes on by itself (FDR-022): shown beside its status
					...(flow && workflows().of(workspace.id)?.auto && !flow.finishedAt && { auto: true }),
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
					// put aside for later, by itself or with what started it
					...(isInactive(byId, id) && { inactive: true }),
					// kept from archiving until a person unlocks it (FDR-015)
					...(workspace.locked && { locked: true }),
					// when anything last happened in it, also in the agents working alongside
					updatedAt: [workspace, ...aides]
						.map((member) => member.updatedAt)
						.reduce((a, b) => (a > b ? a : b))
				};
			});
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
				items: outlineView(
					workspaces().outline(),
					(id) => workspaces().brief(id),
					(id) => ownerOf.get(id)
				),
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
		also: (changed) => {
			const stops = [
				standings().subscribe(changed),
				hub().subscribe(changed),
				hub().followOperations(changed)
			];
			return () => stops.forEach((stop) => stop());
		}
	}) satisfies View<unknown>;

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
	return {
		incremental: true,
		affects(event) {
			if (event.type === 'workspace.restored' && workspaces().worktreeOf(event.data.id) === id)
				return true;
			if (event.type === 'workspace.created' && event.data.worktreeId === id) return true;
			if (event.type === 'workspace.purged')
				return (
					event.data.workspaces.some((gone) => gone.id === id || transcripts.has(gone.id)) ||
					event.data.worktrees.some((worktree) => worktree.id === owner)
				);
			if (!event.stream.startsWith('workspace:') || !('id' in event.data)) return false;
			const source = event.data.id;
			if (source === id || transcripts.has(source)) return true;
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
				forwardedQuestions: workspaces().forwardedQuestions(id),
				background: hub().background(id),
				sessionModel: hub().sessionModel(id),
				transcript: readTranscript(id),
				// who but the person may have written in its conversation: the agents above it
				senders: Object.fromEntries(parents.map(({ id, title }) => [id, title])),
				// Each aide has its own snapshot and subsequent edits.
				aides: aides.map((aide) => ({
					...aide,
					forwardedQuestions: workspaces().forwardedQuestions(aide.id),
					background: hub().background(aide.id),
					sessionModel: hub().sessionModel(aide.id),
					transcript: readTranscript(aide.id),
					title: aide.title === UNTITLED ? 'New conversation' : aide.title
				})),
				git: watchers().state(workspace.worktreeId),
				// the workflow it follows, as far as it has got (FDR-022)
				workflow: workflows().view(id),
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
			return () => {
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
	affects: (event: GeordiEvent) =>
		[
			'workspace.archived',
			'workspace.restored',
			'workspace.purged',
			'workspace.titled',
			'repo.registered',
			'repo.removed'
		].includes(event.type)
});
export type ArchiveEntry = ReturnType<ReturnType<typeof archive>['read']>[number];

/** The usage limits of the agents' subscriptions, for the context meter and the model picker (`limits.ts`). */
export const usageLimits = () =>
	({
		read: () => limits().read(),
		also: (changed) => limits().subscribe(changed)
	}) satisfies View<unknown>;

/**
 * Something the agent did in a turn, as the outline lists it: a message of its own, a tool
 * call (its title as the conversation gives it; neither its input nor its output, which
 * can be large), a subagent, an error.
 */
export type OutlineStep =
	| { kind: 'text'; text: string }
	| { kind: 'tool'; title: TitlePart[]; icon: string; failed?: true; running?: true }
	| { kind: 'subagent'; title: string; running?: true }
	/** Something the agent asked: open while it waits for the answer, else with what was said. */
	| {
			kind: 'question';
			id: string;
			questions: Question[];
			answers: string[] | null;
			open: boolean;
			blocking?: boolean;
			delivery?: 'pending' | 'unconfirmed';
	  }
	| { kind: 'error'; error: string }
	/** Said to the agent while it worked in the turn, steering it: a person's, or an agent's. */
	| { kind: 'message'; text: string; images?: string[]; senderName?: string };

/** A turn in the outline, with what its agent did and the workspaces it started in it. */
export type OutlineTurn = Omit<Turn, 'items' | 'reply' | 'ended'> & {
	running?: true;
	/** Put away: a person said they are done with it, or wrote something after it. */
	acknowledged?: true;
	steps: OutlineStep[];
	/** The workspaces its agent started in it, each in a worktree of its own. */
	children: OutlineWorkspace[];
};

/**
 * A workspace in the outline: its worktree's work, by the agents working in it (its own
 * first, then those started beside it), each with its turns.
 */
export type OutlineWorkspace = {
	id: string;
	title: string;
	/** Its repository, for its picture. */
	repoId: string;
	repository: string;
	agents: OutlineNode[];
};

function stepsOf(items: TranscriptItem[], running: boolean, cwd?: string): OutlineStep[] {
	// a question is shown as itself: the tool call that asked it would only say it again
	const asked = new Set(
		items.flatMap((item) =>
			item.kind === 'question' ? item.questions.map((question) => question.question) : []
		)
	);
	const asking = (item: Extract<TranscriptItem, { kind: 'tool' }>) =>
		asked.size > 0 && (item.name === 'AskUserQuestion' || (!!item.title && asked.has(item.title)));
	return items.flatMap((item): OutlineStep[] => {
		if (item.kind === 'text') return [{ kind: 'text', text: item.text }];
		if (item.kind === 'error') return [{ kind: 'error', error: item.error }];
		if (item.kind === 'user')
			return [
				{
					kind: 'message',
					text: item.text,
					...(item.images?.length && { images: item.images }),
					...(item.senderName && { senderName: item.senderName })
				}
			];
		if (item.kind === 'question') {
			const { id, questions, answers, open, blocking, delivery } = item;
			return [
				{
					kind: 'question',
					id,
					questions,
					answers,
					open,
					...(blocking !== undefined && { blocking }),
					...(delivery && { delivery })
				}
			];
		}
		if (item.kind === 'subagent')
			return [
				{
					kind: 'subagent',
					title: item.title || item.description || 'Subagent',
					...(item.state === 'running' && { running: true })
				}
			];
		// the call that gave the turn its line is the outline's own, not part of the work
		if (item.kind === 'tool' && (item.name.endsWith('summarize_turn') || asking(item))) return [];
		if (item.kind === 'tool')
			return [
				{
					kind: 'tool',
					title: titleOf(item, cwd),
					icon: iconOf(item),
					...(item.isError && { failed: true }),
					...(running && item.output === null && { running: true })
				}
			];
		return [];
	});
}
/** A workspace in the outline: its turns, each with what it started (branches of the tree). */
export type OutlineNode = Pick<
	WorkspaceSummary,
	'id' | 'title' | 'agent' | 'status' | 'asking' | 'createdAt' | 'suggestion'
> & {
	/** What its row says: the workspace's own agent by its kind, one beside it by its name. */
	name: string;
	turns: OutlineTurn[];
	/** Messages waiting for the agent to finish its turn, in the order they will be sent. */
	queued: string[];
	/** The images each of them goes with, in step with `queued`. */
	queuedImages: string[][];
};

/** What wakes the outline: a turn begun, or ended, or a question. */
const TURN_EVENTS = [
	'turn.started',
	'turn.completed',
	'turn.failed',
	'question',
	'question.closed',
	// what the agent does on the way: whole messages and calls, never pieces of them
	'text',
	'tool',
	'tool.update',
	'tool.result',
	'subagent',
	// an answer that has reached the agent: no longer waiting to
	'answer.received'
];

/**
 * A workspace's work as an outline: one line per turn (its agent's summary), with the
 * workspaces it started in a turn as branches under that turn, and theirs under theirs.
 */
export const outline = (id: string) => {
	let members = new Set([id]);
	return {
		affects(event) {
			// one started by an agent of the tree, or by anyone into a worktree of it: an agent
			// working beside another, which a person starts with no parent
			if (event.type === 'workspace.created') {
				const { parentId, worktreeId } = event.data;
				return (!!parentId && members.has(parentId)) || (!!worktreeId && members.has(worktreeId));
			}
			if (event.type === 'workspace.moved') return true;
			// one brought back from the archive: it may be of the tree, which forgot it
			if (event.type === 'workspace.restored') {
				const { id } = event.data;
				return (
					members.has(workspaces().parentOf(id) ?? '') ||
					members.has(workspaces().worktreeOf(id) ?? '')
				);
			}
			if (!event.stream.startsWith('workspace:') || !('id' in event.data)) return false;
			if (!members.has(event.data.id)) return false;
			return event.type !== 'workspace.output' || TURN_EVENTS.includes(event.data.event.kind);
		},
		read: () => {
			const seen = new Set<string>();
			/** A worktree's workspace, with the agents in it. */
			const space = (owner: WorkspaceSummary): OutlineWorkspace => {
				const beside = workspaces()
					.sharing(owner.id)
					.filter((other) => other.id !== owner.id && !seen.has(other.id));
				return {
					id: owner.id,
					title: owner.title,
					repoId: owner.repoId,
					repository:
						repos()
							.list()
							.find((repo) => repo.id === owner.repoId)?.name ?? owner.repoId,
					agents: [node(owner, agentName[owner.agent]), ...beside.map((aide) => node(aide))]
				};
			};
			const node = (workspace: WorkspaceSummary, name = workspace.title): OutlineNode => {
				seen.add(workspace.id);
				const { id, title, agent, status, asking, createdAt, queue, worktree, suggestion } =
					workspace;
				const all = workspaces().turns(id);
				// one under way that the agent began itself, steered before it showed anything
				const open = all.at(-1);
				if (status === 'running' && workspace.turnStartedAt && open && !open.ended)
					steered(open, workspace.turnStartedAt);
				// what a person has seen: what they acknowledged, and what came before the
				// latest thing they said
				const lastSaid = all.findLast((turn) => turn.message !== null && !turn.from)?.at;
				const done = (at: string) =>
					(!!workspace.acknowledgedAt && at <= workspace.acknowledgedAt) ||
					(!!lastSaid && at < lastSaid);
				// (what the agent said is in its steps: its reply is not sent twice)
				const turns: OutlineTurn[] = all.map(({ items = [], reply, ended, ...turn }, index) => {
					void reply;
					const running = status === 'running' && index === all.length - 1 && !ended;
					return {
						...turn,
						...(running && { running: true as const }),
						...(!running && done(turn.at) && { acknowledged: true as const }),
						steps: stepsOf(items, running, worktree?.path),
						children: []
					};
				});
				// a turn the agent began by itself, which has nothing in it yet
				if (status === 'running' && !turns.at(-1)?.running)
					turns.push({
						at: workspace.turnStartedAt ?? workspace.updatedAt,
						message: null,
						error: null,
						running: true,
						steps: [],
						children: []
					});
				for (const child of workspaces().children(id)) {
					// one working in a worktree it shares is that worktree's: an agent there
					if (seen.has(child.id) || child.worktreeId !== child.id) continue;
					// under the turn it was started in: the last one begun before it was
					const turn = turns.findLast((turn) => turn.at <= child.createdAt) ?? turns[0];
					if (turn) turn.children.push(space(child));
				}
				return {
					id,
					title,
					name,
					agent,
					status,
					asking,
					createdAt,
					suggestion,
					turns,
					queued: queue,
					queuedImages: workspace.attachments.queue
				};
			};
			// the page's workspace, or the one whose worktree it works in
			const page = workspaces().summary(id);
			const root = space(workspaces().summary(page.worktreeId));
			// an agent beside it that was archived is shown as it is, on its own page
			if (!seen.has(id)) root.agents.push(node(page));
			members = seen;
			return root;
		}
	} satisfies View<OutlineWorkspace>;
};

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

/** The views by the names browsers ask for them by. Each takes a key (an ID), or none. */
export const views = {
	navigation,
	workspace,
	outline,
	commands,
	archive,
	limits: usageLimits,
	repository
};

export type Navigation = ReturnType<ReturnType<typeof navigation>['read']>;
export type WorkspaceUpdate = ReturnType<ReturnType<typeof workspace>['read']>;
export type WorkspaceLive = Omit<WorkspaceUpdate, 'transcript' | 'aides'> &
	Workspace & {
		aides: (Workspace &
			Pick<
				WorkspaceUpdate,
				'background' | 'suggestion' | 'sessionModel' | 'pendingDelivery' | 'forwardedQuestions'
			>)[];
	};
