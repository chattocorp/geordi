import { error } from '@sveltejs/kit';
import {
	continueWorkspace,
	hub,
	archiveWorkspace,
	standings,
	tryUpdateWorkspace,
	workspaces
} from './app.ts';
import { repositoryThread } from '@geordi/upstream';
import { reportedPullUrl, teamWork } from './team-work.ts';
import { views, type PullActions } from './views.ts';
import type { ActionId } from './workspace-projection.ts';

// Explicit recovery must never create a new branch from the repository base.
export async function restoreMissingWorktree(id: string) {
	const domain = workspaces();
	const owner = domain.summary(id);
	if (
		owner.archivedAt ||
		owner.worktreeId !== id ||
		!owner.worktree?.branch ||
		!standings().state(id)?.missing
	)
		error(409, 'This worktree is no longer missing or cannot be restored.');
	const sessions = domain.sharing(id);
	if (sessions.some((s) => s.status === 'running' || hub().background(s.id).length))
		error(409, 'Wait for the agents in this worktree to finish.');
	const release = domain.hold(
		sessions.map((s) => s.id),
		'being restored'
	);
	try {
		const tree = await hub().request(
			{ kind: 'prepareWorktree', ...domain.ref(id), requireBranch: true },
			90_000
		);
		domain.record(id, { kind: 'worktree', ...tree });
		void standings().look(id);
	} finally {
		release();
	}
}

/** Use the checkout the person saw, even when the same teammate works on several PRs. */
export async function requestWorkspaceAction(
	id: string,
	prompt: string,
	action: ActionId,
	expected?: Pick<PullActions, 'number' | 'branch' | 'revision'>
) {
	const domain = workspaces();
	const session = domain.summary(id);
	if (
		action === 'retry' &&
		(session.archivedAt ||
			session.status !== 'idle' ||
			session.lastTurn !== 'failed' ||
			session.queuedActions?.includes(action))
	)
		error(409, 'This turn is no longer waiting for a retry.');
	// It takes a new Codex to use the new login, which would end what the old one has running.
	if (action === 'retry' && session.needsCodexLogin && hub().background(id).length)
		error(409, 'Stop its background tasks first, or wait for them to finish.');
	const root = domain.teamRoot(id);
	if (!root && !(expected && domain.isLegacyOwner(id))) {
		if (expected) error(409, 'This team is no longer available.');
		if (action === 'merge-upstream' && (await tryUpdateWorkspace(id))) return;
		return domain.send(id, prompt, null, [], action);
	}
	const { worktreeId: tree, team } = session;
	const member = team?.memberId ?? id;

	if (action === 'retry' && !expected && root) {
		// A failed session can predate the first Git report or share a checkout
		// with another failed session. Never resolve a Retry via the PR author.
		domain.postToTeam(root, prompt, [member], { worktree: tree, action });
		return;
	}

	const target = () => {
		const ribbon = views.pullActions(tree).read();
		if (
			expected &&
			(!ribbon ||
				ribbon.unreachable ||
				ribbon.number !== expected.number ||
				ribbon.branch !== expected.branch ||
				ribbon.revision !== expected.revision)
		)
			error(
				409,
				expected.number
					? 'The pull request changed. Try again from its card.'
					: 'The branch changed. Try again from its card.'
			);
		if (ribbon?.pending.includes(action)) return;
		if (expected && action === 'merge-upstream' && !ribbon?.actions.some((a) => a.id === action))
			error(409, 'Sync is no longer available for this checkout.');
		if (!ribbon?.number) {
			const branch = standings().state(tree)?.changes?.branch;
			return { recipient: member, reference: branch ? { worktree: tree, branch } : undefined };
		}
		const chat = domain.workspaceChat(root ?? id);
		const pull =
			chat &&
			teamWork(chat, (key) => standings().get(key)).pulls.find(
				(p) => p.number === ribbon.number && p.state === 'open' && p.worktreeId === tree
			);
		if (!pull?.recipientId) error(409, 'This pull request no longer has a unique worktree.');
		return {
			// Retry resumes the failed turn, even when a teammate created the PR.
			recipient: action === 'retry' ? member : pull.recipientId,
			reference: {
				pull: pull.number,
				...(pull.repoId && { repoId: pull.repoId }),
				worktreeId: tree
			}
		};
	};

	let destination = target();
	if (!destination) return;
	if (action === 'merge-upstream') {
		if (await tryUpdateWorkspace(id)) return;
		// Git can take time. Resolve the checkout again before asking an agent.
		destination = target();
		if (!destination) return;
	}
	if (!root) {
		if (!domain.isLegacyOwner(id)) error(409, 'This workspace changed. Try again.');
		return domain.send(id, prompt, null, [], action);
	}
	domain.postToTeam(root, prompt, [destination.recipient], {
		worktree: tree,
		reference: destination.reference,
		action
	});
}

// A previous PR can still name its author after the checkout has moved on.
// Only a unique, current checkout may follow the card onto a new branch.
export async function continueTeamWork({
	workspaceId,
	worktreeId,
	branch,
	pullNumber,
	repoId
}: {
	workspaceId: string;
	worktreeId: string;
	branch: string;
	pullNumber: string;
	repoId?: string;
}) {
	const domain = workspaces();
	const chat = domain.workspaceChat(workspaceId);
	if (!chat || domain.summary(workspaceId).archivedAt) error(409, 'No active team chat');
	const pull = teamWork(chat, (key) => standings().get(key)).pulls.find(
		(p) => p.number === pullNumber && p.repoId === repoId
	);
	if (!pull || pull.state === 'open' || pull.worktreeId !== worktreeId)
		error(409, 'This pull request no longer has a unique, finished checkout.');
	const state = standings().state(worktreeId);
	if (
		state?.missing ||
		state?.changes?.branch !== branch ||
		domain.summary(worktreeId).worktree?.branch !== branch
	)
		error(409, 'The checkout changed. Try again from Work.');
	await continueWorkspace(worktreeId, null, { branch, pullNumber });
}

/**
 * Puts a finished pull request's Work card away (FDR-029). Dismiss always leaves the checkout in place.
 * Archive also removes a merged branch's own clean worktree and archives its sessions.
 * A closed pull request leaves its worktree, which may hold the work that was given up.
 * The team's own checkout stays: removing it would end the team.
 * `shown` is the worktree the card had, if any: dismissing a card that had none must
 * never take a worktree that has since moved to its branch.
 */
export async function archiveTeamWork(
	id: string,
	number: string,
	shown: string | null,
	repoId?: string,
	mode: 'archive' | 'dismiss' = 'archive'
) {
	const domain = workspaces();
	const root = domain.teamRoot(id) ?? (domain.isLegacyOwner(id) ? id : undefined);
	const chat = root && domain.workspaceChat(root);
	if (!root || !chat) error(409, 'No active team chat');
	const work = teamWork(chat, (key) => standings().get(key));
	const pull = work.pulls.find((p) => p.number === number && p.repoId === repoId);
	// Only explicit reports matched to a team repository can be dismissed without
	// a branch record. Verify the upstream state and never touch a checkout here.
	if (!pull && mode === 'dismiss' && shown === null) {
		const report = work.reportedPulls?.find(
			(r) => !r.unmatched && r.number === number && r.repoId === repoId
		);
		const origin = report && reportedPullUrl(report.url)?.origin;
		if (origin) {
			const { pull: remote } = await repositoryThread(origin, 'pull', number);
			if (remote?.summary.state === 'merged' || remote?.summary.state === 'closed')
				return domain.archiveWork(root, number, repoId);
		}
	}
	if (!pull || pull.state === 'open')
		error(409, 'Only a merged or closed pull request can be archived.');
	if ((pull.worktreeId ?? null) !== shown) error(409, 'The checkout changed. Try again from Work.');
	const tree = mode === 'archive' && pull.state === 'merged' && pull.worktreeId;
	if (tree && tree !== domain.summary(root).worktreeId && !work.work.some((t) => t.id === tree))
		await archiveWorkspace(tree, false);
	domain.archiveWork(root, number, repoId);
}
