import type { PullRequest } from '@geordi/protocol';

/** How long a branch's pull request, once found, answers for before it is asked about again. */
const FRESH_MS = 5 * 60_000;
/** How long to wait before asking again after a lookup failed. */
const RETRY_MS = 60_000;

type Found = { pull: PullRequest | null; at: number };

/**
 * The pull requests of branches no workspace works on any more: those of archived workspaces
 * below a goal (FDR-024), which stay with it. Asked of the forge on demand (ADR-018), a
 * repository at a time, and kept in memory only: a forge restart asks again.
 */
export function createDetachedPulls({
	lookup,
	now = Date.now
}: {
	/** The pull request of each branch, where it has one, in one repository. */
	lookup: (repoId: string, branches: string[]) => Promise<(PullRequest & { branch: string })[]>;
	now?: () => number;
}) {
	const found = new Map<string, Found>();
	const failedAt = new Map<string, number>();
	const asking = new Set<string>();
	const listeners = new Set<() => void>();
	const key = (repoId: string, branch: string) => `${repoId}\n${branch}`;

	function ask(repoId: string, branches: string[]) {
		if (asking.has(repoId)) return;
		asking.add(repoId);
		void lookup(repoId, branches)
			.then(
				(pulls) => {
					const at = now();
					failedAt.delete(repoId);
					for (const branch of branches)
						found.set(key(repoId, branch), {
							pull: pulls.find((pull) => pull.branch === branch) ?? null,
							at
						});
					for (const listener of listeners) listener();
				},
				() => failedAt.set(repoId, now())
			)
			.finally(() => asking.delete(repoId));
	}

	return {
		/** What is known of a branch's pull request: `null` where it has none, `undefined` while unknown. */
		get(repoId: string, branch: string): PullRequest | null | undefined {
			return found.get(key(repoId, branch))?.pull;
		},
		/** Asks about the branches not known, or not known lately, a repository at a time. */
		want(branches: { repoId: string; branch: string }[]) {
			const stale = Map.groupBy(
				branches.filter(({ repoId, branch }) => {
					const known = found.get(key(repoId, branch));
					return !known || now() - known.at >= FRESH_MS;
				}),
				({ repoId }) => repoId
			);
			for (const [repoId, entries] of stale) {
				const failed = failedAt.get(repoId);
				if (failed !== undefined && now() - failed < RETRY_MS) continue;
				ask(
					repoId,
					entries.map(({ branch }) => branch)
				);
			}
		},
		subscribe(listener: () => void) {
			listeners.add(listener);
			return () => listeners.delete(listener);
		}
	};
}
