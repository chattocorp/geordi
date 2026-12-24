import { neutralFrame } from '@geordi/ui/outline';
import { teamPullKey } from '#lib/review.ts';
import { resolve } from '$app/paths';
import { countChecks, type PullRequest } from '@geordi/protocol';
import type { ThreadCheck } from '@geordi/upstream';
import type { TeamReference } from '#lib/server/workspace-projection.ts';
import type { WorkspaceLive } from '#lib/server/views.ts';
import type { DiffScope } from './DiffWindow.svelte';

export type Chat = NonNullable<WorkspaceLive['chat']>;
type LinkedPull = { summary: PullRequest; head?: string | null; checks?: ThreadCheck[] };
export type LoadThread = (args: { id: string; kind: 'pull'; number: string }) => {
	current?: { pull?: LinkedPull } | { problem: string };
	error?: { message: string } | null;
};

/** How an assignment that was not completed ended. */
export const THREAD_OUTCOMES = {
	failed: 'Failed',
	interrupted: 'Interrupted',
	stopped: 'Stopped'
};

// A link or a PR without a current checkout has no live check runs. Use
// the individual checks from the repository page for the same revision.
export function pullOverview(known?: PullRequest, linked?: LinkedPull) {
	const pull = known ?? linked?.summary;
	if (
		!pull ||
		!linked ||
		pull.checks?.items?.length ||
		pull.commitChecks?.length ||
		pull.headSha !== linked.summary.headSha
	)
		return pull;
	if (linked.summary.commitChecks?.length)
		return { ...pull, otherChecks: undefined, commitChecks: linked.summary.commitChecks };
	const otherChecks = linked.summary.otherChecks;
	if (!linked.checks?.length) return otherChecks ? { ...pull, otherChecks } : pull;
	const items = linked.checks.map((check, i) => ({
		...check,
		id: String(i),
		status: check.status ?? check.state
	}));
	const counts = countChecks(items);
	const checks = pull.checks ?? {
		state: linked.summary.checks?.state ?? 'unknown',
		total: items.length,
		failed: counts.failed,
		url: null
	};
	return { ...pull, otherChecks, checks: { ...checks, items, counts: checks.counts ?? counts } };
}

export type Member = Chat['members'][number];
export const sessionId = (session: Member) => session.sessionId ?? session.id;
export const sessionsOf = (member: Member): Member[] => member.sessions ?? [member];
export type Pull = Chat['pulls'][number];
export type Tree = Chat['work'][number];
export type TeamItem = Pull | Tree;
export type ExtraTree = NonNullable<Chat['extraWorktrees']>[number];
export type Selection = { item?: TeamItem; scope?: DiffScope };

export function activityQuery(member: Member) {
	const id = sessionId(member);
	return `?agent=${encodeURIComponent(id)}` as const;
}

/** Resolve only work that belongs to this chat. A missing target opens Work.
 * A clean checkout still has a conversation but no entry in chat.work. */
export function workDestination(
	chat: Chat,
	id: string,
	repoId: string,
	search: string
): TeamItem | 'all' | undefined {
	const params = new URLSearchParams(search);
	const tab = params.get('tab');
	const changes = params.get('changes');
	if (changes !== null || tab === 'changes') {
		const tree = changes ?? id;
		const owner = chat.members
			.flatMap(sessionsOf)
			.find((s) => !s.archived && s.worktreeId === tree && sessionId(s) === tree);
		if (!owner) return 'all';
		return chat.work.find((w) => w.id === tree) ?? checkout(owner, owner.title);
	}
	const number = params.get('work');
	const pulls = chat.pulls.filter((p) => !p.archived);
	if (number !== null) {
		if (!number || number === 'all') return 'all';
		const repo = params.get('repo') ?? repoId;
		return pulls.find((p) => p.number === number && (p.repoId ?? repoId) === repo) ?? 'all';
	}
	if (tab === 'pr') return pulls.find((p) => p.worktreeId === (params.get('tree') ?? id)) ?? 'all';
}

// Older agents can send a full brief without a summary. Keep its opening line.
export function handoffPreview(post: Chat['posts'][number]) {
	if (post.summary) return post.summary;
	const text = post.text.trim().slice(0, 180);
	return (text.replace(/^(@[^\s,:]+[,:]?\s+)+/, '') || text).split('\n', 1)[0];
}

/** Paths in a post start from its sender's checkout. Each post has its own address,
 * since an agent may write the same file again. */
export function postPictures(post: Chat['posts'][number]) {
	const id = post.senderSession ?? post.author;
	return id ? `${resolve('/workspaces/[id]/picture', { id })}?at=${post.seq}` : undefined;
}

export function isBusy(member: Member) {
	return !member.archived && (member.status === 'running' || !!member.backgroundCount);
}

export function isWorking(member: Member) {
	return isBusy(member) && !member.asking;
}

export function pullLabel(number: string, repoId?: string) {
	return (repoId ?? '') + '#' + number;
}

// A teammate has one name, but can have a different session in each checkout.
export function teamRoster({ members: team, work, pulls, extraWorktrees }: Chat) {
	const members = new Map(team.map((m) => [m.id, m]));
	const all = team.flatMap(sessionsOf);
	const sessions = new Map(all.map((s) => [sessionId(s), s]));
	const liveSessions = all.filter((s) => !s.archived);
	const owners = liveSessions.filter((s) => sessionId(s) === s.worktreeId);
	const byTree = Map.groupBy(liveSessions, (s) => s.worktreeId);
	const ordered = pulls.toSorted((a, b) => Number(b.state === 'open') - Number(a.state === 'open'));
	// A dismissed PR can still own a checkout and its Continue and Archive actions.
	const history = ordered.filter((p) => !p.archived);
	const byPull = new Map(history.map((p) => [keyOf(p), p]));
	const localById = new Map(work.map((t) => [t.id, t]));
	const pullKey = (tree: Tree | ExtraTree) => tree.pull && pullLabel(tree.pull, tree.repoId);
	const attached = (tree: Tree | ExtraTree) => byPull.get(pullKey(tree) ?? '');

	// An explicit local comparison wins. Otherwise prefer the current open PR
	// over a finished one, even when its Work card has been dismissed.
	const linkedByTree = new Map<string, Pull>();
	for (const pull of ordered) {
		if (pull.worktreeId && !linkedByTree.has(pull.worktreeId))
			linkedByTree.set(pull.worktreeId, pull);
	}
	for (const local of work) {
		if (!local.pull) continue;
		const pull = attached(local);
		if (pull) linkedByTree.set(local.id, pull);
		else linkedByTree.delete(local.id);
	}
	const checkouts = owners.map(({ worktreeId: tree }) => ({
		tree,
		local: localById.get(tree),
		linked: linkedByTree.get(tree)?.archived ? undefined : linkedByTree.get(tree),
		agents: byTree.get(tree) ?? []
	}));
	// Only a unique checkout reported by the forge can receive PR actions.
	function treeFor(pull: Pull) {
		const tree = pull.worktreeId;
		return tree && linkedByTree.get(tree) === pull ? tree : undefined;
	}
	// A dismissed card can still supply Continue and Archive on its checkout.
	const finished = ordered.filter((p) => p.state !== 'open' && (!p.archived || treeFor(p)));
	const extras = (extraWorktrees ?? []).map((extra) => ({ ...extra, linked: attached(extra) }));
	const treesFor = Map.groupBy(work, pullKey);
	const extrasFor = Map.groupBy(extraWorktrees ?? [], pullKey);
	const checkoutsFor = Map.groupBy(checkouts, ({ linked }) => linked && keyOf(linked));
	function sessionLabel(s: Member, compact = false) {
		const tree = localById.get(s.worktreeId);
		const linked = linkedByTree.get(s.worktreeId);
		const pull = tree?.pull ?? (linked?.state === 'open' ? linked.number : undefined);
		if (compact && pull) return '#' + pull;
		return (
			(pull ? '#' + pull + ' · ' : '') +
			(s.branch ?? tree?.branch ?? s.worktreeId.slice(0, 8)) +
			(s.archived ? ' (archived)' : '')
		);
	}
	return {
		members,
		owners,
		liveSessions,
		history,
		finished,
		linkedByTree,
		treeFor,
		checkoutsFor,
		checkouts,
		extras,
		treesFor,
		extrasFor,
		localById,
		sessions,
		sessionLabel,
		nameOf: (id: string) => members.get(id)?.name ?? 'Former member',
		live: all.some(isBusy),
		// A handoff keeps the sender's repository even in another repo's thread.
		// An explicit comparison takes priority. The empty prefix is the lead.
		postRepo(post: Chat['posts'][number]) {
			if (post.reference && 'pull' in post.reference) return post.reference.repoId ?? '';
			if (!post.author) return '';
			if (!post.senderSession) return members.get(post.author)?.repoId ?? '';
			const sender = sessions.get(post.senderSession);
			return sender?.id === post.author ? (sender.repoId ?? '') : '';
		}
	};
}
export type TeamRoster = ReturnType<typeof teamRoster>;

export function keyOf(item: TeamItem) {
	return 'number' in item ? pullLabel(item.number, item.repoId) : item.id;
}

export function referenceFor(item: TeamItem, scope?: DiffScope): TeamReference {
	return 'number' in item
		? {
				pull: item.number,
				...(item.repoId && { repoId: item.repoId }),
				...(item.worktreeId && { worktreeId: item.worktreeId })
			}
		: { worktree: item.id, branch: item.branch, scope };
}

export function matches(item: TeamItem, ref: TeamReference) {
	return 'number' in item
		? 'pull' in ref && item.number === ref.pull && item.repoId === ref.repoId
		: 'worktree' in ref && item.id === ref.worktree && item.branch === ref.branch;
}

// A worktree can be busy before Git reports any changed files. Its ID is
// enough to open and follow the same live comparison as a populated checkout.
export function checkout(owner: Member, title: string): Tree {
	return {
		id: owner.worktreeId,
		...(owner.repoId && { repoId: owner.repoId }),
		recipientId: owner.id,
		name: owner.name,
		title,
		branch: owner.branch ?? '',
		files: 0,
		added: 0,
		removed: 0,
		uncommitted: 0,
		unpushed: null,
		pull: null
	};
}

export function resolveReference(chat: Chat, ref: TeamReference) {
	if ('pull' in ref) return chat.pulls.find((pull) => matches(pull, ref));
	const tree = chat.work.find((tree) => tree.id === ref.worktree);
	if (tree) return matches(tree, ref) && (!ref.scope || tree[ref.scope]) ? tree : undefined;
	if (ref.scope || ref.path) return;
	const owner = chat.members
		.flatMap(sessionsOf)
		.find(
			(s) =>
				!s.archived &&
				s.worktreeId === ref.worktree &&
				s.branch === ref.branch &&
				sessionId(s) === ref.worktree
		);
	if (owner) return checkout(owner, owner.title);
}

export const pendingScopes = ['uncommitted', 'unpushed'] as const;

export function scopeTitle(scope?: DiffScope) {
	if (scope === 'unpushed') return 'Unpushed commits';
	if (scope === 'uncommitted') return 'Uncommitted changes';
}

export function ownerOf(chat: Chat, item: TeamItem) {
	const owner = item.recipientId ?? ('id' in item ? item.id : undefined);
	return chat.members.find((m) => !m.archived && m.id === owner);
}

// A member has a distinct conversation in each checkout. Never use the
// member's current (possibly unrelated) session to show activity on a PR.
function group(chat: Chat, roster: TeamRoster, item: TeamItem, byTree: Map<string, Member[]>) {
	const trees = 'id' in item ? [item] : (roster.treesFor.get(keyOf(item)) ?? []);
	const owner = ownerOf(chat, item);
	const ids = trees.map((tree) => tree.id);
	// A clean checkout can still be on a merged PR's branch. Once it has
	// local work of its own, only that comparison shows the agent's activity.
	const checkout = 'number' in item && roster.treeFor(item);
	if (checkout && !roster.localById.has(checkout)) ids.push(checkout);
	const agents = ids.flatMap((id) => byTree.get(id) ?? []);
	if (owner) {
		const index = agents.findIndex((s) => s.id === owner.id);
		if (index > 0) agents.unshift(...agents.splice(index, 1));
		if (index === -1) {
			const sessions = sessionsOf(owner).filter((s) => !s.archived);
			const session = ids.length
				? sessions.find((s) => ids.includes(s.worktreeId))
				: sessions.length === 1
					? sessions[0]
					: undefined;
			if (session) agents.unshift(session);
		}
	}
	const linked =
		'number' in item && chat.extraWorktrees ? (roster.extrasFor.get(keyOf(item)) ?? []) : undefined;
	// A past author on a PR without a checkout may be busy elsewhere.
	const active = ids.length ? agents.filter(isBusy) : [];
	const key = keyOf(item);
	return { item, trees, agents, active, key, card: key, linked, worktreeIds: ids };
}
export type WorkGroup = ReturnType<typeof group>;

export type StackBase = { card: string; number: string; branch: string };

type Stack = {
	base?: StackBase;
	lanes: number;
	fork: boolean;
	children: boolean;
};

/** Keep a chain in one lane. At a fork, reserve the parent's lane for the last child. */
function stackCards(cards: WorkGroup[], details: Chat['pullDetails']) {
	const pulls = cards.flatMap((entry) => {
		const { item } = entry;
		if (!('number' in item) || item.state !== 'open') return [];
		const remote = details[teamPullKey(item.number, item.repoId)];
		return remote ? [{ entry, item, branch: remote.branch, base: remote.base }] : [];
	});
	const parents = new Map<WorkGroup, StackBase>();
	for (const { entry, item, base } of pulls) {
		if (!base) continue;
		const matches = pulls.filter((p) => p.item.repoId === item.repoId && p.branch === base);
		if (matches.length === 1) {
			const parent = matches[0];
			parents.set(entry, { card: parent.entry.card, number: parent.item.number, branch: base });
		}
	}
	const children = Map.groupBy(cards, (entry) => parents.get(entry)?.card);
	const stacks = new Map<string, Stack>();
	const ordered: WorkGroup[] = [];
	function visit(entry: WorkGroup, lanes: number, fork: boolean) {
		ordered.push(entry);
		const next = children.get(entry.card) ?? [];
		const base = parents.get(entry);
		if (base || next.length) stacks.set(entry.card, { base, lanes, fork, children: !!next.length });
		next.forEach((child, i) => {
			const split = i < next.length - 1;
			visit(child, lanes + Number(split), split);
		});
	}
	// Cycles have no root. Leave those cards together without links.
	for (const root of children.get(undefined) ?? []) visit(root, 0, false);
	for (const entry of parents.keys()) if (!stacks.has(entry.card)) ordered.push(entry);
	return { stacks, ordered };
}

/** One grouping for Work and the comparison picker. */
export function groupWork(chat: Chat, selected?: TeamItem, roster = teamRoster(chat)) {
	// A saved PR can outlive its checkout. Only a current branch match owns activity.
	const pull = selected && 'number' in selected ? selected : undefined;
	const current = pull && chat.pulls.find((p) => keyOf(p) === keyOf(pull));
	const shown = chat.pulls.filter((p) => !p.archived);
	// Opening a reported PR's diff should not create a temporary Work card.
	const reported =
		pull &&
		chat.reportedPulls?.some(
			(r) => !r.unmatched && r.repoId === pull.repoId && r.number === pull.number
		);
	const pulls =
		pull && !current && !reported ? [...shown, { ...pull, worktreeId: undefined }] : shown;
	const byTree = Map.groupBy(
		roster.liveSessions.filter(
			(s) => chat.legacy || isBusy(s) || s.lastTurn !== null || sessionId(s) === s.worktreeId
		),
		(s) => s.worktreeId
	);
	const entries = [...chat.work.filter((tree) => !tree.pull), ...pulls].map((item) =>
		group(chat, roster, item, byTree)
	);
	const covered = new Set(entries.flatMap((entry) => entry.worktreeIds));
	// A new worktree can have an assignment before the agent sets a title.
	const assignments = new Map<string, string>();
	for (const post of chat.posts) {
		if (!post.author || !post.recipientSessions) continue;
		for (const id of post.recipientSessions) {
			if (!covered.has(id) && !assignments.has(id)) assignments.set(id, handoffPreview(post));
		}
	}
	// Every worktree of the team has a card, also before its first edit and when
	// nothing is left in it. These stay out of the comparison picker.
	const activity = [];
	for (const [key, sessions] of byTree) {
		if (covered.has(key)) continue;
		const owner = sessions.find((s) => sessionId(s) === key);
		const worked = sessions.filter((s) => isBusy(s) || s.lastTurn !== null);
		const agents = chat.legacy ? sessions : worked.length || !owner ? worked : [owner];
		if (!agents.length) continue;
		const lead = owner ?? agents[0];
		const title = (lead.sessionId && assignments.get(key)) || lead.title;
		activity.push({
			key,
			card: key,
			item: checkout(lead, title),
			agents,
			active: agents.filter(isBusy),
			trees: [],
			worktreeIds: [key],
			linked: undefined
		});
	}
	// A card keeps its place and what was unfolded in it while its checkout gets a
	// diff, a pull request or a merge: checkouts in the order they were made, then
	// the pull requests of branches no checkout is on any more.
	const made = [...new Set(chat.members.flatMap(sessionsOf).map((s) => s.worktreeId))];
	const place = (entry: { worktreeIds: string[] }) =>
		entry.worktreeIds.length
			? Math.min(...entry.worktreeIds.map((id) => made.indexOf(id) >>> 0))
			: Infinity;
	const checkouts = [...entries, ...activity].sort((a, b) => place(a) - place(b) || 0);
	const taken = new Set<string>();
	for (const entry of checkouts) {
		const [tree, more] = entry.worktreeIds;
		if (tree && !more && !taken.has(tree)) entry.card = tree;
		taken.add(entry.card);
	}
	const { stacks, ordered } = stackCards(checkouts, chat.pullDetails);
	// Outline includes dismissed PRs and excludes comparisons kept only for a saved diff.
	// Use the resolved Work edges so ambiguous bases and cycles stay flat in both views.
	const historyKeys = new Set(roster.history.map(keyOf));
	const bases = new Map<string, string>();
	for (const { card, key, item } of ordered) {
		const base = stacks.get(card)?.base;
		if (!base || !('number' in item)) continue;
		const parent = pullLabel(base.number, item.repoId);
		if (historyKeys.has(parent)) bases.set(key, parent);
	}
	const pullsByBase = Map.groupBy(roster.history, (p) => bases.get(keyOf(p)));
	const cards = [
		...ordered,
		...(chat.extraWorktrees ?? [])
			.filter((tree) => !tree.pull)
			.map((tree) => {
				const key = JSON.stringify([tree.repoId, tree.path]);
				return { key, card: key, checkout: tree };
			})
	];
	// Follow the selected checkout across pushes, branch changes and new PRs.
	const selection =
		selected && 'id' in selected
			? (chat.work.find((tree) => tree.id === selected.id) ??
				activity.find((entry) => entry.key === selected.id)?.item ??
				selected)
			: (current ?? pull);
	return {
		entries,
		stacks,
		pullsByBase,
		cards,
		selected: selection,
		// Local edits can give the checkout a separate card from its finished PR.
		continuation(tree: string) {
			return {
				busy: byTree.get(tree)?.some(isBusy) ?? false,
				dirty: !!chat.work.find((t) => t.id === tree)?.uncommitted
			};
		},
		forItem(item: TeamItem) {
			const key = 'id' in item && item.pull ? pullLabel(item.pull, item.repoId) : keyOf(item);
			// A saved comment can still refer to a checkout after its last push.
			return entries.find((entry) => entry.key === key) ?? group(chat, roster, item, byTree);
		}
	};
}
export type Work = ReturnType<typeof groupWork>;

// Suppress only the repeated numbers. A matching line count alone cannot
// establish that two diffs are identical. Keep every comparison selectable.
export function repeatsTotals(tree: Tree, stats?: Pull['stats']) {
	return (
		tree.unpushed === 0 &&
		!tree.uncommitted &&
		tree.files === stats?.files &&
		tree.added === stats.additions &&
		tree.removed === stats.deletions
	);
}

/** What a pull request's state says, as a tone. */
export function pullTone({ state, draft }: Pull) {
	if (state === 'merged') return 'merged';
	if (state === 'closed') return 'danger';
	return draft ? 'neutral' : 'ok';
}

export function pullColor(pull: Pull) {
	const tone = pullTone(pull);
	return tone === 'neutral' ? neutralFrame : `var(--${tone})`;
}
