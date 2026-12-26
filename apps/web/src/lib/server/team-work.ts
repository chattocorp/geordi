import { teamPullSummary, teamPullKey } from '../review.ts';
import type { Changes, FileChange, PullRequest } from '@geordi/protocol';
import type { Standing, Standings } from './standings.ts';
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

export function reportedPullUrl(link: string) {
	const match = /^(https?:\/\/[^?#]+?)\/(?:pull|pulls|-\/merge_requests)\/(\d{1,10})\b/.exec(link);
	if (!match) return;
	const [url, origin, number] = match;
	return { url, origin, number };
}

type Known = Pick<Standings, 'address' | 'reported'> & {
	get: (id: string) => Standing | undefined | null;
};

/** Work is the team's worktrees, the pull requests of the branches they are or were on, and
 * those agents reported creating (FDR-029). A link in a message never makes a row: it can
 * only fill in where a known pull request lives. What has not been looked up yet is left out. */
export function teamWork({ replyCandidates, homeRepoId, ...chat }: Team, known: Known) {
	// Keep descriptions and check runs out of the comparison snapshots saved in chat drafts.
	const pullDetails: Partial<Record<string, PullRequest & { branch?: string }>> = {};
	const pulls = new Map<
		string,
		{
			number: string;
			repoId?: string;
			linkedUrl?: string;
			title: string;
			state: 'open' | 'closed' | 'merged';
			recipientId?: string;
			worktreeId?: string;
			/** Several worktrees are on its branch: then none of them is the one to act in. */
			worktreeIds?: string[];
			stats?: PullRequest['stats'];
			revision?: string;
			draft?: boolean;
			checks?: NonNullable<PullRequest['checks']>['state'];
			review?: PullRequest['review'];
			conflicts?: boolean;
			/** Known only because an agent reported creating it: not on a branch of a team worktree. */
			reported?: true;
			/** It was dismissed. Still known, for links in messages. */
			archived?: true;
		}
	>();
	const currentOwners = new Map<string, string | null>();
	const pastOwners = new Map<string, string | null>();
	/** Every worktree that is on the branch of a pull request now. */
	const currentTrees = new Map<string, string[]>();
	/** Where the team's repositories are, in lower case, and their IDs. */
	const urls = new Map<string, string | undefined>();
	const work = [];
	const extraWorktrees: {
		/** The checkout that reports it: `path` can be relative to that. */ owner: string;
		path: string;
		branch: string | null;
		pull?: string;
		repoId?: string;
	}[] = [];
	const sessions = chat.members.flatMap((m) => m.sessions ?? [m]);
	const owners = new Map<string, string>();
	for (const member of sessions) {
		const tree = member.worktreeId;
		if ((member.sessionId ?? member.id) !== tree) continue;
		owners.set(tree, member.id);
		const repo = member.repoId ? { repoId: member.repoId } : {};
		const keyFor = (number: string) => teamPullKey(number, member.repoId);
		const current = known.get(tree);
		const remote = current?.upstream;
		const changes = current?.changes;
		// The pull requests of earlier branches stay known while the forge is asked about a new one.
		const others = remote ? remote.others : current?.earlier;
		// Git and the forge answer separately. A local branch can track a differently named remote one.
		const branch = changes ? changes.branch : member.branch;
		const onBranch = branch === undefined || (remote?.localBranch ?? remote?.branch) === branch;
		// A checkout created outside Geordi has no safe target for local diffs,
		// terminals or actions. It can still have a reviewable upstream PR.
		if (!member.archived) {
			for (const { path, branch, upstream } of changes?.extraWorktrees ?? []) {
				const pull = others?.find((p) => p.state === 'open' && p.branch === (upstream ?? branch));
				extraWorktrees.push({
					...repo,
					owner: tree,
					path,
					branch,
					...(pull && { pull: pull.number })
				});
			}
		}
		// The daemon matches the current PR by head branch. The forge matches earlier branches
		// from this worktree's reflog. Count candidates before deduplicating the visible rows.
		if (!member.archived) {
			if (onBranch && remote?.pull && remote.pull.state !== 'unknown') {
				const key = keyFor(remote.pull.number);
				nominate(currentOwners, key, tree);
				currentTrees.set(key, [...(currentTrees.get(key) ?? []), tree]);
			}
			for (const other of others ?? []) {
				if (
					other.state !== 'unknown' &&
					(changes?.branches?.includes(other.branch) ??
						!changes?.extraBranches?.includes(other.branch))
				)
					nominate(pastOwners, keyFor(other.number), tree);
			}
		}
		if (remote?.repoUrl) urls.set(remote.repoUrl.replace(/\/$/, '').toLowerCase(), member.repoId);
		for (const pull of [remote?.pull, ...(others ?? [])]) {
			if (!pull) continue;
			const summary = teamPullSummary(pull);
			if (!summary) continue;
			const key = keyFor(pull.number);
			if (pull !== remote?.pull && pulls.has(key)) continue;
			pullDetails[key] = pull === remote?.pull ? { ...pull, branch: remote.branch } : pull;
			pulls.set(key, { ...repo, ...summary });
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
	/** Where the team first shared each PR: its place among those without a checkout. */
	const shared = new Map<string, number>();
	/** A report or a comparison gives a known PR its place. A link in prose is often
	 * background (an earlier fix, the base) and only fills in its address. */
	function remember(number: string, repoId?: string, url?: string, mention = false) {
		const key = teamPullKey(number, repoId);
		if (!mention && !shared.has(key)) shared.set(key, shared.size);
		const pull = pulls.get(key);
		if (!pull) return;
		// The message may be the only source of the address.
		if (url && !pullDetails[key]?.url) pull.linkedUrl = url;
		return key;
	}
	/** Whether a repository's address is yet to be learnt: a link may then still be the team's. */
	let unsure = false;
	for (const repoId of new Set(sessions.map((m) => m.repoId))) {
		const url = known.address(repoId ?? homeRepoId);
		if (url) urls.set(url.replace(/\/$/, '').toLowerCase(), repoId);
		else if (url === undefined && ![...urls.values()].includes(repoId)) unsure = true;
	}
	/** Reported pull requests that could not be looked up, or are in no repository of the team. */
	const unavailable = new Map<string, { number: string; url: string; repoId?: string }>();
	function linkPull(link: string, mention = false) {
		const match = reportedPullUrl(link);
		if (!match) return;
		const { url, origin, number } = match;
		// Never look up a foreign URL by its number in a repository of the team.
		if (!urls.has(origin.toLowerCase())) {
			if (!mention && !unsure) unavailable.set(url, { url, number });
			return;
		}
		const repoId = urls.get(origin.toLowerCase());
		const key = teamPullKey(number, repoId);
		if (!mention && !pulls.has(key)) {
			const pull = known.reported(origin, number);
			const summary = pull && teamPullSummary(pull);
			if (summary) {
				// The view is sent whole with each change: a long history must not carry its texts.
				const { body: _, ...details } = pull;
				pullDetails[key] = details;
				pulls.set(key, { ...(repoId && { repoId }), ...summary, reported: true });
			} else if (pull !== undefined && !chat.archivedPulls?.includes(key))
				unavailable.set(key, { url, number, repoId });
		}
		return remember(number, repoId, url, mention);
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
		else if (current === null) pull.worktreeIds = currentTrees.get(key);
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
		if (pull.state !== 'open' && chat.archivedPulls?.includes(key)) pull.archived = true;
	}
	return {
		...chat,
		work,
		...(unavailable.size && { unavailablePulls: [...unavailable.values()] }),
		// What the team shared comes first, in the order it was shared; then what only Git knows.
		pulls: [...pulls]
			.sort(([a], [b]) => (shared.get(a) ?? shared.size) - (shared.get(b) ?? shared.size))
			.map(([, pull]) => pull),
		pullDetails,
		...(extraWorktrees.length && { extraWorktrees })
	};
}
