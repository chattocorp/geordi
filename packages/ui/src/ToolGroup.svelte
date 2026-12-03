<script lang="ts">
	import Disclosure from './Disclosure.svelte';
	import { summaryTitleOf } from './tools.ts';
	import type { ToolEntry } from './tools.ts';
	import type { ComponentProps, Snippet } from 'svelte';
	import ToolCall from './ToolCall.svelte';
	import ToolTitle from './ToolTitle.svelte';

	type Props = Pick<ComponentProps<typeof ToolCall>, 'workspace' | 'PatchView'> & {
		tools: ToolEntry[];
		open?: boolean;
		cursor?: Snippet;
		cwd?: string;
		/** Whether the agent is at work on this very group: its last tool may still be running. */
		live?: boolean;
		backgroundIds?: string[];
		reveal?: { id: string; done: () => void };
	};
	let {
		tools,
		cwd,
		workspace,
		PatchView,
		live = false,
		cursor,
		open = $bindable(false),
		backgroundIds = [],
		reveal
	}: Props = $props();

	/** The tool that is running right now, if one is: the only one worth watching. */
	const active = $derived(live ? tools.findLast((tool) => tool.output === null) : undefined);
	const latest = $derived(tools.at(-1));

	function activityOf(tool: ToolEntry) {
		if (tool.isError) return '';
		if (backgroundIds.includes(tool.id)) return 'running in the background';
		return tool === active ? 'running' : '';
	}
</script>

<!-- with room on both sides: it stands between what was said before and after -->
<!-- first in a reply, its row is centred on the avatar beside it -->
<Disclosure
	bind:open
	class="relative py-1 first:pt-0"
	summaryClass={open
		? 'absolute left-1 z-1 mt-1.5 size-7 text-muted hover:bg-hover hover:text-ink [&>span]:mx-auto'
		: 'min-h-7 px-2 text-sm text-muted hover:bg-hover hover:text-ink'}
>
	{#snippet heading()}
		{#if open}
			<span class="sr-only">Collapse tool calls</span>
		{:else if latest}
			{@const status = latest.isError ? 'failed' : activityOf(latest)}
			<span class="sr-only">Tool calls</span>
			<ToolTitle parts={summaryTitleOf(latest, cwd)} class={latest.isError ? 'text-danger' : ''} />
			{#if status}<span class="sr-only">{status}</span>{/if}
			{#if cursor}<span class="inline-flex shrink-0">{@render cursor()}</span>{/if}
		{/if}
	{/snippet}

	<div class="pl-7">
		{#each tools as tool (tool.id)}
			<div
				{@attach reveal?.id === tool.id
					? (node) => {
							const details = node.closest('details');
							const call = node.querySelector('details');
							if (details && call) {
								details.open = call.open = true;
								call.querySelector('summary')?.focus();
								reveal?.done();
							}
						}
					: undefined}
			>
				<ToolCall {...tool} {workspace} {PatchView} {cwd} running={!!activityOf(tool)} />
			</div>
		{/each}
	</div>
</Disclosure>
{#if open && cursor}{@render cursor()}{/if}
