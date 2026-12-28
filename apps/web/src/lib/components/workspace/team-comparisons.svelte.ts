import { persisted } from '@geordi/ui/persisted';
import { untrack } from 'svelte';
import type { RepoSection } from '@geordi/protocol';
import { teamPullKey } from '#lib/review.ts';
import type { WorktreeChanges } from '#lib/server/views.ts';
import { hasViewedFiles, reviewProgress } from '#lib/viewed.svelte.ts';
import { reviewOrder, localComparison, pullComparison, type LoadPull } from './comparison.ts';
import type { DiffScope } from './DiffWindow.svelte';
import {
	keyOf,
	pullOverview,
	sessionsOf,
	type Chat,
	type LoadThread,
	type Pull,
	type TeamItem
} from './team-work.ts';

export type WatchChanges = (key: () => string | undefined) => {
	current?: WorktreeChanges;
	error?: { message: string };
};

type Folds = { sections: string[]; dirs: string[] };
const UNFOLDED: Folds = { sections: [], dirs: [] };

export function teamComparisons(
	id: string,
	repoId: string,
	chat: () => Chat,
	sections: () => RepoSection[] | undefined,
	loadPull: LoadPull,
	loadThread: LoadThread,
	watchChanges: WatchChanges
) {
	// Files are a list or a tree everywhere in this browser. What is folded belongs to a comparison.
	const view = persisted<'list' | 'tree'>('geordi:changes-view', 'list');
	const folded = persisted<Record<string, { folds?: Folds }>>(`geordi:work:${id}`, {});

	// What the forge sends of every pull request is enough to list it. The description of
	// one only reported and its checks one by one are looked up when someone opens them.
	function details(
		item: Pick<Pull, 'number' | 'repoId' | 'worktreeId' | 'reported'>,
		fetch: boolean,
		checks = false
	) {
		const { number } = item;
		const known = chat().pullDetails[teamPullKey(number, item.repoId)];
		const thread =
			fetch &&
			(!known ||
				item.reported ||
				(!known.checks?.items?.length &&
					!known.commitChecks?.length &&
					(checks || (!item.worktreeId && known.state === 'open'))))
				? loadThread({ id: item.repoId ?? repoId, number, kind: 'pull', head: known?.headSha })
				: undefined;
		const result = thread?.current;
		const linked = result && 'pull' in result ? result.pull : undefined;
		const pull = pullOverview(
			known && linked && item.reported ? { ...known, body: linked.summary.body ?? '' } : known,
			linked
		);
		const problem =
			result && 'problem' in result
				? result.problem
				: (thread?.error?.message ??
					(result && !pull ? 'Pull request details are unavailable.' : undefined));
		return {
			pull,
			problem,
			// SvelteKit forgets a query once nothing holds on to it: this does while it is shown.
			thread,
			head: known?.branch ?? linked?.head ?? undefined,
			loading: !!thread && !result && !problem
		};
	}

	function pullWorkspace(item: Pull) {
		return (
			(item.repoId
				? (item.worktreeId ??
					chat()
						.members.flatMap(sessionsOf)
						.find((s) => s.repoId === item.repoId)?.worktreeId)
				: id) ??
			item.repoId ??
			repoId
		);
	}

	// A folded row only needs files when it has marks to check.
	function started(item: TeamItem) {
		return 'number' in item
			? hasViewedFiles(pullWorkspace(item), item.number)
			: hasViewedFiles(item.id);
	}

	function follow(
		target: () => TeamItem | undefined,
		part: () => DiffScope | undefined = () => undefined
	) {
		const opened = $derived(target());
		const key = $derived(opened ? keyOf(opened) : id);
		const scope = $derived(part());
		const localId = $derived(opened && 'id' in opened ? opened.id : undefined);
		const selectedPull = $derived(opened && 'number' in opened ? opened : undefined);
		// Delegated PRs use the other repository's review sections.
		const watchedId = $derived(
			localId ?? (selectedPull?.repoId ? selectedPull.worktreeId : undefined)
		);
		const watched = untrack(() => watchChanges(() => watchedId));
		const local = $derived.by(() => {
			const view = watched.current;
			if (!view || view.id !== localId) return;
			if (!scope) return view;
			const files = scope === 'unpushed' ? view.unpushedFiles : view.uncommittedFiles;
			const unavailable =
				view.unavailable ?? (view.files && !files ? 'Could not load this comparison.' : null);
			return { ...view, files, unavailable };
		});
		const info = $derived(selectedPull && details(selectedPull, true));
		const repo = $derived(selectedPull?.repoId ?? repoId);
		const number = $derived(selectedPull?.number);
		// Subscribe only to query inputs so unchanged snapshots keep the same diff.
		const revision = $derived(selectedPull?.revision ?? '');
		const request = $derived(number ? loadPull({ id: repo, number, revision }) : undefined);
		const result = $derived(request?.current);
		// A new commit can leave the file under review untouched. Keep the
		// current list mounted until we know which files actually changed.
		let previous = $state.raw<{ repo: string; number: string; result: typeof result }>();
		$effect.pre(() => {
			if (!number || request?.error) previous = undefined;
			else if (result) previous = 'files' in result ? { repo, number, result } : undefined;
		});
		const comparison = $derived.by(() => {
			const item = selectedPull;
			if (!item)
				return localComparison(
					localId ?? id,
					local?.version ?? 0,
					local,
					watched.error?.message ?? local?.unavailable,
					scope
				);
			const files =
				!result && !request?.error && previous?.repo === repo && previous.number === number
					? { current: previous.result, loading: true }
					: request;
			return pullComparison(pullWorkspace(item), item.number, files, info?.pull?.base, info?.head);
		});
		const groups = $derived(
			(watched.current?.id === watchedId ? watched.current?.sections : undefined) ??
				(opened?.repoId ? undefined : sections())
		);
		const progress = $derived.by(() => {
			const { reviewId, number, files, error, loading } = comparison;
			if (!files || error || loading) return;
			return reviewProgress(reviewId, reviewOrder(files, groups ?? [], view.current), number);
		});
		return {
			view,
			get firstUnread() {
				return progress?.firstUnread;
			},
			get progress() {
				return hasViewedFiles(comparison.reviewId, comparison.number) ? progress : undefined;
			},
			folds: {
				get current() {
					return folded.current[key]?.folds ?? UNFOLDED;
				},
				set current(folds: Folds) {
					folded.current = { ...folded.current, [key]: { folds } };
				}
			},
			get local() {
				return local;
			},
			get pull() {
				return info?.pull;
			},
			get comparison() {
				return comparison;
			},
			get groups() {
				return groups;
			}
		};
	}

	return {
		started,
		details,
		follow
	};
}

export type TeamComparisons = ReturnType<typeof teamComparisons>;
export type TeamComparison = ReturnType<TeamComparisons['follow']>;
