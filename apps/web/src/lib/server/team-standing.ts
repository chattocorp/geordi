import type { Upstream } from '@geordi/protocol';
import {
	actionsFor,
	hasFiles,
	INTERRUPTED,
	openPullStanding,
	standingOf,
	TURN_FAILED,
	type WorkspaceAction,
	type WorkspaceStanding
} from '@geordi/ui/actions';
import type { Rest } from '../attention.ts';
import type { SidebarPull } from '../family.ts';
import type { SidebarStanding } from './standings.ts';

/** Only the forge can say a PR is open. A link in a chat message is not enough. */
export function openTeamPulls(upstream: Upstream | null) {
	if (!upstream) return [];
	const open = (upstream.others ?? []).filter((pull) => pull.state === 'open');
	if (upstream.pull?.state === 'open') open.unshift({ ...upstream.pull, branch: upstream.branch });
	return open;
}

type Row = {
	teamOpenPulls: number;
	/** Which PR the status describes when the number badge represents several. */
	attentionPull?: Pick<SidebarPull, 'number' | 'repoId'>;
	pull: SidebarPull | null;
	standing: WorkspaceStanding | null;
	actions: WorkspaceAction[];
};

export function hasOutgoing(changes: NonNullable<SidebarStanding['changes']>) {
	return 'hasOutgoing' in changes ? changes.hasOutgoing : !!changes.outgoing?.commits;
}

/** A review link must open a checkout with actual changes, never a clean or landed branch. */
export function reviewable(tree: SidebarStanding | null | undefined) {
	if (!tree || tree.checking || tree.upstreamProblem || !tree.changes || !hasFiles(tree.changes))
		return false;
	const { changes, upstream } = tree;
	if (upstream?.pull?.state === 'unknown') return false;
	if (changes.uncommitted) return true;
	return !changes.landed && !upstream?.pull;
}

/** One row per team. Keep checkout-specific actions on the Outline's rows. */
export function teamStanding(
	trees: ((SidebarStanding & { repoId?: string }) | null)[],
	locked: boolean,
	rest: Rest | null = null
): Row {
	const open = new Map<string, { pull: SidebarPull; standing: WorkspaceStanding }>();
	for (const tree of trees) {
		if (!tree) continue;
		for (const pull of openTeamPulls(tree.upstream)) {
			// A current checkout knows more than another checkout's branch history.
			const current = tree.upstream?.pull?.number === pull.number;
			const key = [tree.upstream?.forge, tree.upstream?.repo, pull.number].join(':');
			if (!current && open.has(key)) continue;
			const { number, url, title, state, branch, base } = pull;
			// The badge describes the published PR. Unpublished edits are on the row of their worktree.
			const standing = openPullStanding(pull);
			open.set(key, {
				pull: {
					number,
					url,
					title,
					state,
					branch,
					base,
					...(tree.repoId && { repoId: tree.repoId })
				},
				standing
			});
		}
	}
	if (open.size) {
		// A failure takes priority. Show a green check only if every open PR is ready.
		const pulls = [...open.values()];
		const { pull, standing } =
			pulls.find((p) => p.standing.tone === 'danger') ??
			pulls.find((p) => p.standing.tone !== 'ok') ??
			pulls[0];
		return {
			teamOpenPulls: open.size,
			...(open.size > 1 && { attentionPull: { number: pull.number, repoId: pull.repoId } }),
			pull: open.size === 1 ? pull : null,
			standing: {
				...standing,
				tone: standing.tone === 'accent' ? 'neutral' : standing.tone,
				label: open.size === 1 ? standing.label : `#${pull.number} · ${standing.label}`
			},
			actions: []
		};
	}

	const row: Row = { teamOpenPulls: 0, pull: null, standing: null, actions: [] };
	if (rest === 'failed') return { ...row, standing: TURN_FAILED };
	if (rest === 'interrupted') return { ...row, standing: INTERRUPTED };
	// A clean or merged lead cannot speak for the other checkouts. Wait for all
	// of them before suggesting Archive, even while the forge is reconnecting.
	let archive: WorkspaceAction | undefined;
	let finished: WorkspaceStanding | null = null;
	for (const tree of trees) {
		if (
			!tree?.changes ||
			tree.checking ||
			tree.upstreamProblem ||
			tree.upstream?.pull?.state === 'unknown' ||
			tree.upstream?.others?.some((pull) => pull.state === 'unknown')
		)
			return row;
		archive = actionsFor(tree).find((a) => a.id === 'archive');
		const changes = tree.changes;
		if (!archive || (changes.unpushed !== null ? changes.unpushed > 0 : hasOutgoing(changes))) {
			const status = standingOf(tree);
			return {
				...row,
				standing: status?.tone === 'accent' ? { ...status, tone: 'neutral' } : null
			};
		}
		finished ??= standingOf(tree);
	}
	return { ...row, standing: finished, actions: !locked && archive ? [archive] : [] };
}
