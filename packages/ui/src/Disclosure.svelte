<script lang="ts">
	import type { Snippet } from 'svelte';

	let {
		heading,
		children,
		open = $bindable(false),
		class: extra,
		summaryClass,
		summaryId,
		leading = false,
		collapsedChevron = true
	}: {
		heading: Snippet;
		children: Snippet;
		open?: boolean;
		class?: string;
		summaryClass?: string;
		summaryId?: string;
		leading?: boolean;
		collapsedChevron?: boolean;
	} = $props();
</script>

<details bind:open class={extra}>
	<summary
		id={summaryId}
		class={[
			'flex list-none items-center rounded-control select-none',
			leading ? 'gap-1' : 'gap-2',
			summaryClass
		]}
	>
		{@render heading()}
		{#if open || collapsedChevron}
			<span
				aria-hidden="true"
				class={[
					leading ? 'order-first mx-1' : 'ml-auto',
					'disclosure-chevron icon-[lucide--chevron-right] size-4 shrink-0 text-muted transition-transform motion-reduce:transition-none [details[open]>summary>&]:rotate-90'
				]}
			></span>
		{/if}
	</summary>
	{@render children()}
</details>
