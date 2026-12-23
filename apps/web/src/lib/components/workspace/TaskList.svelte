<script lang="ts">
	import { inOutline } from '@geordi/ui/outline';
	import RunPane from '@geordi/ui/RunPane.svelte';
	import Notice from '#lib/ui/Notice.svelte';
	import type { TaskRunner } from './task-runner.svelte.ts';
	const linkClass = inOutline() ? 'item outline-row px-2' : 'item px-2 py-1.5';
	let {
		runner,
		foldKey,
		configPending = false
	}: { runner: TaskRunner; foldKey?: string; configPending?: boolean } = $props();
	const { tasks, config, jobState, hasTerminal, launchTasks, stop, show, readyLinks, labelOf } =
		$derived(runner);
</script>

<RunPane
	{tasks}
	stateOf={jobState}
	{hasTerminal}
	run={(name, showTerminal) => launchTasks([name], undefined, showTerminal)}
	{stop}
	{show}
	loading={configPending}
	flush
	{foldKey}
>
	{#each readyLinks as [name, href] (name)}
		<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- the task URL belongs to its local server -->
		<a class={linkClass} {href} target="_blank" rel="noopener">
			Open {labelOf(name)} in browser
		</a>
	{/each}
	{#if config?.problem}
		<div class="px-2">
			<Notice>The repository's configuration can't be read: {config.problem}</Notice>
		</div>
	{/if}
</RunPane>
