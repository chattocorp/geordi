import * as v from 'valibot';
import { SvelteMap, SvelteSet } from 'svelte/reactivity';
import { perWorkspace } from './per-workspace.svelte.ts';

/**
 * The files of each workspace's changes that were marked as viewed (FDR-023), each with the
 * version that was viewed: a file that changed since reads as unread again. Kept as pairs,
 * not as an object, so that any path (`__proto__`, say) is one.
 */
const viewed = perWorkspace(
	'geordi:viewed:',
	v.array(v.tuple([v.string(), v.string()])),
	(): [path: string, version: string][] => [],
	(marks) => !marks.length
);

/** A changed file, as far as a mark needs it: one with no version can't be marked. */
type File = { path: string; version?: string };

const scopeOf = (workspaceId: string, pull?: string) =>
	pull ? `${workspaceId}:pr:${pull}` : workspaceId;

/** Whether the file, as it is now, was marked as viewed. */
export function isViewed(workspaceId: string, { path, version }: File, pull?: string) {
	return (
		!!version &&
		viewed.get(scopeOf(workspaceId, pull)).some(([p, seen]) => p === path && seen === version)
	);
}

export function hasViewedFiles(workspaceId: string, pull?: string) {
	return viewed.get(scopeOf(workspaceId, pull)).length > 0;
}

/** Only current paths count. A stale mark identifies an update even if no current marks remain. */
export function reviewProgress(workspaceId: string, files: File[], pull?: string) {
	const versions = new SvelteMap(viewed.get(scopeOf(workspaceId, pull)));
	const marks = new SvelteSet<string>();
	const updated = new SvelteSet<string>();
	let total = 0;
	let unread: string | undefined;
	for (const { path, version } of files) {
		if (!version) continue;
		total++;
		if (versions.get(path) === version) marks.add(path);
		else {
			unread ??= path;
			if (versions.has(path)) updated.add(path);
		}
	}
	const next = updated.values().next().value ?? (marks.size ? unread : undefined);
	// The Outline resumes only a started review. The sidebar can also start one.
	return { marks, updated, total, next, firstUnread: next ?? unread };
}

/** Marks the file, as it is now, as viewed, or takes the mark away. */
export function setViewed(
	workspaceId: string,
	{ path, version }: File,
	on: boolean,
	pull?: string
) {
	const scope = scopeOf(workspaceId, pull);
	const others = viewed.get(scope).filter(([p]) => p !== path);
	viewed.set(scope, on && version ? [...others, [path, version]] : others);
}

/**
 * The diffs being loaded again, by workspace and path: until they are, what is on screen is
 * an older version of the file than the one that would be marked, so it can't be.
 */
export const diffsLoading = new SvelteSet<string>();
export const diffKey = (workspaceId: string, path: string) => `${workspaceId}\0${path}`;
