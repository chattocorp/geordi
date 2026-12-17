import { pullRevision } from '../review.ts';
import type { Changes, FileChange, PullRequest } from '@geordi/protocol';
import type { Standing } from './standings.ts';
import { UNTITLED, type createWorkspaces } from './workspaces.ts';
type Team = NonNullable<ReturnType<ReturnType<typeof createWorkspaces>['teamChat']>>;

/** Before the first commit the worktree and branch comparisons are identical. */
export function pendingFiles(changes: Changes) {
	if (!changes.uncommitted) return [];
	return changes.unmerged === false ? changes.files : changes.uncommittedFiles;
}

function lineCounts(files: FileChange[]) {
	return {
		added: files.reduce((sum, file) => sum + (file.added ?? 0), 0),
		removed: files.reduce((sum, file) => sum + (file.removed ?? 0), 0)
	};
}

function totals(files: FileChange[]) {
	return { files: files.length, ...lineCounts(files) };
}

/** A second distinct candidate makes a match ambiguous, regardless of iteration order. */
function nominate(owners: Map<string, string | null>, number: string, id: string) {
	const previous = owners.get(number);
	owners.set(number, previous === undefined || previous === id ? id : null);
}

/** Show known branch PRs first. A link posted by an agent can outlive
 * the checkout. It is a reference, never a claim about upstream state. */
export function teamWork(chat: Team, standing: (id: string) => Standing | undefined | null) {
	// Keep descriptions and check runs out of the comparison snapshots saved in chat drafts.
	const pullDetails: Partial<Record<string, PullRequest & { branch?: string }>> = {};
	const pulls = new Map<
		string,
		{
			number: string;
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
		}
	>();
	const currentOwners = new Map<string, string | null>();
	const pastOwners = new Map<string, string | null>();
	const urls = new Set<string>();
	const work = [];
	const extraWorktrees: { path: string; branch: string | null; pull?: string }[] = [];
	const sessions = chat.members.flatMap((m) => m.sessions ?? [m]);
	const owners = new Map<string, string>();
	for (const member of sessions) {
		const tree = member.worktreeId;
		if ((member.sessionId ?? member.id) !== tree) continue;
		owners.set(tree, member.id);
		const current = standing(tree);
		const remote = current?.upstream;
		const changes = current?.changes;
		// Git and the forge answer separately. A local branch can track a differently named remote one.
		const onBranch = !changes || (remote?.localBranch ?? remote?.branch) === changes.branch;
		// A checkout created outside Geordi has no safe target for local diffs,
		// terminals or actions. It can still have a reviewable upstream PR.
		if (!member.archived) {
			for (const { path, branch, upstream } of changes?.extraWorktrees ?? []) {
				const pull = remote?.others?.find(
					(p) => p.state === 'open' && p.branch === (upstream ?? branch)
				);
				extraWorktrees.push({ path, branch, ...(pull && { pull: pull.number }) });
			}
		}
		// The daemon matches the current PR by head branch. The forge matches earlier branches
		// from this worktree's reflog. Count candidates before deduplicating the visible rows.
		if (remote && !member.archived) {
			if (onBranch && remote.pull && remote.pull.state !== 'unknown')
				nominate(currentOwners, remote.pull.number, tree);
			for (const other of remote.others ?? []) {
				if (
					other.state !== 'unknown' &&
					(changes?.branches?.includes(other.branch) ??
						!changes?.extraBranches?.includes(other.branch))
				)
					nominate(pastOwners, other.number, tree);
			}
		}
		if (remote?.repoUrl) urls.add(remote.repoUrl.replace(/\/$/, ''));
		for (const pull of [remote?.pull, ...(remote?.others ?? [])]) {
			if (!pull || pull.state === 'unknown') continue;
			if (pull !== remote?.pull && pulls.has(pull.number)) continue;
			pullDetails[pull.number] = pull === remote?.pull ? { ...pull, branch: remote.branch } : pull;
			pulls.set(pull.number, {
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
		if (pull?.state !== 'open') {
			if (!files.length && !unpushed) continue;
			if (pull && pull.state !== 'unknown' && !changes.uncommitted && !unpushed) continue;
		}
		const pending =
			changes.uncommitted && (pull?.state === 'open' || unpushed)
				? pendingFiles(changes)
				: undefined;
		// Keep each comparison selectable. Only share the branch counts when both
		// ends match, including before the first push on older daemons.
		const branchStats = totals(files);
		const unpushedStats = outgoing && totals(outgoing.files);
		const sameDiff =
			!changes.uncommitted &&
			(outgoing?.fromFork ?? changes.unpushed === null) &&
			unpushedStats?.files === branchStats.files &&
			unpushedStats.added === branchStats.added &&
			unpushedStats.removed === branchStats.removed;
		work.push({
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
			...branchStats,
			pull: pull?.state === 'open' ? pull.number : null,
			// Git's safety check counts both paths of a rename. The diff shows a single file.
			uncommitted: pending?.length || changes.uncommitted,
			...(pending && pending !== files && { uncommittedStats: lineCounts(pending) }),
			unpushed,
			...(unpushedStats && !sameDiff && { unpushedStats })
		});
	}
	// A creation report can identify a teammate on a shared branch or fill a
	// gap, e.g. for a manually created worktree.
	const creators = new Map<string, string | null>();
	function numberOf(link: string) {
		for (const url of urls) {
			if (!link.startsWith(url + '/')) continue;
			const number = /^(?:pull|pulls|-\/merge_requests)\/(\d+)\b/.exec(
				link.slice(url.length + 1)
			)?.[1];
			if (number) return number;
		}
	}
	const posts = chat.posts.map((post): typeof post & { linkedPulls?: string[] } => {
		const linked = new Set<string>();
		if (post.author)
			for (const link of post.createdPulls ?? []) {
				const number = numberOf(link);
				if (number) {
					nominate(creators, number, post.author);
					linked.add(number);
				}
			}
		for (const match of post.text.matchAll(/https?:\/\/[^\s<>()]+/g)) {
			const number = numberOf(match[0]);
			if (number) linked.add(number);
		}
		// A short reference can only select a PR this team already knows.
		for (const match of post.text.matchAll(/(?:^|\s)#(\d+)\b/g)) {
			if (pulls.has(match[1])) linked.add(match[1]);
		}
		if (post.reference && 'pull' in post.reference) linked.add(post.reference.pull);
		for (const number of linked) {
			if (!pulls.has(number))
				pulls.set(number, { number, title: 'Shared in chat', state: 'linked' });
		}
		if (post.reference && 'pull' in post.reference) linked.delete(post.reference.pull);
		return linked.size ? { ...post, linkedPulls: [...linked] } : post;
	});
	for (const [number, pull] of pulls) {
		// Don't break a tie between current checkouts using an older checkout.
		const current = currentOwners.get(number);
		const tree = current === undefined ? pastOwners.get(number) : current;
		if (current) pull.worktreeId = current;
		const creator = creators.get(number);
		const teammate =
			creator &&
			sessions.find((m) => m.id === creator && !m.archived && (!tree || m.worktreeId === tree));
		const recipient = teammate ? teammate.id : tree && owners.get(tree);
		if (recipient) pull.recipientId = recipient;
	}
	return {
		...chat,
		posts,
		work,
		pulls: [...pulls.values()],
		pullDetails,
		...(extraWorktrees.length && { extraWorktrees })
	};
}
