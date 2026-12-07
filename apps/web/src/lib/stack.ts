import type { PullRequest, Upstream } from '@geordi/protocol';

/**
 * A pull request of a workspace below this one, as this one lists it (FDR-022): with the
 * branch it is from, and the workspace that has it.
 */
export type StackedPull = PullRequest & {
	branch: string;
	workspace: { id: string; title: string };
};

/** A workspace below, with how its worktree stands upstream (`null` while unknown). */
type Below = { id: string; title: string; upstream: Upstream | null };

/**
 * The pull requests of the workspaces below one (those it started, and theirs in turn, each in
 * a worktree of its own), the newest first: their branches' and their other branches'.
 * Geordi knows them already, each from its own workspace's standing: nothing is asked again.
 */
export function stackedPulls(below: Below[]): StackedPull[] {
	return below
		.flatMap(({ id, title, upstream }) => {
			if (!upstream) return [];
			const workspace = { id, title };
			const own =
				upstream.pull && upstream.pull.state !== 'unknown'
					? [{ ...upstream.pull, branch: upstream.branch, workspace }]
					: [];
			return [...own, ...(upstream.others ?? []).map((other) => ({ ...other, workspace }))];
		})
		.sort((a, b) => Number(b.number) - Number(a.number) || b.number.localeCompare(a.number));
}
