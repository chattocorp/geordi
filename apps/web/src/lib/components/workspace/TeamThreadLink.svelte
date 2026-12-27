<script lang="ts">
	import Spinner from '@geordi/ui/Spinner.svelte';
	import { duration } from '#lib/format.ts';
	import type { TeamThread } from '#lib/server/team-threads.ts';
	import TeamAvatar from '@geordi/ui/TeamAvatar.svelte';
	import { THREAD_OUTCOMES, type Member } from './team-work.ts';

	let {
		session,
		thread,
		summary,
		showBranch,
		onopen
	}: {
		session: Member;
		/** Absent while the assignment waits for a free agent. */
		thread?: TeamThread;
		summary?: string;
		showBranch: boolean;
		onopen: (trigger: HTMLButtonElement) => void;
	} = $props();

	const working = $derived(thread && thread.took === undefined);
	const branch = $derived(
		showBranch ? (session.branch ?? session.worktreeId.slice(0, 8)) : undefined
	);
</script>

<button
	class={[
		'flex w-full min-w-0 items-center gap-3.5 rounded-control py-1 pr-1 text-left text-muted hover:bg-hover hover:text-ink @lg:items-baseline',
		thread ? 'text-xs' : 'text-sm'
	]}
	aria-haspopup="dialog"
	title={branch}
	onclick={(event) => onopen(event.currentTarget)}
>
	<span class="sr-only">Open {thread ? 'thread' : 'conversation'} for</span>
	<span class="grid w-8 shrink-0 place-items-center self-center">
		<TeamAvatar name={session.name} compact working={!!working && !session.asking} />
	</span>
	<span class="flex min-w-0 flex-1 flex-col gap-x-3 @lg:flex-row @lg:items-baseline">
		<span class="truncate text-sm font-semibold text-ink @lg:max-w-32" title={session.name}>
			{session.name}
		</span>
		{#if summary}<span class="min-w-0 flex-1 truncate" title={summary}>{summary}</span>{/if}
		{#if branch}
			<span
				class={['truncate code-dense', summary && 'hidden @2xl:block @2xl:max-w-48']}
				title={branch}
			>
				{branch}
			</span>
		{/if}
	</span>
	<span class="flex shrink-0 items-baseline gap-1.5">
		{#if !thread}
			Waiting for a free agent
		{:else if working}
			{#if session.asking}Waiting{:else}
				<span aria-hidden="true" class="flex self-center text-accent-ink"><Spinner /></span>
				<span>Working</span>
			{/if}
		{:else if thread.outcome}
			<span class:text-danger={thread.outcome === 'failed'}>
				{THREAD_OUTCOMES[thread.outcome]}
			</span>
		{:else if thread.took !== undefined}
			<span class="icon-[lucide--check] size-3.5 self-center text-ok" aria-hidden="true"></span>
			<span class="sr-only">Completed</span>
			<span class="whitespace-nowrap tabular-nums">{duration(thread.took)}</span>
		{/if}
		<span aria-hidden="true" class="icon-[lucide--chevron-right] size-3.5 self-center"></span>
	</span>
</button>
