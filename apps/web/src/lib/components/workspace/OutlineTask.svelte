<script lang="ts">
	import Button from '@geordi/ui/Button.svelte';
	import { defaultsLabel, runningTasks } from '@geordi/ui/RunTools.svelte';
	import type TeamRun from './TeamRun.svelte';

	let { run, terminal, reveal }: { run: TeamRun; terminal: () => void; reveal: () => void } =
		$props();
	const runner = $derived(run.runner);
	const tasks = $derived(runner.tasks);
	const live = $derived(runningTasks(tasks, runner.jobState));
	const starting = $derived(live.some((task) => runner.jobState(task.name) === 'starting'));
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
	const defaults = $derived(tasks.some((task) => task.default));
	// The visible label gives way to the icon in narrow rows.
	const describe = (label: string) => ({ label, 'aria-label': label });
</script>

<span data-task-shortcut class="inline-flex shrink-0 items-center gap-1 text-ink">
	{#if live.length}
		<Button
			size="xs"
			variant="soft"
			class="tone-accent"
			icon="icon-[lucide--square]"
			working={starting}
			{...describe(starting ? 'Stop starting tasks' : 'Stop all tasks')}
			onclick={() => live.forEach((task) => runner.stop(task.name))}
		>
			<span class="@max-xl/outline:hidden">Stop</span>
		</Button>
	{:else if defaults}
		<Button
			size="xs"
			variant="soft"
			icon="icon-[lucide--play]"
			{...describe(`Play · Run ${defaultsLabel(tasks)}`)}
			onclick={runner.runDefault}
		>
			<span class="@max-xl/outline:hidden">Play</span>
		</Button>
	{:else if tasks.length}
		<Button
			size="xs"
			variant="soft"
			icon="icon-[lucide--list-video]"
			{...describe('Show tasks')}
			onclick={reveal}
		>
			<span class="@max-xl/outline:hidden">Tasks</span>
		</Button>
	{/if}
	{#if preview}
		{@const task = preview}
		<Button
			size="xs"
			variant="soft"
			class="tone-accent"
			icon="icon-[lucide--external-link]"
			{...describe(`Preview ${runner.labelOf(task.name)}`)}
			onclick={() => runner.launchTasks([task.name])}
		>
			<span class="@max-lg/outline:hidden">Preview</span>
		</Button>
	{/if}
	{#if failed}
		{@const name = failed.name}
		<Button
			size="xs"
			variant="soft"
			class="tone-danger"
			icon="icon-[lucide--circle-x]"
			{...describe(`Failed · Show output of ${runner.labelOf(name)}`)}
			onclick={() => runner.show(name)}
		>
			<span class="@max-xl/outline:hidden">Failed</span>
		</Button>
	{/if}
	<Button
		size="xs"
		variant="soft"
		icon="icon-[lucide--square-terminal]"
		{...describe('Open terminal')}
		disabled={!run.live.current?.terminalsReady || !!run.live.error}
		onclick={terminal}
	>
		<span class="@max-xl/outline:hidden">Terminal</span>
	</Button>
</span>
