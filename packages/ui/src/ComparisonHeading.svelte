<script lang="ts">
	import type { Snippet } from 'svelte';
	let {
		title,
		url,
		head,
		base,
		badge,
		children
	}: {
		title: string;
		url?: string | null;
		head?: string;
		base?: string | null;
		badge?: Snippet;
		children?: Snippet;
	} = $props();
</script>

<header class="space-y-2">
	<div class="flex flex-wrap items-center gap-x-3 gap-y-1">
		<h2 class="min-w-0 title wrap-anywhere">
			{#if url}
				<a href={url} target="_blank" rel="noreferrer" class="hover:underline">{title}</a>
			{:else}{title}{/if}
		</h2>
		{@render badge?.()}
	</div>
	<div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
		{#if head || base}
			<span class="flex min-w-0 items-center gap-1.5">
				{#if head}
					<span class="icon-[lucide--git-branch] size-4 shrink-0"></span>
					<span class="truncate code-dense" title={head}>{head}</span>
				{/if}
				{#if base}
					{#if head}<span class="icon-[lucide--arrow-right] size-4 shrink-0"></span>{/if}
					<span class:sr-only={!!head}>into</span>
					<span class="truncate code-dense" title={base}>{base}</span>
				{/if}
			</span>
		{/if}
		{@render children?.()}
	</div>
</header>
