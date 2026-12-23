import { workPreferences } from './work-preferences.ts';
import { SvelteMap } from 'svelte/reactivity';
import { untrack } from 'svelte';
import type { RepoSection } from '@geordi/protocol';
import { webUrl } from '#lib/url.ts';
import type { WorkLinks } from '#lib/workspace-links.ts';
import { teamPullSummary, teamPullKey } from '#lib/review.ts';
import type { WorktreeChanges } from '#lib/server/views.ts';
import { localComparison, pullComparison, type LoadPull } from './comparison.ts';
import type { DiffScope } from './DiffWindow.svelte';
import {
	keyOf,
	pullOverview,
	sessionsOf,
	type Chat,
	type Work,
	type LoadThread,
	type Pull,
	type TeamItem
} from './team-work.ts';

export type WatchChanges = (key: () => string | undefined) => {
	current?: WorktreeChanges;
	error?: { message: string };
};

export function teamComparisons(
	id: string,
	repoId: string,
	chat: () => Chat,
	sections: () => RepoSection[] | undefined,
	loadPull: LoadPull,
	loadThread: LoadThread,
	watchChanges: WatchChanges
) {
	const preferences = workPreferences(id);

	// PRs without a checkout may only be known by a link in chat.
	function details(
		item: Pick<Pull, 'number' | 'repoId' | 'worktreeId'>,
		fetch: boolean,
		checks = false,
		lookup = loadThread
	) {
		const { number } = item;
		const known = chat().pullDetails[teamPullKey(number, item.repoId)];
		const thread =
			fetch &&
			(!known ||
				(!known.checks?.items?.length &&
					!known.commitChecks?.length &&
					(checks || (!item.worktreeId && known.state === 'open'))))
				? lookup({ id: item.repoId ?? repoId, number, kind: 'pull' })
				: undefined;
		const result = thread?.current;
		const linked = result && 'pull' in result ? result.pull : undefined;
		const pull = pullOverview(known, linked);
		const problem =
			result && 'problem' in result
				? result.problem
				: (thread?.error?.message ??
					(result && !pull ? 'Pull request details are unavailable.' : undefined));
		return {
			pull,
			problem,
			head: known?.branch ?? linked?.head ?? undefined,
			loading: !!thread && !result && !problem
		};
	}

	// Keep only file names for the latest reviewed revision, never the patches.
	const index = new SvelteMap<string, { revision: string; paths: string[] | null }>();
	function knownPaths(item: Pull) {
		const cached = index.get(keyOf(item));
		return cached?.revision === (item.revision ?? '') ? cached.paths : undefined;
	}

	// The same query serves a review and an explicit file search. Live status
	// updates replace pull objects, so subscribe only to the actual query inputs.
	function pullFiles(target: () => Pull | undefined, searching = false) {
		const repo = $derived(target()?.repoId ?? repoId);
		const number = $derived(target()?.number);
		const revision = $derived(target()?.revision ?? '');
		const request = $derived(number ? loadPull({ id: repo, number, revision }) : undefined);
		$effect(() => {
			const item = target();
			if (!item) return;
			const result = request?.current;
			const cached = untrack(() => knownPaths(item));
			if (cached) return;
			if (result && 'files' in result) {
				index.set(keyOf(item), { revision, paths: result.files.map((file) => file.path) });
			} else if (searching && (result || request?.error)) {
				index.set(keyOf(item), { revision, paths: null });
			}
		});
		return () => request;
	}

	function retryFiles() {
		for (const [key, entry] of index) if (!entry.paths) index.delete(key);
	}

	function fileIndex(target: () => TeamItem) {
		const local = watchChanges(() => {
			const item = target();
			return 'id' in item ? item.id : undefined;
		});
		pullFiles(() => {
			const item = target();
			return 'number' in item ? item : undefined;
		}, true);
		const paths = $derived(
			local.current?.files?.map((file) => file.path) ??
				(local.error || local.current?.unavailable ? null : undefined)
		);
		return () => paths;
	}

	function follow(
		target: () => TeamItem | undefined,
		part: () => DiffScope | undefined = () => undefined
	) {
		const opened = $derived(target());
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
		const filesForPull = pullFiles(() => selectedPull);
		const request = $derived(filesForPull());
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
			const tree = item.repoId
				? (item.worktreeId ??
					chat()
						.members.flatMap(sessionsOf)
						.find((s) => s.repoId === item.repoId)?.worktreeId)
				: id;
			const files =
				!result && !request?.error && previous?.repo === repo && previous.number === number
					? { current: previous.result, loading: true }
					: request;
			return pullComparison(tree ?? repo, item.number, files, info?.pull?.base, info?.head);
		});
		const groups = $derived(
			(watched.current?.id === watchedId ? watched.current?.sections : undefined) ??
				(opened?.repoId ? undefined : sections())
		);
		return {
			...preferences(() => (opened ? keyOf(opened) : id)),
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

	function reports(links: WorkLinks) {
		const { reportedPulls, archivedPulls } = chat();
		return (reportedPulls ?? [])
			.filter((r) => webUrl(r.url) && !links.pull(r.url))
			.map((report) => ({
				...report,
				archived:
					!report.unmatched && archivedPulls?.includes(teamPullKey(report.number, report.repoId))
			}));
	}

	// Keep thread lookups lazy until the history is shown. Reports never create Work cards.
	function history(
		stacks: Work['pullsByBase'],
		reported: ReturnType<typeof reports>,
		pulls: Pull[],
		threads: Map<string, ReturnType<LoadThread>>
	) {
		// A SvelteKit query can be evicted when its last handle is collected.
		// Keep the handle (not a snapshot of its result) while this report is shown.
		// eslint-disable-next-line svelte/prefer-svelte-reactivity -- temporary keys for this pass only
		const unused = new Set(threads.keys());
		const lookup: LoadThread = (args) => {
			const key = teamPullKey(args.number, args.id);
			unused.delete(key);
			const thread = threads.get(key) ?? loadThread(args);
			threads.set(key, thread);
			return thread;
		};
		const roots = stacks.get(undefined) ?? [];
		const resolved: Pull[] = [];
		const pending = [];
		for (const report of reported) {
			const info = report.unmatched ? undefined : details(report, true, false, lookup);
			const pull = info?.pull && teamPullSummary(info.pull);
			// A dismissed PR may leave branch history and return through its creation report.
			if (report.archived && pull?.state !== 'open') continue;
			if (pull) resolved.push({ ...pull, repoId: report.repoId, linkedUrl: report.url });
			else pending.push({ ...report, loading: info?.loading });
		}
		for (const key of unused) threads.delete(key);
		return {
			all: [...pulls, ...resolved],
			resolved,
			roots: resolved.length
				? [...roots, ...resolved].sort(
						(a, b) => Number(b.state === 'open') - Number(a.state === 'open')
					)
				: roots,
			pending
		};
	}

	return {
		details,
		follow,
		preferences,
		sections,
		reports,
		history,
		fileIndex,
		knownPaths,
		retryFiles
	};
}

export type TeamComparisons = ReturnType<typeof teamComparisons>;
export type TeamComparison = ReturnType<TeamComparisons['follow']>;
