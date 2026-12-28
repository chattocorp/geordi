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

/** Look up the marks once for a whole comparison, including only current versions. */
export function viewedPaths(workspaceId: string, files: File[], pull?: string) {
	const marks = new SvelteMap(viewed.get(scopeOf(workspaceId, pull)));
	return new SvelteSet(
		files
			.filter((file) => file.version && marks.get(file.path) === file.version)
			.map((file) => file.path)
	);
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
