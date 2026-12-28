import { neutralFrame } from '@geordi/ui/outline';
import { resolve } from '$app/paths';
import { countChecks, type PullRequest } from '@geordi/protocol';
import type { ThreadCheck } from '@geordi/upstream';
import type { LinkedIssue } from '#lib/server/linked-issues.ts';
import type { TeamReference } from '#lib/server/workspace-projection.ts';
import type { WorkspaceLive } from '#lib/server/views.ts';
import type { DiffScope } from './DiffWindow.svelte';

export type Chat = Omit<NonNullable<WorkspaceLive['chat']>, 'issues'> & {
	/** The view adds how they stand to the links. */
	issues?: LinkedIssue[];
};
type LinkedPull = { summary: PullRequest; head?: string | null; checks?: ThreadCheck[] };
export type LoadThread = (args: { id: string; kind: 'pull'; number: string; head?: string }) => {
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

/** Resolve only work that belongs to this chat. A missing target opens the Outline.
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

/** Whether something still runs in its checkout, if only a command in the background. */
export function isBusy(member: Member) {
	return isActive(member) || (!member.archived && !!member.backgroundCount);
}

/** Whether it is in a turn, or a subagent of its is still at work. */
export function isActive(member: Member) {
	return !member.archived && (member.status === 'running' || !!member.subagentCount);
}

export function isWorking(member: Member) {
	return isActive(member) && !member.asking;
}

/** Who works or worked in a checkout: those at work first, then those waiting for an answer.
 * A teammate nobody has given work there yet has a session too, but no turn. */
export function crewOf(agents: Member[]) {
	return agents
		.filter((m) => isActive(m) || m.lastTurn !== null)
		.toSorted(
			(a, b) =>
				Number(isWorking(b)) - Number(isWorking(a)) || Number(isActive(b)) - Number(isActive(a))
		);
}

/** As many as fit in `room`, and how many are left. `chosen` is always among them, also if it
 * has not worked there. */
export function crewShown(agents: Member[], room: number, chosen?: string) {
	const crew = crewOf(agents);
	const current = agents.find((m) => sessionId(m) === chosen);
	if (current && !crew.includes(current)) crew.push(current);
	// One left over would take as much room as its avatar.
	if (crew.length <= room) return { shown: crew, more: 0 };
	const shown = crew.slice(0, room - 1);
	if (current && !shown.includes(current)) shown[shown.length - 1] = current;
	return { shown, more: crew.length - shown.length };
}

export function pullLabel(number: string, repoId?: string) {
	return (repoId ?? '') + '#' + number;
}

// A teammate has one name, but can have a different session in each checkout.
export function teamRoster({
	legacy,
	members: team,
	worktrees = [],
	work,
	pulls,
	extraWorktrees
}: Chat) {
	const members = new Map(team.map((m) => [m.id, m]));
	const all = team.flatMap(sessionsOf);
	const sessions = new Map(all.map((s) => [sessionId(s), s]));
	const liveSessions = all.filter((s) => !s.archived);
	const owners = liveSessions
		.filter((s) => sessionId(s) === s.worktreeId)
		.sort((a, b) => worktrees.indexOf(a.worktreeId) - worktrees.indexOf(b.worktreeId));
	const byTree = Map.groupBy(liveSessions, (s) => s.worktreeId);
	const ordered = pulls.toSorted((a, b) => Number(b.state === 'open') - Number(a.state === 'open'));
	// A dismissed PR can still own a checkout and its Continue and Archive actions.
	const history = ordered.filter((p) => !p.archived);
	const byPull = new Map(history.map((p) => [keyOf(p), p]));
	const localById = new Map(work.map((t) => [t.id, t]));
	const pullKey = (tree: Tree | ExtraTree) => tree.pull && pullLabel(tree.pull, tree.repoId);
	const attached = (tree: Tree | ExtraTree) => byPull.get(pullKey(tree) ?? '');

	// An explicit local comparison wins. Otherwise prefer the current open PR
	// over a finished one, even when it has been dismissed.
	const linkedByTree = new Map<string, Pull>();
	for (const pull of ordered) {
		for (const tree of pull.worktreeId ? [pull.worktreeId] : (pull.worktreeIds ?? []))
			if (!linkedByTree.has(tree)) linkedByTree.set(tree, pull);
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
	// A dismissed PR can still supply Continue and Archive on its checkout.
	const finished = ordered.filter((p) => p.state !== 'open' && (!p.archived || treeFor(p)));
	const extras = (extraWorktrees ?? []).map((extra) => ({ ...extra, linked: attached(extra) }));
	const treesFor = Map.groupBy(work, pullKey);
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
		/** A classic workspace: its agents share a checkout, and nobody leads them. */
		legacy: !!legacy,
		members,
		owners,
		history,
		finished,
		linkedByTree,
		byTree,
		treeFor,
		checkoutsFor,
		checkouts,
		extras,
		treesFor,
		localById,
		sessions,
		sessionLabel,
		nameOf: (id: string) => members.get(id)?.name ?? 'Former member',
		live: all.some(isActive),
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

// The Changes pane and the diff toolbar always offer the same comparisons.
export function reviewScopes(work: Work, item: TeamItem, scope?: DiffScope) {
	const { item: parent, trees: related } = work.forItem(item);
	const scopeKey = (entry: TeamItem, part?: DiffScope) => keyOf(entry) + ':' + (part ?? '');
	function choice(entry: TeamItem, label: string, part?: DiffScope) {
		return { value: scopeKey(entry, part), label, entry, part };
	}

	const choices = [
		choice(
			parent,
			'number' in parent ? 'PR ' + pullLabel(parent.number, parent.repoId) : 'Worktree'
		)
	];
	for (const work of related) {
		const prefix = related.length > 1 ? work.name + ' · ' : '';
		if ('number' in parent) choices.push(choice(work, prefix + 'Worktree'));
		for (const part of pendingScopes) {
			if (work[part] || (scope === part && keyOf(work) === keyOf(item)))
				choices.push(
					choice(work, prefix + (part === 'unpushed' ? 'Unpushed' : 'Uncommitted'), part)
				);
		}
	}
	return { choices, value: scopeKey(item, scope) };
}

export function scopeTitle(scope?: DiffScope) {
	if (scope === 'unpushed') return 'Unpushed commits';
	if (scope === 'uncommitted') return 'Uncommitted changes';
}

export function ownerOf(chat: Chat, item: TeamItem) {
	const owner = item.recipientId ?? ('id' in item ? item.id : undefined);
	return chat.members.find((m) => !m.archived && m.id === owner);
}

/** What the team's changes can be compared by: each pull request with the checkouts on its
 * branch, and each checkout with changes that has none. */
export function groupWork(chat: Chat, selected?: TeamItem, roster = teamRoster(chat)) {
	const group = (item: TeamItem) => ({
		item,
		key: keyOf(item),
		trees: 'id' in item ? [item] : (roster.treesFor.get(keyOf(item)) ?? [])
	});
	const pull = selected && 'number' in selected ? selected : undefined;
	const current = pull && chat.pulls.find((p) => keyOf(p) === keyOf(pull));
	// A saved PR can outlive its checkout. Only a current branch match may claim one.
	// Reviewing a reported PR does not make it the team's.
	const saved = pull && !current && !pull.reported ? [{ ...pull, worktreeId: undefined }] : [];
	const entries = [
		...chat.work.filter((tree) => !tree.pull),
		...chat.pulls.filter((p) => !p.archived && !p.reported),
		...saved
	].map(group);
	// Follow the selected checkout across pushes, branch changes and new PRs.
	function follow(tree: Tree) {
		const owner = roster.owners.find((s) => s.worktreeId === tree.id);
		return roster.localById.get(tree.id) ?? (owner ? checkout(owner, owner.title) : tree);
	}
	return {
		entries,
		selected: selected && 'id' in selected ? follow(selected) : (current ?? pull),
		forItem(item: TeamItem) {
			const key = 'id' in item && item.pull ? pullLabel(item.pull, item.repoId) : keyOf(item);
			// A saved comment can still refer to a checkout after its last push.
			return entries.find((entry) => entry.key === key) ?? group(item);
		}
	};
}
export type Work = ReturnType<typeof groupWork>;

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
