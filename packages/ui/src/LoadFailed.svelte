<script lang="ts">
	import Button from './Button.svelte';
	import type { LoadDetails } from './tools.ts';

	/**
	 * Says that something could not be loaded, and asks for it again. A query keeps its failure
	 * for as long as it is cached, so that opening the same thing anew would not.
	 */
	let { text, query }: { text: string; query: ReturnType<LoadDetails> } = $props();
</script>

<div role="status" class="flex flex-wrap items-center gap-2 text-sm text-muted">
	{text}
	<!-- failing again leaves the query's error, and this, as they were -->
	<Button
		size="sm"
		variant="ghost"
		icon="icon-[lucide--rotate-cw]"
		busy={query.loading}
		onclick={() => void query.refresh().catch(() => {})}
	>
		Retry
	</Button>
</div>
