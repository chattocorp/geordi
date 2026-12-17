<script lang="ts">
	import Spinner from '@geordi/ui/Spinner.svelte';
	import { duration } from '#lib/format.ts';
	import type { TeamThread } from '#lib/server/team-threads.ts';
	import TeamAvatar from './TeamAvatar.svelte';
	import type { Member } from './team-work.ts';

	let {
		session,
		thread,
		showBranch,
		onthread
	}: {
		session: Member;
		thread: TeamThread;
		showBranch: boolean;
		onthread: (input: number, trigger: HTMLButtonElement) => void;
	} = $props();

	const working = $derived(thread.took === undefined);
	const branch = $derived(
		showBranch ? (session.branch ?? session.worktreeId.slice(0, 8)) : undefined
	);
</script>

<button
	class="-ml-1 flex max-w-full items-center gap-2 rounded-control p-1 text-left text-xs text-muted hover:bg-hover hover:text-ink"
	aria-haspopup="dialog"
	onclick={(event) => onthread(thread.input, event.currentTarget)}
>
	<span class="sr-only">Open thread for</span>
	<TeamAvatar name={session.name} compact working={working && !session.asking} />
	<span class="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
		<span class="flex max-w-full min-w-0 items-center gap-2">
			<span class="max-w-28 shrink-0 truncate font-medium" title={session.name}>
				{session.name}
			</span>
			{#if branch}<span class="max-w-52 truncate code-dense" title={branch}>
					{branch}
				</span>{/if}
		</span>
		<span class="flex min-w-0 flex-wrap items-center gap-x-1.5">
			{#if working}
				{#if session.asking}Waiting{:else}
					<span class="flex items-center gap-1.5">
						<span aria-hidden="true" class="flex text-accent-ink"><Spinner /></span>
						<span>Working</span>
					</span>
				{/if}
			{:else if thread.outcome}
				<span class:text-danger={thread.outcome === 'failed'}>
					{thread.outcome === 'failed' ? 'Failed' : 'Stopped'}
				</span>
			{/if}
			{#if (working || thread.outcome) && (thread.tools || thread.subagents)}
				<span class="text-faint" aria-hidden="true">·</span>
			{/if}
			{#if thread.tools}<span>
					{thread.tools} tool {thread.tools === 1 ? 'call' : 'calls'}
				</span>{/if}
			{#if thread.tools && thread.subagents}<span class="text-faint" aria-hidden="true">
					·
				</span>{/if}
			{#if thread.subagents}<span>
					{thread.subagents}
					{thread.subagents === 1 ? 'subagent' : 'subagents'}
				</span>{/if}
			{#if thread.took !== undefined}
				{#if !thread.tools && !thread.subagents && !thread.outcome}Activity{/if}
				<span class="text-faint" aria-hidden="true">·</span>
				<span class="whitespace-nowrap tabular-nums">{duration(thread.took)}</span>
			{/if}
		</span>
	</span>
	<span aria-hidden="true" class="icon-[lucide--chevron-right] size-3.5 shrink-0"></span>
</button>
