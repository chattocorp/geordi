import { pullRevision, teamPullKey } from '../review.ts';
import type { Changes, FileChange, PullRequest } from '@geordi/protocol';
import type { Standing } from './standings.ts';
import { UNTITLED, type createWorkspaces } from './workspaces.ts';
type Team = NonNullable<ReturnType<ReturnType<typeof createWorkspaces>['teamChat']>>;

/** Before the first commit the worktree and branch comparisons are identical. */
export function pendingFiles(changes: Changes) {
	if (!changes.uncommitted) return [];
	return changes.unmerged === false ? changes.files : changes.uncommittedFiles;
}

function totals(files: FileChange[]) {
	return {
		files: files.length,
		added: files.reduce((sum, file) => sum + (file.added ?? 0), 0),
		removed: files.reduce((sum, file) => sum + (file.removed ?? 0), 0)
	};
}

/** A second distinct candidate makes a match ambiguous, regardless of iteration order. */
function nominate(owners: Map<string, string | null>, number: string, id: string) {
	const previous = owners.get(number);
	owners.set(number, previous === undefined || previous === id ? id : null);
}

/** Show known branch PRs first. A link posted by an agent can outlive
 * the checkout. It is a reference, never a claim about upstream state. */
export function teamWork(
	{ replyCandidates, ...chat }: Team,
	standing: (id: string) => Standing | undefined | null
) {
	// Keep descriptions and check runs out of the comparison snapshots saved in chat drafts.
	const pullDetails: Partial<Record<string, PullRequest & { branch?: string }>> = {};
	const pulls = new Map<
		string,
		{
			number: string;
			repoId?: string;
			linkedUrl?: string;
			title: string;
			state: 'linked' | 'open' | 'closed' | 'merged';
			recipientId?: string;
			worktreeId?: string;
			stats?: PullRequest['stats'];
			revision?: string;
			draft?: boolean;
			checks?: NonNullable<PullRequest['checks']>['state'];
			review?: PullRequest['review'];
			conflicts?: boolean;
			/** Only linked so far: a team worktree's pull requests are still being asked for. */
			checking?: true;
			/** Its Work card was put away. Still known, for links in messages. */
			archived?: true;
		}
	>();
	const currentOwners = new Map<string, string | null>();
	const pastOwners = new Map<string, string | null>();
	const urls = new Map<string, string | undefined>();
	const work = [];
	const extraWorktrees: { path: string; branch: string | null; pull?: string; repoId?: string }[] =
		[];
	const sessions = chat.members.flatMap((m) => m.sessions ?? [m]);
	const owners = new Map<string, string>();
	/** Repositories with a team worktree the forge has not answered about yet. */
	const asking = new Set<string | undefined>();
	for (const member of sessions) {
		const tree = member.worktreeId;
		if ((member.sessionId ?? member.id) !== tree) continue;
		owners.set(tree, member.id);
		const repo = member.repoId ? { repoId: member.repoId } : {};
		const keyFor = (number: string) => teamPullKey(number, member.repoId);
		const current = standing(tree);
		const remote = current?.upstream;
		const changes = current?.changes;
		// The pull requests of earlier branches stay known while the forge is asked about a new one.
		const others = remote ? remote.others : current?.earlier;
		// Until the forge answers, a PR the chat names may still be one of these.
		if (!member.archived && (!current || current.earlier)) asking.add(member.repoId);
		// Git and the forge answer separately. A local branch can track a differently named remote one.
		const branch = changes ? changes.branch : member.branch;
		const onBranch = branch === undefined || (remote?.localBranch ?? remote?.branch) === branch;
		// A checkout created outside Geordi has no safe target for local diffs,
		// terminals or actions. It can still have a reviewable upstream PR.
		if (!member.archived) {
			for (const { path, branch, upstream } of changes?.extraWorktrees ?? []) {
				const pull = others?.find((p) => p.state === 'open' && p.branch === (upstream ?? branch));
				extraWorktrees.push({ ...repo, path, branch, ...(pull && { pull: pull.number }) });
			}
		}
		// The daemon matches the current PR by head branch. The forge matches earlier branches
		// from this worktree's reflog. Count candidates before deduplicating the visible rows.
		if (!member.archived) {
			if (onBranch && remote?.pull && remote.pull.state !== 'unknown')
				nominate(currentOwners, keyFor(remote.pull.number), tree);
			for (const other of others ?? []) {
				if (
					other.state !== 'unknown' &&
					(changes?.branches?.includes(other.branch) ??
						!changes?.extraBranches?.includes(other.branch))
				)
					nominate(pastOwners, keyFor(other.number), tree);
			}
		}
		if (remote?.repoUrl) urls.set(remote.repoUrl.replace(/\/$/, ''), member.repoId);
		for (const pull of [remote?.pull, ...(others ?? [])]) {
			if (!pull || pull.state === 'unknown') continue;
			const key = keyFor(pull.number);
			if (pull !== remote?.pull && pulls.has(key)) continue;
			pullDetails[key] = pull === remote?.pull ? { ...pull, branch: remote.branch } : pull;
			pulls.set(key, {
				...repo,
				number: pull.number,
				title: pull.title,
				stats: pull.stats,
				state: pull.state,
				revision: pullRevision(pull),
				...(pull.state === 'open' && {
					draft: pull.draft,
					checks: pull.checks?.state,
					review: pull.review,
					conflicts: pull.conflicts
				})
			});
		}
		if (!changes || member.archived) continue;
		const pull = onBranch ? remote?.pull : null;
		const { files, outgoing } = changes;
		const unpushed = changes.unpushed ?? outgoing?.commits ?? null;
		// Keep the checkout attached to an open PR even after the last push. A
		// completed PR, on the other hand, only leaves new local work behind.
		if (pull?.state !== 'open' && !changes.uncommitted && !unpushed) {
			if (!files.length || pull?.state === 'merged' || pull?.state === 'closed') continue;
		}
		const pending =
			changes.uncommitted && (pull?.state === 'open' || unpushed)
				? pendingFiles(changes)
				: undefined;
		work.push({
			...repo,
			id: tree,
			...(tree !== member.id && { recipientId: member.id }),
			name: member.name,
			title:
				files.length === 1
					? files[0].path
					: member.title === UNTITLED
						? 'Local changes'
						: member.title,
			branch: changes.branch ?? 'Detached HEAD',
			...totals(files),
			pull: pull?.state === 'open' ? pull.number : null,
			// Git's safety check counts both paths of a rename. The diff shows a single file.
			uncommitted: pending?.length || changes.uncommitted,
			unpushed
		});
	}
	// A creation report can identify a teammate on a shared branch or fill a
	// gap, e.g. for a manually created worktree.
	const creators = new Map<string, string | null>();
	/** Where the team first shared each PR: its card's place, whether the forge has answered yet or not. */
	const shared = new Map<string, number>();
	/** Only what the team opened or pointed a post at becomes work. A link in a
	 * message is often background (an earlier fix, the base): it only fills in
	 * the address of work already known. */
	function remember(number: string, repoId?: string, url?: string, onlyKnown = false) {
		const key = teamPullKey(number, repoId);
		if (!onlyKnown && !shared.has(key)) shared.set(key, shared.size);
		if (!pulls.has(key)) {
			if (onlyKnown) return;
			const checking = asking.has(repoId);
			pulls.set(key, {
				...(repoId && { repoId }),
				number,
				title: checking ? 'Pull request' : 'Shared in chat',
				state: 'linked',
				...(checking && { checking })
			});
		}
		// The message may be the only source of the address, even for a known PR.
		if (url && !pullDetails[key]?.url) pulls.get(key)!.linkedUrl = url;
		return key;
	}
	function linkPull(link: string, onlyKnown = false) {
		for (const [url, repoId] of urls) {
			if (!link.startsWith(url + '/')) continue;
			const path = /^(?:pull|pulls|-\/merge_requests)\/(\d+)\b/.exec(link.slice(url.length + 1));
			if (path) return remember(path[1], repoId, url + '/' + path[0], onlyKnown);
		}
	}
	for (const post of chat.posts) {
		if (post.author)
			for (const link of post.createdPulls ?? []) {
				const key = linkPull(link);
				if (key) nominate(creators, key, post.author);
			}
		if (post.reference && 'pull' in post.reference)
			remember(post.reference.pull, post.reference.repoId);
	}
	const discover = (text: string) => {
		for (const match of text.matchAll(/https?:\/\/[^\s<>()]+/g)) linkPull(match[0], true);
	};
	for (const text of replyCandidates) discover(text);
	for (const post of chat.posts) discover(post.text);
	for (const [key, pull] of pulls) {
		// Don't break a tie between current checkouts using an older checkout.
		const current = currentOwners.get(key);
		const tree = current === undefined ? pastOwners.get(key) : current;
		if (current) pull.worktreeId = current;
		const creator = creators.get(key);
		const teammate =
			creator &&
			sessions.find(
				(m) =>
					m.id === creator &&
					m.repoId === pull.repoId &&
					!m.archived &&
					(!tree || m.worktreeId === tree)
			);
		const recipient = teammate ? teammate.id : tree && owners.get(tree);
		if (recipient) pull.recipientId = recipient;
		if (pull.state === 'merged' && chat.archivedPulls?.includes(key)) pull.archived = true;
	}
	return {
		...chat,
		work,
		// What the team shared comes first, in the order it was shared; then what only Git knows.
		pulls: [...pulls]
			.sort(([a], [b]) => (shared.get(a) ?? shared.size) - (shared.get(b) ?? shared.size))
			.map(([, pull]) => pull),
		pullDetails,
		...(extraWorktrees.length && { extraWorktrees })
	};
}
