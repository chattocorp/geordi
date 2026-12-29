import { createHash } from 'node:crypto';
import type { Thread } from 'forges';
import type { CheckCounts, FileChange, PullCheck, PullRequest } from '@geordi/protocol';
import { forges } from './registry.ts';

export type PullFile = FileChange & { patch?: string; binary?: boolean; context?: string };

const fileStatus = {
	added: 'added',
	removed: 'deleted',
	renamed: 'renamed',
	copied: 'added',
	modified: 'modified',
	changed: 'modified'
} as const;

/** Read the upstream comparison, including the original changes of a merged pull request. */
export async function pullFiles(
	remote: string,
	number: string,
	revision: string,
	context?: (version: string, path: string, blob: string) => string
) {
	const found = (await forges()).parseUrl(remote);
	if (!found) throw new Error('This repository has no origin on a forge Geordi knows.');
	const { provider, repo } = found;
	if (!provider.can('threads.files', 'pull_request'))
		throw new Error('This forge cannot list the files changed in a pull request.');
	const listing = provider.threads.files(
		{ forge: repo.forge, instance: repo.instance, repo, kind: 'pull_request', number },
		{ perPage: 100 }
	);
	const files: PullFile[] = [];
	for await (const file of listing) {
		// The patch captures changes to the comparison. Where no patch is available, a new PR
		// revision can change what was reviewed even when the file's head blob is the same.
		const version = createHash('sha256')
			.update(
				JSON.stringify([
					file.status,
					file.previousPath,
					file.additions,
					file.deletions,
					file.sha,
					file.patch || revision
				])
			)
			.digest('hex');
		files.push({
			path: file.path,
			status: fileStatus[file.status],
			from: file.previousPath,
			added: file.additions ?? null,
			removed: file.deletions ?? null,
			version,
			patch: file.patch,
			binary: file.isBinary,
			// A new or deleted file already has all its lines in the patch.
			...(context &&
				file.patch &&
				!file.isBinary &&
				file.sha &&
				/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(file.sha) &&
				(file.status === 'modified' || file.status === 'changed' || file.status === 'renamed') && {
					context: context(version, file.path, file.sha)
				})
		});
	}
	return {
		files,
		warning: listing.warnings.length
			? 'The upstream forge may have returned an incomplete diff.'
			: null
	};
}

/**
 * Whether an open pull request conflicts with its base. `forges` does not say, so we read
 * the forge's own answer, which comes with the full pull request: GitHub's `mergeable_state`
 * (`mergeable` is false for other reasons too), GitLab's `has_conflicts`, and Gitea's and
 * Forgejo's `mergeable` (false for every draft too). `undefined` where there is no telling
 * (GitHub works it out lazily, and says on a later ask).
 */
export function conflictsOf(thread: Thread): boolean | undefined {
	if (thread.state !== 'open' || !thread.raw || typeof thread.raw !== 'object') return;
	const raw = thread.raw as Record<string, unknown>;
	if (typeof raw.mergeable_state === 'string')
		return raw.mergeable_state === 'unknown' ? undefined : raw.mergeable_state === 'dirty';
	if (typeof raw.has_conflicts === 'boolean') return raw.has_conflicts;
	if (raw.mergeable === 'CONFLICTING') return true;
	if (raw.mergeable === 'MERGEABLE') return false;
	if (typeof raw.mergeable === 'boolean')
		return !raw.mergeable && thread.isDraft ? undefined : !raw.mergeable;
}

/**
 * What else keeps an open pull request from being merged, as GitHub says: its GraphQL
 * `mergeStateStatus`, or the REST API's `mergeable_state`. Other forges don't say.
 */
function mergeStateOf(thread: Thread): string | undefined {
	if (thread.state !== 'open' || !thread.raw || typeof thread.raw !== 'object') return;
	const raw = thread.raw as { mergeStateStatus?: unknown; mergeable_state?: unknown };
	return String(raw.mergeStateStatus ?? raw.mergeable_state ?? '').toLowerCase();
}

/**
 * Whether the forge is still working out if an open pull request can be merged: GitHub's
 * `mergeable` (GraphQL) or `mergeable_state` (REST) is `unknown`, and so is the
 * `mergeStateStatus` that `mergeStateOf` reads. Forgejo and Gitea say `mergeable: false`
 * for that moment, as they do for a conflict. They say on a later ask.
 */
export function mergeUnknown(thread: Thread): boolean {
	if (thread.state !== 'open' || !thread.raw || typeof thread.raw !== 'object') return false;
	const raw = thread.raw as Record<string, unknown>;
	if (raw.mergeable === false && raw.mergeable_state === undefined) return !!conflictsOf(thread);
	return [raw.mergeable, raw.mergeable_state, raw.mergeStateStatus].some(
		(value) => typeof value === 'string' && value.toLowerCase() === 'unknown'
	);
}

/**
 * A pull request read while its forge was still working out whether it can be merged
 * (`mergeUnknown`), with what was known of that before: not knowing for a moment does not
 * make it mergeable.
 */
export function withKnownMergeability(read: PullRequest, known: PullRequest | null): PullRequest {
	if (known?.number !== read.number) return read;
	const { conflicts, blocked } = known;
	return { ...(conflicts !== undefined && { conflicts }), ...(blocked && { blocked }), ...read };
}

/**
 * The last commit that a merged pull request took in. Local branches at that commit are
 * deleted without another look, so it must never be a later one. Forgejo and Gitea report
 * the tip of the branch, with what was pushed since the merge, until the branch is deleted:
 * from then on, the pull request's own ref, which a push does not move.
 */
function mergedHeadOf(thread: Thread): string | undefined {
	if (thread.state !== 'merged') return undefined;
	const { forge } = thread.ref;
	const { head } = (thread.raw ?? {}) as { head?: { ref?: string } };
	if ((forge === 'forgejo' || forge === 'gitea') && !head?.ref?.startsWith('refs/pull/'))
		return undefined;
	return thread.branches?.head.sha;
}

export type GitHubPull = {
	autoMergeRequest?: { enabledAt: string } | null;
	viewerCanEnableAutoMerge?: boolean;
	viewerCanDisableAutoMerge?: boolean;
	repository?: {
		squashMergeAllowed: boolean;
		mergeCommitAllowed: boolean;
		rebaseMergeAllowed: boolean;
	};
};

/** Boils a pull request down to what the workspace shows. */
export function summarise(
	thread: Thread,
	{
		counts,
		items,
		otherChecks,
		commitChecks
	}: { counts?: CheckCounts; items?: PullCheck[] } & Pick<
		PullRequest,
		'otherChecks' | 'commitChecks'
	> = {}
): PullRequest {
	const reviews = thread.reviewers.map((reviewer) => reviewer.state);
	const decision = (thread.raw as { reviewDecision?: string } | null)?.reviewDecision;
	if (decision === 'APPROVED') reviews.push('approved');
	if (decision === 'CHANGES_REQUESTED') reviews.push('changes_requested');
	if (decision === 'REVIEW_REQUIRED') reviews.push('pending');
	const { checks, stats } = thread;
	const conflicts = conflictsOf(thread);
	const mergeState = mergeStateOf(thread);
	const blocked =
		mergeState === 'blocked' ? 'rules' : mergeState === 'behind' ? 'behind' : undefined;
	const optionalChecksRunning =
		checks?.state === 'pending' &&
		(mergeState === 'clean' || mergeState === 'unstable' || mergeState === 'has_hooks');
	const raw = thread.raw as GitHubPull | null;
	const mergedHead = mergedHeadOf(thread);
	return {
		number: thread.ref.number,
		...(stats && {
			stats: {
				files: stats.changedFileCount,
				additions: stats.additions,
				deletions: stats.deletions,
				commits: stats.commitCount
			}
		}),
		title: thread.title,
		body: thread.body,
		url: thread.url ?? null,
		state: thread.state,
		draft: thread.isDraft,
		...(raw?.viewerCanEnableAutoMerge !== undefined && {
			autoMerge: {
				enabled: !!raw.autoMergeRequest,
				canEnable: raw.viewerCanEnableAutoMerge,
				canDisable: !!raw.viewerCanDisableAutoMerge
			}
		}),
		base: thread.branches?.base.ref ?? null,
		headSha: thread.branches?.head.sha,
		baseSha: thread.branches?.base.sha,
		...(mergedHead && { mergedHead }),
		...(thread.state === 'merged' &&
			thread.mergedAt && { mergedAt: new Date(thread.mergedAt).toISOString() }),
		...(otherChecks?.length && { otherChecks }),
		...(commitChecks?.length && { commitChecks }),
		// "no checks" and "nothing known" both mean there is nothing to show
		checks:
			checks && (checks.total !== 0 || checks.state !== 'unknown')
				? {
						state: checks.state,
						...(optionalChecksRunning && { optionalChecksRunning }),
						total: checks.total ?? null,
						failed: checks.failed ?? null,
						...(counts && { counts }),
						...(items?.length && { items }),
						url: checks.url ?? null
					}
				: null,
		review:
			(['changes_requested', 'approved', 'pending'] as const).find((state) =>
				reviews.includes(state)
			) ?? null,
		...(conflicts !== undefined && { conflicts }),
		...(blocked && { blocked })
	};
}
