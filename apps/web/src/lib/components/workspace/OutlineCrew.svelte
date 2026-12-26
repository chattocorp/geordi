<script module lang="ts">
	export { face };
</script>

<script lang="ts">
	import Button from '@geordi/ui/Button.svelte';
	import { defaultsLabel, runningIcon, runningTasks } from '@geordi/ui/RunTools.svelte';
	import TeamAvatar from '@geordi/ui/TeamAvatar.svelte';
	import { isActive, isWorking, sessionId, type Member } from './team-work.ts';
	import type TeamRun from './TeamRun.svelte';

	/**
	 * In a folded row: who works there, and in the same place, once the row is pointed at or in
	 * focus, what to run there. So nothing moves, and the title gives up room for only one of the
	 * two. A running task keeps its sign, which becomes the way to stop it.
	 */
	let {
		crew,
		runs,
		openShell
	}: {
		/** Those at work first. */
		crew: Member[];
		/** What runs in its worktrees. With several, each has its own row to act in. */
		runs: TeamRun[];
		openShell: () => void;
	} = $props();
	const tasksOf = ({ runner }: TeamRun) => runningTasks(runner.tasks, runner.jobState);
	const busy = $derived(runs.find((run) => tasksOf(run).length));
	const run = $derived(runs.length === 1 && runs[0].live.current?.available ? runs[0] : undefined);
</script>

<!-- Still and dimmed once its turn is over. -->
{#snippet face(session: Member)}
	<span class={['block size-4 *:size-full', !isActive(session) && 'opacity-60']}>
		<TeamAvatar name={session.name} compact working={isWorking(session)} />
	</span>
{/snippet}

{#snippet sign({ runner }: TeamRun)}
	<span
		role="img"
		aria-label="Task running"
		class={[
			'col-start-1 row-start-1 grid size-6 place-items-center',
			run && 'pointer-coarse:hidden reveal:opacity-0'
		]}
	>
		<span class={['size-3.5', runningIcon(runner.tasks, runner.jobState)]}></span>
	</span>
{/snippet}

<div class="ml-1 grid shrink-0 items-center pointer-coarse:flex">
	{#if crew.length}
		<span
			aria-hidden="true"
			data-crew
			class={[
				'col-start-1 row-start-1 flex items-center gap-1 justify-self-end pr-1',
				busy && 'pl-7 pointer-coarse:pl-0',
				run && 'pointer-coarse:visible reveal:invisible'
			]}
		>
			{#each crew.slice(0, 3) as session, i (sessionId(session))}
				<span
					class={[
						i > (busy && run ? 0 : 1) && '@max-md/outline:hidden',
						i > 0 && 'pointer-coarse:@max-md/outline:hidden'
					]}
				>
					{@render face(session)}
				</span>
			{/each}
			{#if crew.length > 3}
				<span class="item-meta text-muted @max-md/outline:hidden">+{crew.length - 3}</span>
			{/if}
		</span>
	{/if}
	{#if run}
		{@const { runner, live } = run}
		{@const waiting = 'opacity-0 pointer-coarse:opacity-100 reveal:opacity-100'}
		<div class="col-start-1 row-start-1 tools">
			{#if busy}
				<span class="grid">
					{@render sign(run)}
					<Button
						variant="ghost"
						size="sm"
						label="Stop all"
						icon="icon-[lucide--circle-stop]"
						class={['col-start-1 row-start-1', waiting]}
						onclick={() => tasksOf(run).forEach(({ name }) => runner.stop(name))}
					/>
				</span>
			{:else if runner.tasks.some((task) => task.default)}
				<Button
					variant="ghost"
					size="sm"
					label="Run {defaultsLabel(runner.tasks)}"
					icon="icon-[lucide--play]"
					class={waiting}
					onclick={runner.runDefault}
				/>
			{/if}
			<!-- Not on the button: disabled, it has an opacity of its own. -->
			<span class={['grid', waiting]}>
				<Button
					variant="ghost"
					size="sm"
					label="Open terminal"
					icon="icon-[lucide--square-terminal]"
					disabled={!live.current?.terminalsReady || !!live.error}
					onclick={openShell}
				/>
			</span>
		</div>
	{:else if busy}
		<div class="col-start-1 row-start-1">{@render sign(busy)}</div>
	{/if}
</div>
