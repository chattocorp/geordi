import { describe, expect, it } from 'vitest';
import { JOB_TERMINAL } from '@geordi/protocol';
import { groupsOf, open, singleGroup, splitOf, tabsOf } from '#lib/layout.ts';
import {
	closable,
	closeTabIn,
	focusedCheckout,
	forgetEndedTerminals,
	paneChanges,
	restorePanes,
	sendTabBack,
	transferTab
} from './team-panes.ts';
import { terminalTab } from './terminal-tabs.ts';

const shell = terminalTab('a', 'shell');
const log = terminalTab('a', JOB_TERMINAL + 'test');
const main = singleGroup(['chat']);
const side = singleGroup(['outline']);
const saved = { main, side: singleGroup(['outline', shell, log]) };

describe('restoring Team Chat panes', () => {
	it('keeps shells while reconnecting and starting, forgets ended tasks and removed worktrees', () => {
		const starting = new Set([shell]);
		expect(forgetEndedTerminals(saved, new Map([['a', undefined]]), starting)).toBe(saved);
		const ready = new Map([['a', []]]);
		const pending = forgetEndedTerminals(saved, ready, starting);
		expect(tabsOf(pending.side!)).toEqual(['outline', shell]);
		expect(tabsOf(forgetEndedTerminals(pending, ready, new Set()).side!)).toEqual(['outline']);
		expect(tabsOf(forgetEndedTerminals(saved, new Map(), starting).side!)).toEqual(['outline']);
	});

	it('adds shells from another window without duplicating moved shells or reopening task logs and closing shells', () => {
		const terminals = new Map([
			['a', ['shell', 'other', 'ending', JOB_TERMINAL + 'build', JOB_TERMINAL + 'test']]
		]);
		const areas = restorePanes(saved, () => true, terminals, new Set([terminalTab('a', 'ending')]));
		expect(tabsOf(areas.main)).toEqual(['chat', terminalTab('a', 'other')]);
		expect(tabsOf(areas.side)).toEqual([
			'outline',
			shell,
			log,
			'changes',
			'scratchpad',
			'artifacts'
		]);
	});

	it('puts notes beside the Outline and preserves a moved Changes tab', () => {
		const layout = {
			main: singleGroup(['chat', 'changes', 'turn']),
			side: splitOf('column', 0.5, singleGroup(['diff']), side)
		};
		const areas = restorePanes(layout, (tab) => tab !== 'turn', new Map(), new Set());
		expect(tabsOf(areas.main)).toEqual(['chat', 'changes']);
		expect(groupsOf(areas.side).map((group) => group.tabs)).toEqual([
			['diff'],
			['outline', 'scratchpad', 'artifacts']
		]);
		expect(tabsOf(layout.main)).toContain('turn');
	});

	it('adds Artifacts to a layout from before it, behind the tab in front, and keeps it where it was moved', () => {
		const before = { main, side: open(singleGroup(['outline', 'scratchpad']), 'scratchpad') };
		const added = restorePanes(before, () => true, new Map(), new Set());
		expect(groupsOf(added.side)[0]).toMatchObject({
			tabs: ['outline', 'scratchpad', 'changes', 'artifacts'],
			active: 'scratchpad'
		});
		const moved = { main: singleGroup(['chat', 'artifacts']), side };
		const kept = restorePanes(moved, () => true, new Map(), new Set());
		expect(tabsOf(kept.main)).toEqual(['chat', 'artifacts']);
		expect(tabsOf(kept.side)).not.toContain('artifacts');
		const gone = restorePanes(moved, (tab) => tab !== 'artifacts', new Map(), new Set());
		expect(tabsOf(gone.main)).toEqual(['chat']);
	});

	it.each(['main', 'side'] as const)('keeps a tab’s place in %s, but not in front', (area) => {
		const first = area === 'main' ? 'chat' : 'outline';
		const layout = { main, side, [area]: open(singleGroup([first, 'artifacts']), 'artifacts') };
		const back = sendTabBack(layout, 'artifacts', () => true);
		expect(groupsOf(back[area]!)[0]).toMatchObject({ tabs: [first, 'artifacts'], active: first });
		expect(sendTabBack(back, 'artifacts', () => true)).toBe(back);
		const alone = { main, side: splitOf('column', 0.5, side, singleGroup(['artifacts'])) };
		expect(sendTabBack(alone, 'artifacts', () => true)).toBe(alone);
	});

	const file = 'source:tree:plan.md';
	it.each([
		['main', ['chat', 'artifacts', file], 'artifacts', file, 'chat'],
		['main', ['chat', 'artifacts', file], file, file, 'chat'],
		['side', ['outline', 'scratchpad', 'artifacts'], 'artifacts', 'scratchpad', 'outline'],
		['side', ['outline', 'scratchpad', 'artifacts'], 'scratchpad', 'scratchpad', 'outline'],
		['side', ['outline', 'artifacts', shell], 'artifacts', 'scratchpad', shell]
	] as const)(
		'stays behind in %s when it fills again: %j, %s in front, without %s',
		(area, tabs, active, unavailable, front) => {
			const layout = { main, side, [area]: open(singleGroup([...tabs]), active) };
			const has = (artifacts: boolean) => (tab: string) =>
				tab === 'artifacts' ? artifacts : tab !== unavailable;
			const emptied = sendTabBack(layout, 'artifacts', has(false));
			for (const filled of [false, true]) {
				const shown = restorePanes(emptied, has(filled), new Map(), new Set())[area];
				expect(groupsOf(shown)[0].active).toBe(front);
				expect(tabsOf(shown).includes('artifacts')).toBe(filled);
			}
		}
	);

	it('restores a legacy Work sidebar without keeping unavailable tabs', () => {
		const areas = restorePanes(
			{ main, side: singleGroup(['work', 'turn']) },
			(tab) => ['chat', 'outline'].includes(tab),
			new Map(),
			new Set()
		);
		expect(tabsOf(areas.side)).toEqual(['outline']);
		expect(areas.main).toBe(main);
	});
});

describe('changing Team Chat panes', () => {
	it('moves a shell across areas without closing or refocusing it', () => {
		const previous = { main: open(main, shell), side };
		const next = transferTab(previous, 'side', shell, side.id, 'bottom');
		expect(tabsOf(next.main)).toEqual(['chat']);
		expect(groupsOf(next.side).map((group) => group.active)).toEqual(['outline', shell]);
		expect(paneChanges(previous, next)).toMatchObject({ closed: [], shells: [], focus: undefined });
		expect(transferTab(previous, 'side', shell, 'missing', 'center')).toBe(previous);
	});

	it('focuses the shell revealed by closing a task log and stops only the shell when closed', () => {
		const before = { main: open(open(main, shell), log), side };
		const next = closeTabIn(before, log);
		expect(paneChanges(before, next)).toMatchObject({ closed: [log], shells: [], focus: shell });
		expect(paneChanges(next, closeTabIn(next, shell)).shells).toEqual([
			{ key: shell, at: { workspaceId: 'a', terminal: 'shell' } }
		]);
	});

	it('distinguishes hidden and closed diffs across both areas', () => {
		const previous = { main, side: open(side, 'diff') };
		const next = { main, side: open(previous.side, 'outline') };
		expect(paneChanges(previous, next)).toMatchObject({ diffVisible: false, closed: [] });
		expect(paneChanges(next, previous).diffVisible).toBe(true);
		expect(paneChanges(next, closeTabIn(next, 'diff')).closed).toEqual(['diff']);
	});

	it('keeps required tabs open', () => {
		expect(
			['chat', 'outline', 'changes', 'scratchpad', 'artifacts', 'diff', shell, log].filter(closable)
		).toEqual(['scratchpad', 'artifacts', 'diff', shell, log]);
	});
});

describe('checkout for keyboard commands', () => {
	const focus = {
		lead: 'lead',
		agent: 'agent',
		review: 'review',
		turn: 'turn-tree',
		source: 'file-tree'
	};
	it('prefers an explicit checkout, even an empty one', () => {
		expect(focusedCheckout(shell, { ...focus, checkout: 'dialog' })).toBe('dialog');
		expect(focusedCheckout('chat', { ...focus, checkout: '' })).toBe('');
	});
	it('uses the worktree of the focused pane', () => {
		expect(
			['chat', 'outline', 'changes', 'diff', 'turn', shell, 'source:file-tree:path'].map((tab) =>
				focusedCheckout(tab, focus)
			)
		).toEqual(['agent', '', 'review', 'review', 'turn-tree', 'a', 'file-tree']);
	});
	it('asks for a checkout when a review has none and defaults ordinary tabs to the lead', () => {
		expect(focusedCheckout('diff', { lead: 'lead' })).toBe('');
		expect(focusedCheckout('scratchpad', { lead: 'lead' })).toBe('lead');
	});
});
