import { SvelteMap } from 'svelte/reactivity';
import { problemOf } from '#lib/problem.ts';
import { follow } from '#lib/live.svelte.ts';
import type { Navigation, PullActions } from '#lib/server/views.ts';
import type { WorkspaceAction } from '@geordi/ui/actions';
import { enableWithReview, mergeWithReview } from './release-review.svelte.ts';
import { markReady, say, setAutoMerge, updateWorkspace } from '../../../routes/workspaces.remote';

export const pendingPullAction = new SvelteMap<string, WorkspaceAction['id']>();
// The command can confirm the merge before navigation or the workspace view catches up.
const mergedPull = new SvelteMap<string, string>();

export function pullActionPending(workspaceId: string, action: WorkspaceAction) {
	return (
		!!action.pullNumber &&
		(pendingPullAction.has(workspaceId) ||
			(action.id === 'merge-pull' && mergedPull.get(workspaceId) === action.pullNumber))
	);
}
export const progressOf = (workspace: Navigation['workspaces'][number]) =>
	pendingPullAction.get(workspace.id) ??
	(workspace.actions.some((action) => pullActionPending(workspace.id, action))
		? 'merge-pull'
		: workspace.activeAction);

export const reviewProblems = $state<Record<string, string | undefined>>({});

/** Follow only the checkout behind the displayed row, including work queued there. */
export function watchPullActions(key: () => string | undefined) {
	const live = follow<PullActions | null>('pullActions', key);
	return {
		get current() {
			const view = live.current;
			if (!view || view.id !== key() || live.error) return undefined;
			const command = pendingPullAction.get(view.id);
			const pending = view.actions
				.filter(
					(action) =>
						view.pending.includes(action.id) ||
						command === action.id ||
						(!command && pullActionPending(view.id, action))
				)
				.map((action) => action.id);
			return {
				...view,
				pending,
				disabled: !live.connected || !!command || !!view.unreachable,
				problem: reviewProblems[view.id]
			};
		},
		run(id: string, action: WorkspaceAction, view = live.current) {
			if (!view || view.id !== id) return;
			const { number, branch, revision } = view;
			return runPullAction(id, action, { number, branch, revision });
		},
		dismiss(id: string) {
			delete reviewProblems[id];
		}
	};
}

export async function runPullAction(
	workspaceId: string,
	action: WorkspaceAction,
	pull?: Pick<PullActions, 'number' | 'branch' | 'revision'>
) {
	const { pullNumber, prompt } = action;
	if (!pullNumber && !prompt) return;
	if (pendingPullAction.has(workspaceId) || pullActionPending(workspaceId, action)) return;
	pendingPullAction.set(workspaceId, action.id);
	delete reviewProblems[workspaceId];
	try {
		if (!pullNumber) {
			if (prompt && action.id === 'merge-upstream')
				await updateWorkspace({ workspaceId, prompt, pull });
			else if (prompt) await say({ workspaceId, text: prompt, action: action.id, pull });
			return;
		}
		if (action.id === 'merge-pull') {
			const result = await mergeWithReview(workspaceId, pullNumber);
			if (result === 'merged') mergedPull.set(workspaceId, pullNumber);
			return;
		}
		if (action.id === 'ready-for-review') await markReady({ workspaceId, pullNumber });
		else if (action.id === 'enable-auto-merge') await enableWithReview(workspaceId, pullNumber);
		else if (action.id === 'cancel-auto-merge')
			await setAutoMerge({ workspaceId, pullNumber, enabled: false });
	} catch (error) {
		reviewProblems[workspaceId] = problemOf(error, `Could not complete “${action.label}”`);
	} finally {
		pendingPullAction.delete(workspaceId);
	}
}
