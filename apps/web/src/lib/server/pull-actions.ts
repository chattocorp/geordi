import type { MergeCandidate, WorktreeRef } from '@geordi/protocol';
import type { WorkspaceAction } from '@geordi/ui/actions';
import * as upstream from '@geordi/upstream';
import { hub, standings, upstreamMayHaveChanged, workspaces } from './app.ts';

/**
 * Acting on the pull request of the branch a worktree is on. The forge does it itself
 * (ADR-018); the daemon says which branch that is, and looks at what would be merged.
 */

/** How long someone waits to hear how it went. */
const TIMEOUT_MS = 60_000;

/** Does `work`, shown as `action` under way in the worktree until it is over. */
function acting<T>(ref: WorktreeRef, action: WorkspaceAction['id'], work: () => Promise<T>) {
	return hub().during(ref.worktreeId, action, async () => {
		let timer: NodeJS.Timeout | undefined;
		const tooLong = new Promise<never>((_, reject) => {
			timer = setTimeout(() => reject(new Error('The forge did not answer')), TIMEOUT_MS);
		});
		try {
			return await Promise.race([work(), tooLong]);
		} finally {
			clearTimeout(timer);
		}
	});
}

const branchOf = (ref: WorktreeRef) => hub().request({ kind: 'upstreamBranch', ...ref });

const reviewOf =
	(ref: WorktreeRef, auto: boolean, confirmation?: string) => (candidate: MergeCandidate) =>
		hub().request({ kind: 'reviewMerge', ...ref, candidate, auto, confirmation }, TIMEOUT_MS);

/** Merges a workspace's pull request, or says what a person has to confirm first. */
export async function mergePull(id: string, pullNumber: string, confirmation?: string) {
	const ref = workspaces().ref(id);
	const status = await acting(ref, 'merge-pull', async () =>
		upstream.mergePull(await branchOf(ref), pullNumber, reviewOf(ref, false, confirmation))
	);
	// A queue acknowledgment alone doesn't tell us the new standing.
	if (status === 'queued') await upstreamMayHaveChanged(id);
	else if (status === 'merged') {
		// Known at once: the look after it must not announce itself, or the ribbon would
		// hold on to the standing from before the merge until the forge has answered.
		standings().merged(ref.worktreeId, pullNumber);
		void standings().look(ref.worktreeId, { fresh: true });
		// The merge is a new commit upstream: fetching it lets every workspace of the
		// repository see it (their watchers notice the refs change). Not waited for.
		hub()
			.request({ kind: 'fetchUpstream', repoPath: ref.repoPath }, TIMEOUT_MS)
			.catch((cause) => console.warn(`could not fetch ${ref.repoPath}: ${cause.message}`));
	}
	return status;
}

/** Turns auto-merge of a workspace's pull request on or off, or says what to confirm first. */
export async function setAutoMerge(
	id: string,
	pullNumber: string,
	enabled: boolean,
	confirmation?: string
) {
	const ref = workspaces().ref(id);
	try {
		return await acting(ref, enabled ? 'enable-auto-merge' : 'cancel-auto-merge', async () =>
			upstream.setAutoMerge(
				await branchOf(ref),
				{ pullNumber, enabled },
				reviewOf(ref, true, confirmation)
			)
		);
	} finally {
		void upstreamMayHaveChanged(id);
	}
}

/** Marks a workspace's draft pull request ready for review. */
export async function markReady(id: string, pullNumber: string) {
	const ref = workspaces().ref(id);
	try {
		await acting(ref, 'ready-for-review', async () =>
			upstream.markReady(await branchOf(ref), pullNumber)
		);
	} finally {
		void upstreamMayHaveChanged(id);
	}
}
