import { bySection } from '@geordi/ui/sections';
import { fileTree, treeRows } from '@geordi/ui/tree';
import { resolve } from '$app/paths';
import type { FileChange, RepoSection } from '@geordi/protocol';
import type { PullFile } from '@geordi/upstream';
import { diffKey, diffsLoading, isViewed, setViewed } from '#lib/viewed.svelte.ts';
import type { DiffScope } from './DiffWindow.svelte';

export type LoadPull = (args: { id: string; number: string; revision: string }) => {
	current?: { files: PullFile[]; warning: string | null } | { problem: string };
	loading?: boolean;
	error?: { message: string } | null;
};

/** The sidebar, individual files and combined diff all read the same comparison.
 * Pending changes have their own viewed marks, but load from the same checkout. */
export type Comparison = {
	workspaceId: string;
	reviewId: string;
	number?: string;
	branch?: string;
	version: number;
	target?: string;
	files?: PullFile[];
	warning?: string | null;
	error?: string | null;
	loading?: boolean;
};

export function pullComparison(
	workspaceId: string,
	number: string,
	request?: ReturnType<LoadPull>,
	base?: string | null,
	branch?: string
): Comparison {
	const result = request?.current;
	return {
		workspaceId,
		reviewId: workspaceId,
		number,
		branch,
		version: 0,
		target: base ?? undefined,
		files: result && 'files' in result ? result.files : undefined,
		warning: result && 'warning' in result ? result.warning : undefined,
		error: result && 'problem' in result ? result.problem : request?.error?.message,
		loading: request?.loading
	};
}

export function localComparison(
	workspaceId: string,
	version: number,
	changes?: { files?: FileChange[]; comparisonTarget?: string } | null,
	error?: string | null,
	scope?: DiffScope
): Comparison {
	return {
		workspaceId,
		reviewId: scope ? workspaceId + ':' + scope : workspaceId,
		version,
		files: changes?.files,
		target: scope ? undefined : changes?.comparisonTarget,
		error
	};
}

// Follow the Changes pane's order, including files inside folded groups.
export function reviewOrder(files: PullFile[], sections: RepoSection[], view: 'list' | 'tree') {
	return bySection(files, sections).flatMap(({ files }) =>
		view === 'list'
			? files
			: treeRows(fileTree(files), new Set<string>()).flatMap((row) =>
					row.kind === 'file' ? [row.file] : []
				)
	);
}

export function loadingFile(review: Comparison, path: string) {
	return review.number ? !!review.loading : diffsLoading.has(diffKey(review.workspaceId, path));
}

export function sectionPicture({ workspaceId, version }: Comparison, path: string) {
	return `${resolve('/workspaces/[id]/picture', { id: workspaceId })}?file&v=${version}&path=${encodeURIComponent(path)}`;
}

export function changesProps(review: Comparison, target = review.target) {
	const { files, error, reviewId, number } = review;
	return {
		git: {
			changes: files ? { files, comparisonTarget: target } : null,
			unavailable: error ?? null
		},
		viewed: (file: FileChange) => isViewed(reviewId, file, number),
		onviewed: (file: FileChange, on: boolean) => setViewed(reviewId, file, on, number),
		picture: (path: string) => sectionPicture(review, path)
	};
}
