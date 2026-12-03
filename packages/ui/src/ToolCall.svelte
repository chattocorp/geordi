<script lang="ts">
	import type { ToolDiff } from '@geordi/protocol';
	import type { Component } from 'svelte';
	import type { ChangedFiles, ToolEntry } from './tools.ts';
	import Disclosure from './Disclosure.svelte';
	import { filesOf, iconOf, relativeTo, titleOf } from './tools.ts';
	import ToolTitle from './ToolTitle.svelte';

	type Props = Omit<ToolEntry, 'id'> & {
		workspace?: ChangedFiles;
		PatchView?: Component<{ diff: ToolDiff; cwd?: string }>;
		/** The session's worktree, so paths inside it can be shown relative to it. */
		cwd?: string;
		/** Whether it is running right now. One without output in a turn that is over never finished. */
		running?: boolean;
	};
	let {
		output,
		isError,
		diff,
		cwd,
		workspace,
		PatchView,
		running = false,
		...tool
	}: Props = $props();

	let open = $state(false);

	const parts = $derived(titleOf(tool, cwd));
	const pending = $derived(running && output === null);
	const input = $derived(relativeTo(cwd, tool.input));
	const showInput = $derived(
		input !== '' && input !== '{}' && !parts.some((part) => part.code && part.text === input)
	);

	// The files it names lead to them, in the workspace: to the changes made to a file it
	// changed, else to the file.
	const files = $derived(workspace ? filesOf(tool.locations, cwd ?? workspace.root) : []);
	const changes = $derived(
		tool.toolKind === 'edit' || tool.toolKind === 'delete' || tool.toolKind === 'move'
	);
	function show(path: string, line?: number) {
		if (changes && workspace?.paths.has(path)) workspace.open(path);
		else workspace?.openSource(path, line);
	}
</script>

<Disclosure bind:open summaryClass="px-1 py-1 text-sm hover:bg-hover">
	{#snippet heading()}
		<span
			data-live={running || undefined}
			class={[
				'grid size-6 shrink-0 place-items-center rounded-control',
				running && 'edge-live before:p-px',
				isError ? 'text-danger' : 'text-muted'
			]}
		>
			<span class={['size-3.5', iconOf(tool)]}></span>
		</span>
		<ToolTitle {parts} class="flex-1" />
		{#if running}
			<span class="sr-only">Running</span>
		{:else if isError}
			<span class="sr-only">Failed</span>
		{/if}
	{/snippet}

	<div class="ms-9 me-1 mb-2 space-y-2">
		{#if files.length}
			<p class="flex flex-wrap gap-x-3 code-dense">
				{#each files as { path, line } (path)}
					<button type="button" class="file-link" onclick={() => show(path, line)}>
						{path}{line && line > 1 ? `:${line}` : ''}
					</button>
				{/each}
			</p>
		{/if}
		{#if diff && PatchView}
			{#if open}<PatchView {diff} {cwd} />{/if}
		{:else if showInput || output || !pending}
			<div class="space-y-2 rounded-control bg-sunken p-2 code-dense">
				{#if showInput}
					<pre class="overflow-x-auto whitespace-pre-wrap">{input}</pre>
				{/if}
				{#if output}
					<pre
						class={[
							'max-h-96 overflow-auto whitespace-pre-wrap',
							isError && 'text-danger'
						]}>{output}</pre>
				{:else if !pending}
					<p class="text-muted">{output === null ? 'It was interrupted.' : 'No output.'}</p>
				{/if}
			</div>
		{/if}
	</div>
</Disclosure>
