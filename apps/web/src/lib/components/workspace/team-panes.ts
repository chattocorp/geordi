import {
	add,
	close,
	groupsOf,
	insert,
	outlineForWork,
	prune,
	sendBack,
	singleGroup,
	tabsOf,
	type Zone
} from '#lib/layout.ts';
import { jobOf } from './task-runner.svelte.ts';
import type { Areas, Arrangement } from './team-tabs.ts';
import { terminalOf, terminalTab } from './terminal-tabs.ts';

const sideHome = singleGroup(['outline'], { id: 'side' });

export const closable = (tab: string) => tab !== 'chat' && tab !== 'outline' && tab !== 'changes';

/** Keep saved shells during reconnect. An unknown list differs from a confirmed empty list. */
export function forgetEndedTerminals(
	saved: Arrangement,
	terminals: ReadonlyMap<string, readonly string[] | undefined>,
	starting: { has(key: string): boolean }
): Arrangement {
	function keep(tab: string) {
		const at = terminalOf(tab);
		if (!at) return true;
		if (!terminals.has(at.workspaceId)) return false;
		const names = terminals.get(at.workspaceId);
		return starting.has(tab) || !names || names.includes(at.terminal);
	}
	const main = prune(saved.main, keep);
	const side = saved.side && prune(saved.side, keep);
	return main === saved.main && side === saved.side ? saved : { ...saved, main, side };
}

/** A tab that went by itself keeps its place, but must not come back in front by itself. */
export function sendTabBack(
	saved: Arrangement,
	tab: string,
	available: (tab: string) => boolean
): Arrangement {
	const exists = (other: string) => !!terminalOf(other) || available(other);
	const main = sendBack(saved.main, tab, exists);
	const side = saved.side && sendBack(saved.side, tab, exists);
	return main === saved.main && side === saved.side ? saved : { ...saved, main, side };
}

/** Restore the visible panes without forgetting temporarily unavailable files or diffs. */
export function restorePanes(
	saved: Arrangement,
	available: (tab: string) => boolean,
	terminals: ReadonlyMap<string, readonly string[] | undefined>,
	closing: ReadonlySet<string>
): Areas {
	const exists = (tab: string) => !!terminalOf(tab) || available(tab);
	let side = prune(
		outlineForWork(saved.main, saved.side ?? sideHome),
		(tab) => tab !== 'chat' && exists(tab)
	);
	let main = prune(saved.main, (tab) => tab !== 'outline' && exists(tab));
	const placed = new Set(tabsOf(side));
	// Shells opened elsewhere appear here. Task logs stay closed until requested.
	for (const [tree, names] of terminals) {
		for (const name of names ?? []) {
			if (jobOf(name)) continue;
			const key = terminalTab(tree, name);
			if (!closing.has(key) && !placed.has(key)) main = add(main, key);
		}
	}
	for (const tab of tabsOf(main)) placed.add(tab);
	side = add(side, 'outline', undefined, true);
	const home = groupsOf(side).find((group) => group.tabs.includes('outline'))?.id;
	for (const tab of ['changes', 'scratchpad', 'artifacts'])
		if (available(tab) && !placed.has(tab)) side = add(side, tab, home);
	return { main, side };
}

export function transferTab(
	areas: Areas,
	area: keyof Areas,
	tab: string,
	group: string,
	zone: Zone,
	before?: string | null
): Areas {
	const from = area === 'main' ? 'side' : 'main';
	const destination = insert(areas[area], tab, group, zone, before);
	if (destination === areas[area]) return areas;
	return { ...areas, [from]: close(areas[from], tab), [area]: destination };
}

export function closeTabIn({ main, side }: Areas, tab: string): Areas {
	return { main: close(main, tab), side: close(side, tab) };
}

export function panesOf({ main, side }: Areas) {
	return [...groupsOf(main), ...groupsOf(side)];
}

/** Compare both areas together so moving a tab never closes its underlying resource. */
export function paneChanges(previous: Areas, next: Areas) {
	const before = panesOf(previous);
	const after = panesOf(next);
	const remaining = new Set(after.flatMap((group) => group.tabs));
	const closed = before.flatMap((group) => group.tabs).filter((key) => !remaining.has(key));
	const shells = closed.flatMap((key) => {
		const at = terminalOf(key);
		// The task row owns the stop action.
		return at && !jobOf(at.terminal) ? [{ key, at }] : [];
	});
	const focus = after.findLast(
		({ active }) => active && terminalOf(active) && !before.some((group) => group.active === active)
	)?.active;
	return { closed, shells, focus, diffVisible: after.some((group) => group.active === 'diff') };
}

/** An empty checkout asks the person to choose one for the shortcut. */
export function focusedCheckout(
	tab: string,
	focus: {
		lead: string;
		checkout?: string;
		agent?: string;
		review?: string;
		turn?: string;
		source?: string;
	}
) {
	if (focus.checkout !== undefined) return focus.checkout;
	if (tab === 'chat') return focus.agent ?? focus.lead;
	if (tab === 'outline') return '';
	if (tab === 'diff' || tab === 'changes') return focus.review || '';
	if (tab === 'turn') return focus.turn;
	return terminalOf(tab)?.workspaceId ?? focus.source ?? focus.lead;
}
