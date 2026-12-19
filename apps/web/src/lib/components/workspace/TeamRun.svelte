<script module lang="ts">
	import type { WorktreeRun } from '#lib/server/views.ts';
	import type { TaskCommands } from './task-runner.svelte.ts';
	export type TeamExecution = TaskCommands & {
		watch: (id: string) => { current?: WorktreeRun; error?: { message: string } | null };
		startTerminal: (args: {
			workspaceId: string;
			terminal: string;
			cols: number;
			rows: number;
			initialCommand?: string;
		}) => Promise<unknown>;
		closeTerminal: (args: { workspaceId: string; terminal: string }) => Promise<unknown>;
	};
</script>

<script lang="ts">
	import { untrack } from 'svelte';
	import { JOB_TERMINAL } from '@geordi/protocol';
	import { problemOf } from '#lib/problem.ts';
	import { taskRunner } from './task-runner.svelte.ts';
	import TaskDialogs from './TaskDialogs.svelte';

	// Keyed by checkout in TeamChat. Changing cards or folding a section must
	// not lose an approval, a pending launch or a link that is about to open.
	let {
		id,
		tasks,
		execution,
		show,
		report
	}: {
		id: string;
		tasks: { current: boolean };
		execution: TeamExecution;
		show: (id: string, terminal: string) => void;
		report: (message: string | null) => void;
	} = $props();
	export const live = untrack(() => execution.watch(id));
	export const section = untrack(() => tasks);
	/** The person agrees to the repository's release tool being asked (FDR-007). */
	export function allowRelease(command: string) {
		execution
			.approveRun({ workspaceId: id, commands: [command] })
			.catch((error) => report(problemOf(error, 'Could not allow that')));
	}
	export const runner = untrack(() =>
		taskRunner(
			id,
			() => live.current ?? { config: null, terminals: [], startingJobs: [], finished: {} },
			execution,
			{
				show: (job) => show(id, JOB_TERMINAL + job),
				reveal: () => (section.current = true),
				report
			}
		)
	);
</script>

<TaskDialogs {runner} />
