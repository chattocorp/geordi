import type { Command } from '#lib/commands.ts';
import { checkoutCommands } from './commands.ts';
import type TeamRun from './TeamRun.svelte';
import { jobOf } from './task-runner.svelte.ts';
import { terminalTab, terminalOf } from './terminal-tabs.ts';

export function teamCheckoutCommands(
	tree: string,
	run: TeamRun,
	active: string | undefined,
	openShell: (id: string, command?: string, fresh?: boolean) => void,
	showTerminal: (id: string, name: string) => void,
	reveal: () => void
): Command[] {
	const { runner, live } = run;
	const state = live.current;
	if (!state?.available || !state.terminalsReady) return [];
	const names = state.terminals.filter((name) => !jobOf(name)).sort();
	const shells = names.map((name, i) => ({
		tab: terminalTab(tree, name),
		title: 'Terminal ' + (i + 1)
	}));
	const defaults = runner.tasks.filter((t) => t.default);
	// the default tasks first, as in the Tasks list
	const tasks = [...defaults, ...runner.tasks.filter((t) => !t.default)];
	return checkoutCommands({
		shells,
		canRunDefault: !!runner.config,
		tasks: tasks.map(({ name, label, command, href, needs }) => ({
			name,
			label: label ?? name,
			live: !!command && runner.runLive(name),
			opens: !!href,
			onlyOpens: !command && needs.length === 0
		})),
		outputs: state.terminals.flatMap((term) => {
			const name = jobOf(term);
			return name ? [{ name, label: runner.labelOf(name) }] : [];
		}),
		show: (tab) => showTerminal(tree, terminalOf(tab)!.terminal),
		terminal: () => {
			if (document.activeElement?.closest('.xterm')) openShell(tree, undefined, true);
			else if (active && names.includes(active)) showTerminal(tree, active);
			else openShell(tree);
		},
		newTerminal: () => openShell(tree, undefined, true),
		runDefault: () => {
			if (!defaults.length) reveal();
			runner.runDefault();
		},
		runTask: (name) => runner.launchTasks([name]),
		stop: runner.stop,
		showOutput: runner.show
	});
}

// Scope IDs as well as labels. Equal job names, paths and PR numbers are common.
export function scopedCommands(
	commands: Command[],
	tree: string,
	detail: string,
	keywords: string,
	current: boolean
) {
	return commands.map((c) => ({
		...c,
		id: JSON.stringify([tree, c.id]),
		detail: [c.detail, detail].filter(Boolean).join(' · '),
		keywords: [keywords, c.keywords].join(' '),
		shortcut: current ? c.shortcut : undefined
	}));
}
