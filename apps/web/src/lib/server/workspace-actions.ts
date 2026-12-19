import { error } from '@sveltejs/kit';
import { standings, tryUpdateWorkspace, workspaces } from './app.ts';
import { teamWork } from './team-work.ts';
import { views, type PullActions } from './views.ts';
import type { ActionId } from './workspace-projection.ts';

/** Use the checkout the person saw, even when the same teammate works on several PRs. */
export async function requestWorkspaceAction(
	id: string,
	prompt: string,
	action: ActionId,
	expected?: Pick<PullActions, 'number' | 'branch' | 'revision'>
) {
	const domain = workspaces();
	const root = domain.teamRoot(id);
	if (!root) {
		if (expected) error(409, 'This team is no longer available.');
		if (action === 'merge-upstream' && (await tryUpdateWorkspace(id))) return;
		return domain.send(id, prompt, null, [], action);
	}
	const { worktreeId: tree, team } = domain.summary(id);
	const member = team?.memberId ?? id;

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
		if (!ribbon?.number) {
			const branch = standings().state(tree)?.changes?.branch;
			return { recipient: member, reference: branch ? { worktree: tree, branch } : undefined };
		}
		const chat = domain.teamChat(root);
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
	domain.postToTeam(root, prompt, [destination.recipient], {
		worktree: tree,
		reference: destination.reference,
		action
	});
}
