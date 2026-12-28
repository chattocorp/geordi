<script module lang="ts">
	import type { Task } from '@geordi/protocol';
	import { progressIcon } from './ProgressIcon.svelte';
	import { runningJobIcon } from './RunningJob.svelte';
	import type { JobState } from './JobMark.svelte';

	type StateOf = (task: string) => JobState;
	export function runningTasks(tasks: Task[], stateOf: StateOf) {
		return tasks.filter(
			(task) => task.command && ['running', 'starting'].includes(stateOf(task.name) as string)
		);
	}
	/** The sign of all that runs: what is starting first, then what listens, then what works away. */
	export function runningIcon(tasks: Task[], stateOf: StateOf) {
		const running = runningTasks(tasks, stateOf);
		if (running.some((task) => stateOf(task.name) === 'starting')) return progressIcon;
		return runningJobIcon(running.some((task) => task.ports.length > 0));
	}
	/** What running the default tasks is called. */
	export function defaultsLabel(tasks: Task[]) {
		const defaults = tasks.filter((task) => task.default);
		return defaults.length === 1 ? (defaults[0].label ?? defaults[0].name) : 'default tasks';
	}
</script>

<script lang="ts">
	import Button from './Button.svelte';
	import { hint, type ShortcutId } from './keys.ts';

	/**
	 * What is done with all of a repository's tasks (FDR-006): running
	 * the default tasks (what the shortcut does), and stopping everything that runs. The
	 * run button shows how they are with the icons the tasks have themselves (`JobMark`).
	 */
	let {
		tasks,
		labelled = false,
		shortcut,
		stateOf,
		runDefault,
		stop
	}: {
		tasks: Task[];
		labelled?: boolean;
		/** Named in the run button's title: what else does. */
		shortcut?: ShortcutId;
		stateOf: StateOf;
		/** Runs the default tasks, together. */
		runDefault: () => void;
		stop: (task: string) => void;
	} = $props();

	const defaults = $derived(tasks.filter((task) => task.default));
	const running = $derived(runningTasks(tasks, stateOf));
	const icon = $derived(running.length ? runningIcon(tasks, stateOf) : 'icon-[lucide--play]');
	const name = $derived(defaultsLabel(tasks));
	// Outline already offers the running default's preview on its worktree and task rows.
	const previewAvailable = $derived(
		labelled && defaults.length === 1 && defaults[0].href && stateOf(defaults[0].name) === 'running'
	);
</script>

{#snippet runLabel()}Run{/snippet}
{#if defaults.length && !previewAvailable}
	<Button
		variant={labelled ? 'secondary' : 'ghost'}
		size={labelled ? 'xs' : 'sm'}
		children={labelled ? runLabel : undefined}
		{icon}
		label="Run {name}{shortcut ? ` (${hint(shortcut)})` : ''}"
		aria-label="Run {name}"
		onclick={runDefault}
	/>
{/if}
{#if running.length}
	<Button
		variant="ghost"
		size="sm"
		icon="icon-[lucide--circle-stop]"
		label="Stop all"
		onclick={() => running.forEach((task) => stop(task.name))}
	/>
{/if}
