import type { PullRequest } from '@geordi/protocol';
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

// A link or a PR without a current checkout has no live check runs. Use
// the individual checks from the repository page for the same revision.
export function pullOverview(known?: PullRequest, linked?: LinkedPull) {
	const pull = known ?? linked?.summary;
	if (
		!pull ||
		!linked?.checks?.length ||
		pull.checks?.items?.length ||
		pull.headSha !== linked.summary.headSha
	)
		return pull;
	const items = linked.checks.map((check, i) => ({ ...check, id: String(i), status: check.state }));
	const counts = { passed: 0, failed: 0, pending: 0, skipped: 0 };
	for (const { state } of items) {
		if (state === 'success') counts.passed++;
		else if (state === 'failure') counts.failed++;
		else if (state === 'pending') counts.pending++;
		else counts.skipped++;
	}
	const checks = pull.checks ?? {
		state: linked.summary.checks?.state ?? 'unknown',
		total: items.length,
		failed: counts.failed,
		url: null
	};
	return { ...pull, checks: { ...checks, items, counts: checks.counts ?? counts } };
}

export type Member = Chat['members'][number];
export const sessionId = (session: Member) => session.sessionId ?? session.id;
export const sessionsOf = (member: Member): Member[] => member.sessions ?? [member];
export type Pull = Chat['pulls'][number];
export type Tree = Chat['work'][number];
export type TeamItem = Pull | Tree;
export type Selection = { item?: TeamItem; scope?: DiffScope };

export function activityQuery(member: Member) {
	const id = sessionId(member);
	return member.worktreeId === id
		? ('?activity=1' as const)
		: (`?activity=1&agent=${encodeURIComponent(id)}` as const);
}

// Older agents can send a full brief without a summary. Keep its opening line.
export function handoffPreview(post: Chat['posts'][number]) {
	if (post.summary) return post.summary;
	const text = post.text.trim().slice(0, 180);
	return (text.replace(/^(@[^\s,:]+[,:]?\s+)+/, '') || text).split('\n', 1)[0];
}

export function isBusy(member: Member) {
	return !member.archived && (member.status === 'running' || !!member.backgroundCount);
}

export function isWorking(member: Member) {
	return isBusy(member) && !member.asking;
}

export function keyOf(item: TeamItem) {
	return 'number' in item ? '#' + item.number : item.id;
}

export function referenceFor(item: TeamItem, scope?: DiffScope): TeamReference {
	return 'number' in item
		? { pull: item.number, ...(item.worktreeId && { worktreeId: item.worktreeId }) }
		: { worktree: item.id, branch: item.branch, scope };
}

export function matches(item: TeamItem, ref: TeamReference) {
	return 'number' in item
		? 'pull' in ref && item.number === ref.pull
		: 'worktree' in ref && item.id === ref.worktree && item.branch === ref.branch;
}

// A worktree can be busy before Git reports any changed files. Its ID is
// enough to open and follow the same live comparison as a populated checkout.
function checkout(owner: Member, title: string): Tree {
	return {
		id: owner.worktreeId,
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
function group(chat: Chat, item: TeamItem, byTree: Map<string, Member[]>) {
	const trees = 'id' in item ? [item] : chat.work.filter((tree) => tree.pull === item.number);
	const owner = ownerOf(chat, item);
	const ids = trees.map((tree) => tree.id);
	// The forge can identify the pull before Git sends the first comparison.
	if (!ids.length && 'number' in item && item.worktreeId) ids.push(item.worktreeId);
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
		'number' in item ? chat.extraWorktrees?.filter((tree) => tree.pull === item.number) : undefined;
	return { item, trees, agents, key: keyOf(item), linked };
}
export type WorkGroup = ReturnType<typeof group>;

/** One grouping for Work, History and the comparison picker. */
export function groupWork(chat: Chat, selected?: Pull) {
	// A restored draft can refer to a PR no longer listed by the current checkouts.
	const pulls =
		selected && !chat.pulls.some((p) => p.number === selected.number)
			? [...chat.pulls, selected]
			: chat.pulls;
	const byTree = Map.groupBy(
		chat.members
			.flatMap(sessionsOf)
			.filter(
				(s) => !s.archived && (isBusy(s) || s.lastTurn !== null || sessionId(s) === s.worktreeId)
			),
		(s) => s.worktreeId
	);
	const entries = [...chat.work.filter((tree) => !tree.pull), ...pulls].map((item) =>
		group(chat, item, byTree)
	);
	const past = ({ item }: WorkGroup) =>
		'number' in item && (item.state === 'merged' || item.state === 'closed');
	// Reading and planning need no Git snapshot. Keep these out of the
	// comparison picker and replace them as soon as the checkout has a diff.
	const covered = new Set(chat.work.map((tree) => tree.id));
	for (const pull of pulls) {
		if (pull.worktreeId && pull.state === 'open') covered.add(pull.worktreeId);
	}
	// A new worktree can have an assignment before the agent sets a title.
	const assignments = new Map<string, string>();
	for (const post of chat.posts) {
		if (!post.author || !post.recipientSessions) continue;
		for (const id of post.recipientSessions) {
			if (!covered.has(id) && !assignments.has(id)) assignments.set(id, handoffPreview(post));
		}
	}
	const activity = [];
	for (const [key, sessions] of byTree) {
		if (covered.has(key)) continue;
		const agents = sessions.filter((s) => isBusy(s) || s.lastTurn !== null);
		if (!agents.length) continue;
		const busy = agents.some(isBusy);
		if (!busy && pulls.some((p) => p.worktreeId === key)) continue;
		const owner = sessions.find((s) => sessionId(s) === key) ?? agents[0];
		const title = (owner.sessionId && assignments.get(key)) || owner.title;
		activity.push({
			key,
			item: checkout(owner, title),
			agents,
			busy,
			trees: [],
			linked: undefined
		});
	}
	return {
		entries,
		unmanaged: chat.extraWorktrees?.filter((tree) => !tree.pull) ?? [],
		active: entries.filter((entry) => !past(entry)),
		history: entries.filter(past),
		ongoing: activity.filter((a) => a.busy),
		finished: activity.filter((a) => !a.busy),
		forItem(item: TeamItem) {
			const key = 'id' in item && item.pull ? '#' + item.pull : keyOf(item);
			// A saved comment can still refer to a checkout after its last push.
			return entries.find((entry) => entry.key === key) ?? group(chat, item, byTree);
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
