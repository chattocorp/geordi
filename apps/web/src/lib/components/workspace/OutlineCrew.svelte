<script module lang="ts">
	export { face };
</script>

<script lang="ts">
	import { runningIcon, runningTasks } from '@geordi/ui/RunTools.svelte';
	import TeamAvatar from '@geordi/ui/TeamAvatar.svelte';
	import { isActive, isWorking, sessionId, type Member } from './team-work.ts';
	import type TeamRun from './TeamRun.svelte';
	import OutlineTask from './OutlineTask.svelte';

	let {
		crew,
		terminal,
		reveal,
		runs
	}: {
		/** Those at work first. */
		crew: Member[];
		terminal?: () => void;
		reveal?: () => void;
		/** What runs in its worktrees. */
		runs: TeamRun[];
	} = $props();
	const busy = $derived(
		runs.find(({ runner }) => runningTasks(runner.tasks, runner.jobState).length)?.runner
	);
</script>

<!-- Still and dimmed once its turn is over. -->
{#snippet face(session: Member)}
	<span class={['block size-4 *:size-full', !isActive(session) && 'opacity-60']}>
		<TeamAvatar name={session.name} compact working={isWorking(session)} />
	</span>
{/snippet}

<div class="ml-1 flex shrink-0 items-center">
	{#if crew.length}
		<span aria-hidden="true" data-crew class="flex items-center gap-1 pr-1">
			{#each crew.slice(0, 3) as session, i (sessionId(session))}
				<span
					class={[
						i > (busy ? 0 : 1) && '@max-md/outline:hidden',
						i > 0 && '@max-xs/outline:hidden'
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
	{#if terminal && reveal && runs[0]?.live.current?.available}
		<OutlineTask run={runs[0]} {terminal} {reveal} />
	{:else if busy}
		<span role="img" aria-label="Task running" class="grid size-6 place-items-center">
			<span class={['size-3.5', runningIcon(busy.tasks, busy.jobState)]}></span>
		</span>
	{/if}
</div>
