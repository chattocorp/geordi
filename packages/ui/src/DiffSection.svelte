<script lang="ts">
	import type { Snippet } from 'svelte';
	import Disclosure from './Disclosure.svelte';
	import FittedPath from './FittedPath.svelte';
	import DiffStat from './DiffStat.svelte';

	let {
		path,
		added,
		removed,
		children
	}: {
		path: string;
		added: number | null;
		removed: number | null;
		children: Snippet;
	} = $props();
</script>

<Disclosure
	open={true}
	class="group/diff rounded-card bg-surface p-card-inset"
	summaryClass="rounded-t-card-inset rounded-b-card-inset px-2 py-1.5 hover:bg-hover group-open/diff:rounded-b-control"
>
	{#snippet heading()}
		<span class="icon-[lucide--file-code] size-3.5 shrink-0 text-muted"></span>
		<span class="flex min-w-0 flex-1 code-dense" title={path}><FittedPath {path} /></span>
		<DiffStat {added} {removed} />
	{/snippet}
	<div class="overflow-hidden rounded-card-inset rounded-t-control">{@render children()}</div>
</Disclosure>
