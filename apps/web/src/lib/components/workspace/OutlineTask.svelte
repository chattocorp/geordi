<script lang="ts">
	import { runningIcon, runningTasks } from '@geordi/ui/RunTools.svelte';
	import type { TaskRunner } from './task-runner.svelte.ts';

	let { runner, reveal }: { runner: TaskRunner; reveal: () => void } = $props();
	const tasks = $derived(runner.tasks);
	const live = $derived(runningTasks(tasks, runner.jobState));
	const preview = $derived.by(() => {
		const ready = live.filter((task) => task.href && runner.jobState(task.name) === 'running');
		return ready.find((task) => task.default) ?? ready[0];
	});
	const failed = $derived(
		tasks.find((task) => {
			const state = runner.jobState(task.name);
			return typeof state === 'object' && state.ended !== 0;
		})
	);
	const starting = $derived(tasks.find((task) => runner.jobState(task.name) === 'starting'));
	const current = $derived(failed ?? preview ?? starting ?? live[0]);
	const output = $derived(current && runner.hasTerminal(current.name) ? current.name : undefined);
	const label = $derived.by(() => {
		if (failed) return 'Failed';
		if (preview) return 'Preview';
		if (starting) return 'Starting';
		return live.length ? 'Running' : 'Tasks';
	});
	const hint = $derived(current ? runner.labelOf(current.name) : '');
	const title = $derived(
		preview && !failed
			? 'Preview ' + hint
			: output
				? label + ' · Show output of ' + hint
				: 'Show tasks' + (hint ? ' · ' + hint : '')
	);
	function activate() {
		if (preview && !failed) runner.launchTasks([preview.name]);
		else if (output) runner.show(output);
		else reveal();
	}
</script>

<span
	data-task-shortcut
	class="mr-1 inline-flex shrink-0 items-center rounded-full text-xs font-medium {failed
		? 'tone-danger'
		: current
			? 'tone-accent'
			: 'text-muted'}"
>
	<button
		type="button"
		{title}
		aria-label={title}
		class="inline-flex h-6 items-center gap-1 rounded-full px-1.5 hover:bg-current/10"
		onclick={activate}
	>
		{#if failed}
			<span class="icon-[lucide--circle-x] size-3.5"></span>
		{:else if preview}
			<span class="icon-[lucide--external-link] size-3.5"></span>
		{:else if live.length}
			<span role="img" aria-label="Task running" class="grid place-items-center">
				<span class={['size-3.5', runningIcon(tasks, runner.jobState)]}></span>
			</span>
		{:else}
			<span class="icon-[lucide--list-video] size-3.5"></span>
		{/if}
		<span class="@max-2xs/outline:hidden">{label}</span>
	</button>
	{#if preview && output && !failed}
		<button
			type="button"
			title="Show output of {hint}"
			aria-label="Show output of {hint}"
			class="grid size-6 place-items-center rounded-full hover:bg-current/10"
			onclick={() => runner.show(preview.name)}
		>
			<span class="icon-[lucide--square-terminal] size-3.5"></span>
		</button>
	{/if}
</span>
