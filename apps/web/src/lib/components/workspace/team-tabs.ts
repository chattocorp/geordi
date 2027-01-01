import { groupsOf, open, tabsOf, type Layout } from '#lib/layout.ts';
import type { TeamReference } from '#lib/server/workspace-projection.ts';

export type Areas = { main: Layout; side: Layout };
export type ReviewSelection = { review?: TeamReference; diff?: { path?: string } };
export type Arrangement = ReviewSelection & { main: Layout; side?: Layout };

export const SIDE_LABELS = {
	outline: 'Outline',
	changes: 'Changes',
	scratchpad: 'Scratchpad',
	artifacts: 'Artifacts'
};
export const SIDE_TABS = new Set(Object.keys(SIDE_LABELS));

/** Keep moved tabs in their group. New sidebar tabs join the Outline. */
export function revealTab({ main, side }: Areas, tab: string) {
	const inSide = tabsOf(side).includes(tab) || (!tabsOf(main).includes(tab) && SIDE_TABS.has(tab));
	if (!inSide) return { inSide, areas: { main: open(main, tab), side } };
	const home = groupsOf(side).find((group) => group.tabs.includes('outline'))?.id;
	return { inSide, areas: { main, side: open(side, tab, home) } };
}

/** A background diff still owns its selection, even in the sidebar. */
export function arrangementFor(areas: Areas, selection: ReviewSelection): Arrangement {
	return tabsOf(areas.main).includes('diff') || tabsOf(areas.side).includes('diff')
		? { ...areas, review: selection.review, diff: selection.diff }
		: areas;
}

/** Fall back to the source file when the checkout or its changes are unavailable. */
export function fileDiff<T extends { id: string }>(
	work: T[],
	tree: string,
	path: string,
	paths: string[] | undefined
) {
	return paths?.includes(path) ? work.find((item) => item.id === tree) : undefined;
}

type Delivery = { session: string; input: number };

/** Resumed assignments appear last. Pin the input so new work cannot redirect an open reply. */
export function latestInput(threads: Delivery[] | undefined, session: string) {
	return threads?.findLast((thread) => thread.session === session)?.input;
}

export function conversationFor(lead: string, session: string, threads: Delivery[] | undefined) {
	if (session === lead) return 'chat';
	const input = latestInput(threads, session);
	return input === undefined ? { session } : { input };
}
