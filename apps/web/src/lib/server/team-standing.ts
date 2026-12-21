import type { Upstream } from '@geordi/protocol';
import {
	actionsFor,
	openPullStanding,
	standingOf,
	type WorkspaceAction,
	type WorkspaceStanding
} from '@geordi/ui/actions';
import type { SidebarPull } from '../family.ts';
import type { WorktreeStanding } from './standings.ts';

/** Only the forge can say a PR is open. A link in a chat message is not enough. */
export function openTeamPulls(upstream: Upstream | null) {
	if (!upstream) return [];
	const open = (upstream.others ?? []).filter((pull) => pull.state === 'open');
	if (upstream.pull?.state === 'open') open.unshift({ ...upstream.pull, branch: upstream.branch });
	return open;
}

type Row = {
	teamOpenPulls: number;
	pull: SidebarPull | null;
	standing: WorkspaceStanding | null;
	actions: WorkspaceAction[];
};

/** One row per team. Keep checkout-specific actions on the Work cards. */
export function teamStanding(
	trees: ((WorktreeStanding & { repoId?: string }) | null)[],
	locked: boolean,
	failed: boolean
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
			// The badge describes the published PR. Unpublished edits have their own row in Work.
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
				standing: standing ?? {
					label: 'Draft pull request',
					tone: 'neutral',
					icon: 'icon-[lucide--git-pull-request-draft]'
				}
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
	if (failed)
		return {
			...row,
			standing: { label: 'Turn failed', tone: 'danger', icon: 'icon-[lucide--triangle-alert]' }
		};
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
		const unpushed = tree.changes.unpushed ?? tree.changes.outgoing?.commits ?? 0;
		if (!archive || unpushed > 0) {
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
