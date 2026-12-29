import type { Navigation } from './server/views.ts';
import { goalOrder, goalsOf, groupKey, lineOf, sidebarRows, type Goal } from './family.ts';

type Item = Navigation['workspaces'][number];

export function pullQuery(pull?: { number: string; repoId?: string } | null) {
	return pull
		? '?work=' +
				encodeURIComponent(pull.number) +
				(pull.repoId ? '&repo=' + encodeURIComponent(pull.repoId) : '')
		: '?work=all';
}

function target(workspace: Item, unfinished: boolean) {
	const { standing } = workspace;
	if (
		workspace.outcome === 'failed' ||
		workspace.outcome === 'interrupted' ||
		(standing?.tone === 'danger' && !standing.problem)
	)
		return {
			kind: 'problems' as const,
			label: 'Inspect',
			title: workspace.outcome === 'interrupted' ? 'Interrupted' : 'Turn failed',
			icon: 'icon-[lucide--triangle-alert]',
			tone: 'tone-danger',
			query:
				workspace.failedSession && workspace.failedSession !== workspace.id
					? '?agent=' + encodeURIComponent(workspace.failedSession)
					: '?tab=chat'
		};
	const work = pullQuery(workspace.attentionPull ?? workspace.pull);
	if (standing?.problem)
		return {
			kind: 'problems' as const,
			label: standing.problem,
			title: standing.label,
			icon: standing.icon,
			tone: 'tone-danger',
			query: standing.checksFailed ? work : work + '&section=pull'
		};
	if (unfinished) return;
	if (workspace.reviewTree)
		return {
			kind: 'ready' as const,
			label: 'Review',
			title: 'Review changes',
			icon: 'icon-[lucide--file-diff]',
			tone: 'bg-hover text-muted',
			query: '?changes=' + encodeURIComponent(workspace.reviewTree) + '&resume'
		};
	// A team may have several PRs. Open the work instead of merging from here.
	if (standing?.tone === 'ok' && (workspace.teamOpenPulls || workspace.pull))
		return {
			kind: 'ready' as const,
			label: 'Ready',
			title: standing.label,
			icon: 'icon-[lucide--check]',
			tone: 'tone-ok',
			query: work + '&section=pull'
		};
}

/** The row, folded tallies, filter and keyboard all use the same destinations. */
export function sidebarList(
	nav: Pick<Navigation, 'repos' | 'workspaces'> | undefined,
	options: Parameters<typeof sidebarRows>[2],
	pending: (item: Item) => boolean = () => false
) {
	const all = nav?.workspaces ?? [];
	const byId = new Map(all.map((w) => [w.id, w]));
	const working = new Set<string>();
	const unfinished = new Set<string>();
	const asking = new Map<string, Item>();
	const targets = new Map<
		string,
		NonNullable<ReturnType<typeof target>> | { kind: 'questions'; query: string }
	>();
	// A folded goal represents all its descendants. Background tasks prevent
	// archiving but should not hide a PR problem behind a working spinner.
	for (const w of all) {
		if (!w.working && !w.unfinished && w.outcome !== 'asking') continue;
		for (const { id } of lineOf(byId, w.id)) {
			if (w.working) working.add(id);
			if (w.working || w.unfinished) unfinished.add(id);
			if (w.outcome === 'asking' && (!asking.has(id) || id === w.id)) asking.set(id, w);
		}
	}
	for (const w of all) {
		if (w.snoozedUntil != null || pending(w)) continue;
		if (w.outcome === 'asking') {
			targets.set(w.id, { kind: 'questions', query: '?question' });
			continue;
		}
		if (working.has(w.id) || w.waiting || w.activeAction) continue;
		// A supervisor still at work receives the child's result.
		if (lineOf(byId, w.parentId).some((parent) => parent.working || parent.unfinished)) continue;
		const action = target(w, unfinished.has(w.id));
		if (action) targets.set(w.id, action);
	}
	let count = 0;
	const repositories = sidebarRows(all, nav?.repos ?? [], options).map(({ repoId, rows }) => {
		const goals = goalsOf(rows);
		const items = goalOrder(goals);
		const counts = { questions: 0, problems: 0, ready: 0 };
		const matches: Goal<Item>[] = [];
		for (const goal of items) {
			const action = targets.get(goal.id);
			if (!action) continue;
			counts[action.kind]++;
			count++;
			matches.push({ goal, work: [] });
		}
		return { repoId, goals, items, counts, matches };
	});
	function groups(filtered: boolean) {
		return filtered
			? repositories.filter((r) => r.matches.length).map((r) => ({ ...r, goals: r.matches }))
			: repositories;
	}
	function order(folded: readonly string[], filtered: boolean) {
		return repositories.flatMap(({ repoId, items, goals }) => {
			if (folded.includes(groupKey(repoId))) return [];
			// Keep a just-handled workspace as a keyboard anchor, without counting or showing it.
			return filtered
				? items.filter((w) => targets.has(w.id) || w.id === options?.viewed)
				: goalOrder(goals, folded);
		});
	}
	function nextAttention() {
		const items = repositories.flatMap((r) => r.items);
		const at = items.findIndex((w) => w.id === options?.viewed);
		for (let i = 1; i <= items.length; i++) {
			const { id } = items[(at + i) % items.length];
			const action = targets.get(id);
			if (action) return { id, query: action.query };
		}
	}
	return { groups, order, nextAttention, targets, count, working, unfinished, asking };
}
