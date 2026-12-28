<script lang="ts">
	import type { Snippet } from 'svelte';
	import Button from './Button.svelte';
	import Disclosure from './Disclosure.svelte';
	import FittedPath from './FittedPath.svelte';
	import DiffStat from './DiffStat.svelte';
	import ViewedToggle from './ViewedToggle.svelte';

	let {
		path,
		added,
		removed,
		viewed,
		onviewed,
		onopen,
		loading = false,
		children
	}: {
		path: string;
		added: number | null;
		removed: number | null;
		/** Whether the file was marked as viewed (FDR-023): then it starts folded away. */
		viewed?: boolean;
		/** Given, the file can be marked as viewed from its heading. */
		onviewed?: (viewed: boolean) => void;
		onopen?: (path: string) => void;
		/** Its diff is loading again: it can't be marked until it shows what would be. */
		loading?: boolean;
		children: Snippet;
	} = $props();
</script>

<Disclosure
	open={!viewed}
	class="group/diff rounded-card bg-surface p-card-inset"
	summaryClass="group rounded-t-card-inset rounded-b-card-inset px-2 py-1.5 hover:bg-hover group-open/diff:rounded-b-control"
>
	{#snippet heading()}
		<span class="icon-[lucide--file-code] size-3.5 shrink-0 text-muted"></span>
		<span class="flex min-w-0 flex-1 code-dense" title={path}><FittedPath {path} /></span>
		<DiffStat {added} {removed} />
		{#if onopen}
			<Button
				variant="ghost"
				size="xs"
				icon="icon-[lucide--file-diff]"
				label="Open file diff"
				aria-label="Open diff for {path}"
				onclick={(event) => {
					event.preventDefault();
					event.stopPropagation();
					onopen(path);
				}}
			>
				Open file
			</Button>
		{/if}
		{#if onviewed}<ViewedToggle
				{path}
				viewed={!!viewed}
				disabled={loading}
				onchange={onviewed}
			/>{/if}
	{/snippet}
	<div class="overflow-hidden rounded-card-inset rounded-t-control">{@render children()}</div>
</Disclosure>
