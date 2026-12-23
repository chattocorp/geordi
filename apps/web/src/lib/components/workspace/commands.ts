import type { Command } from '#lib/commands.ts';

import { snoozeDeadline, snoozeOptions, type SnoozedUntil } from '#lib/snooze.ts';

type Named = { name: string; label: string };

export type CheckoutSource = {
	/** Its terminals, if it can have any. */
	shells: { tab: string; title: string }[] | null;
	/** Whether the run shortcut does something. */
	canRunDefault: boolean;
	/**
	 * The repository's tasks: whether each is running, whether it has a URL to open, and
	 * whether that is all it does (it starts nothing).
	 */
	tasks: (Named & { live: boolean; opens: boolean; onlyOpens: boolean })[];
	/** Jobs whose output there is to read. */
	outputs: Named[];
	show(tab: string): void;
	/** Goes to a terminal, or opens one: whatever the terminal shortcut does. */
	terminal(): void;
	newTerminal(): void;
	runDefault(): void;
	/** Runs a task, or opens it where it is only a URL. */
	runTask(name: string): void;
	stop(task: string): void;
	showOutput(job: string): void;
};
export function checkoutCommands(at: CheckoutSource): Command[] {
	const commands: Command[] = [];
	const add = (group: string, ...items: Omit<Command, 'group'>[]) =>
		commands.push(...items.map((item) => ({ ...item, group })));

	if (at.shells) {
		// ahead of New terminal, which shows the same shortcut while there is no terminal yet
		add(
			'Terminals',
			{
				id: 'terminal',
				label: 'Terminal',
				shortcut: 'terminal',
				unlisted: true,
				run: at.terminal
			},
			...at.shells.map(({ tab, title }) => ({
				id: tab,
				label: title,
				icon: 'icon-[lucide--square-terminal]',
				run: () => at.show(tab)
			})),
			{
				id: 'new-terminal',
				label: 'New terminal',
				icon: 'icon-[lucide--square-plus]',
				shortcut: at.shells.length ? undefined : 'terminal',
				run: at.newTerminal
			}
		);
	}

	if (at.canRunDefault)
		add('Tasks', {
			id: 'run-default',
			label: at.tasks.length ? 'Run default tasks' : 'Show tasks',
			icon: 'icon-[lucide--play]',
			shortcut: 'runDefault',
			run: at.runDefault
		});
	add(
		'Tasks',
		...at.tasks.map(({ name, label, live, opens, onlyOpens }) =>
			live
				? {
						id: `stop:${name}`,
						label: `Stop ${label}`,
						icon: 'icon-[lucide--square]',
						run: () => at.stop(name)
					}
				: {
						id: `task:${name}`,
						label: `${onlyOpens ? 'Open' : 'Run'} ${label}`,
						// one that starts something first is found by either word
						keywords: opens ? `open ${label}` : undefined,
						icon: onlyOpens ? 'icon-[lucide--external-link]' : 'icon-[lucide--play]',
						run: () => at.runTask(name)
					}
		)
	);
	add(
		'Tasks',
		...at.outputs.map(({ name, label }) => ({
			id: `output:${name}`,
			label: `Output of ${label}`,
			icon: 'icon-[lucide--scroll-text]',
			run: () => at.showOutput(name)
		}))
	);
	return commands;
}
export function managementCommands(at: {
	locked: boolean | null;
	snoozed: boolean | null;
	lock(locked: boolean): void;
	snooze(until: SnoozedUntil): void;
}): Command[] {
	const commands: Command[] = [];
	const add = (group: string, ...items: Omit<Command, 'group'>[]) =>
		commands.push(...items.map((item) => ({ ...item, group })));
	if (at.locked !== null)
		add('Workspace', {
			id: 'lock',
			label: at.locked ? 'Unlock workspace' : 'Lock workspace',
			keywords: 'archive keep',
			icon: at.locked ? 'icon-[lucide--lock-open]' : 'icon-[lucide--lock]',
			run: () => at.lock(!at.locked)
		});
	if (at.snoozed !== null) {
		add(
			'Workspace',
			...snoozeOptions.map(({ id, label }) => ({
				id: `snooze:${id}`,
				label: `Snooze ${label.charAt(0).toLowerCase()}${label.slice(1)}`,
				keywords: 'sleep hide later',
				icon: 'icon-[lucide--moon]',
				run: () => at.snooze(snoozeDeadline(id))
			}))
		);
		if (at.snoozed)
			add('Workspace', {
				id: 'unsnooze',
				label: 'Unsnooze',
				keywords: 'wake',
				icon: 'icon-[lucide--sun]',
				run: () => at.snooze(null)
			});
	}
	return commands;
}

export function sidebarCommand(open: boolean, run: () => void): Command {
	return {
		group: 'Windows',
		id: 'toggle-side',
		label: open ? 'Hide right sidebar' : 'Show right sidebar',
		keywords: 'changes terminals',
		icon: open ? 'icon-[lucide--panel-right-close]' : 'icon-[lucide--panel-right-open]',
		shortcut: 'toggleSide',
		run
	};
}

export function fileCommands(paths: string[], openDiff: (path: string) => void): Command[] {
	return paths.map((path) => ({
		group: 'Changed files',
		id: 'diff:' + path,
		label: path.split('/').at(-1) ?? path,
		icon: 'icon-[lucide--file-diff]',
		detail: path.split('/').slice(0, -1).join('/') || undefined,
		keywords: path,
		run: () => openDiff(path)
	}));
}
