<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { Part } from '#lib/transcript.ts';
	import Markdown from '#lib/components/Markdown.svelte';
	import AgentText from '@geordi/ui/AgentText.svelte';
	import PatchView from '../PatchView.svelte';
	import { changedFiles } from '#lib/changedFiles.ts';
	import PlanCard from '#lib/components/PlanCard.svelte';
	import SubagentRow from '#lib/components/SubagentRow.svelte';
	import ToolGroup from '@geordi/ui/ToolGroup.svelte';
	import { getDetails } from '../../../routes/workspaces.remote';
	import PassingNote from './PassingNote.svelte';
	import Disclosure from '@geordi/ui/Disclosure.svelte';
	let {
		part,
		pictures,
		cwd,
		onrun,
		onopensubagent,
		dimmed = false,
		live = false,
		cursor,
		footer,
		reveal,
		backgroundIds
	}: {
		part: Exclude<Part, { kind: 'question' }>;
		pictures?: string;
		cwd?: string;
		onrun?: (command: string) => void;
		onopensubagent?: (id: string) => void;
		dimmed?: boolean;
		live?: boolean;
		cursor?: Snippet;
		footer?: Snippet;
		reveal?: { id: string; done: () => void };
		backgroundIds?: string[];
	} = $props();
	const workspaceFiles = changedFiles();
</script>

{#if part.kind === 'text'}
	<AgentText {cursor} text={part.text} {footer}>
		<Markdown {onrun} agentDirectives preserveLineBreaks text={part.text} {dimmed} {pictures} />
	</AgentText>
{:else if part.kind === 'subagent'}
	<SubagentRow child={part} {cwd} {pictures} onopen={onopensubagent} />
{:else if part.kind === 'tools'}
	<!-- live: the agent is at work, and this is the last thing it did -->
	<ToolGroup
		{PatchView}
		load={getDetails}
		workspace={workspaceFiles}
		tools={part.tools}
		{cursor}
		{cwd}
		{live}
		{reveal}
		{backgroundIds}
	/>
{:else if part.kind === 'plan'}
	{#key part.id}
		<PlanCard plan={part.plan} {pictures} />
	{/key}
{:else if part.interrupted}
	<PassingNote text="Interrupted" />
{:else if part.detail}
	<Disclosure summaryClass="min-h-7 w-fit max-w-full cursor-pointer text-sm">
		{#snippet heading()}{@render failure(part.error)}{/snippet}
		<pre
			class="mt-1 max-h-96 overflow-auto rounded-control bg-sunken p-3 code-dense whitespace-pre-wrap">{part.detail}</pre>
	</Disclosure>
{:else}
	<div class="flex min-h-7 items-center gap-2 text-sm">{@render failure(part.error)}</div>
{/if}

{#snippet failure(error: string)}
	<span class="mt-1 icon-[lucide--triangle-alert] size-4 shrink-0 self-start text-danger"></span>
	<span class="min-w-0 break-words whitespace-pre-line">{error}</span>
{/snippet}
