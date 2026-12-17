import type { TeamReference } from '#lib/server/workspace-projection.ts';
import type { WorkspaceLive } from '#lib/server/views.ts';
import type { DiffScope } from './DiffWindow.svelte';

export type Chat = NonNullable<WorkspaceLive['chat']>;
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

export function isBusy(member: Member) {
	return !member.archived && (member.status === 'running' || !!member.backgroundCount);
}

export function isWorking(member: Member) {
	return isBusy(member) && !member.asking;
}

// A configured seat already exists before its first assignment. The initial
// session of the lead is the only one that belongs in the row from the start.
export function participates(session: Member, leadId: string) {
	return (
		!session.archived &&
		(sessionId(session) === leadId ||
			isBusy(session) ||
			session.asking ||
			session.lastTurn !== null)
	);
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

export function resolveReference(chat: Chat, ref: TeamReference) {
	if ('pull' in ref) return chat.pulls.find((pull) => matches(pull, ref));
	return chat.work.find((tree) => matches(tree, ref) && (!ref.scope || tree[ref.scope]));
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

// A PR can have no checkout, or several. A past owner need not be working
// on that PR any more, so only include teammates sharing a current checkout.
function group(chat: Chat, item: TeamItem) {
	const trees = 'id' in item ? [item] : chat.work.filter((tree) => tree.pull === item.number);
	const owner = ownerOf(chat, item);
	// A preset waiting for its first task has not contributed to this checkout.
	const agents: Member[] = [];
	for (const member of chat.members) {
		const here = sessionsOf(member).filter(
			(s) => !s.archived && trees.some((tree) => tree.id === s.worktreeId)
		);
		const active =
			here.find(isWorking) ??
			here.find(
				(s) => sessionId(s) === s.worktreeId || s.status === 'running' || s.lastTurn !== null
			);
		if (member === owner) agents.unshift(active ?? member);
		else if (active) agents.push(active);
	}
	const linked =
		'number' in item ? chat.extraWorktrees?.filter((tree) => tree.pull === item.number) : undefined;
	return { item, trees, agents, key: keyOf(item), linked };
}
export type WorkGroup = ReturnType<typeof group>;

/** One grouping for Work, History and the comparison picker. */
export function groupWork(chat: Chat, expanded?: Pull) {
	// A restored draft can refer to a PR no longer listed by the current checkouts.
	const pulls =
		expanded && !chat.pulls.some((p) => p.number === expanded.number)
			? [...chat.pulls, expanded]
			: chat.pulls;
	const entries = [...chat.work.filter((tree) => !tree.pull), ...pulls].map((item) =>
		group(chat, item)
	);
	const past = ({ item }: WorkGroup) =>
		'number' in item && (item.state === 'merged' || item.state === 'closed');
	return {
		entries,
		unmanaged: chat.extraWorktrees?.filter((tree) => !tree.pull) ?? [],
		active: entries.filter((entry) => !past(entry)),
		history: entries.filter(past),
		forItem(item: TeamItem) {
			const key = 'id' in item && item.pull ? '#' + item.pull : keyOf(item);
			// A saved comment can still refer to a checkout after its last push.
			return entries.find((entry) => entry.key === key) ?? group(chat, item);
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
