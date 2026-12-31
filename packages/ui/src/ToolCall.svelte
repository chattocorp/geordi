<script lang="ts">
	import type { ToolDiff } from '@geordi/protocol';
	import type { Component } from 'svelte';
	import type { ChangedFiles, Details, LoadDetails, ToolEntry } from './tools.ts';
	import LoadFailed from './LoadFailed.svelte';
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
		/** Reads what the conversation leaves out, once opened. */
		load?: LoadDetails;
	};
	let {
		output: said,
		isError,
		diff: changed,
		source,
		load,
		cwd,
		workspace,
		PatchView,
		running = false,
		...tool
	}: Props = $props();

	let open = $state(false);

	const parts = $derived(titleOf(tool, cwd));
	const pending = $derived(running && said === null);

	// Once it has finished, the rest of it is asked for when it is opened.
	const partial = $derived(said !== null && !!source && !!load);
	const left = $derived(open && partial && source ? load?.(source) : undefined);
	const waiting = $derived(partial && !left?.current);
	// What it showed while it ran stays until the rest is there: the row must not shrink and grow.
	let live: Details = {};
	const details = $derived.by((): Details => {
		if (partial) return left?.current ?? live;
		return (live = { input: tool.input, output: said ?? undefined, diff: changed });
	});
	/** What the title does not already say of its input. */
	const input = $derived.by(() => {
		const given = details.input ?? '';
		return given === '{}' || (parts.length === 2 && parts[1].text === given)
			? ''
			: relativeTo(cwd, given);
	});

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

<Disclosure bind:open summaryClass="px-3.5 py-2 text-sm hover:bg-hover">
	{#snippet heading()}
		<span
			data-live={running || undefined}
			class={[
				'grid size-6 shrink-0 place-items-center rounded-control',
				running && 'edge-live before:p-px',
				isError ? 'tone-danger' : 'bg-sunken text-muted'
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

	{#if files.length}
		<p class="mx-3.5 mb-2 flex flex-wrap gap-x-3 code-dense">
			{#each files as { path, line } (path)}
				<button type="button" class="file-link" onclick={() => show(path, line)}>
					{path}{line && line > 1 ? `:${line}` : ''}
				</button>
			{/each}
		</p>
	{/if}
	{#if details.diff && PatchView}
		<!-- drawn only once opened: the viewer is loaded on first use -->
		<div class="mx-3.5 mb-3">
			{#if open}<PatchView diff={details.diff} {cwd} />{/if}
		</div>
	{:else if input || !waiting}
		<div class="mx-3.5 mb-3 overflow-hidden rounded-control bg-sunken code-dense">
			{#if input}
				<pre class="overflow-x-auto p-3 whitespace-pre-wrap">{input}</pre>
			{/if}
			{#if details.output}
				<pre
					class={[
						'max-h-96 overflow-auto border-t border-line p-3 whitespace-pre-wrap first:border-t-0',
						isError && 'text-danger'
					]}>{details.output}</pre>
			{:else if !pending && !waiting}
				<p class="p-3 text-muted">{said === null ? 'It was interrupted.' : 'No output.'}</p>
			{/if}
		</div>
	{/if}
	<!-- it comes at once: nothing is said unless it does not -->
	{#if waiting && left?.error}
		<div class="mx-3.5 mb-3 rounded-control bg-sunken px-3 py-2">
			<LoadFailed text="Could not load this." query={left} />
		</div>
	{/if}
</Disclosure>
