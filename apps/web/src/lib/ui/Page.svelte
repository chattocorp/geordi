<script lang="ts">
	import TitleBar from '@geordi/ui/TitleBar.svelte';
	import type { Snippet } from 'svelte';

	type Props = {
		title: string;
		/** Wider than text: `wide` for lists and grids, `wider` for text with a column beside it. */
		width?: 'wide' | 'wider';
		/** A line under the title. */
		description?: Snippet;
		/** Show the title above the content on wide screens too. */
		contentTitle?: boolean;
		children: Snippet;
	};
	let { title, width, description, contentTitle = false, children }: Props = $props();
	const widths = { wide: 'max-w-5xl', wider: 'max-w-6xl' };
</script>

<svelte:head><title>{title} · Geordi</title></svelte:head>

<!--
	On small screens the layout has its own bar, so the title and description head the content.
-->
<TitleBar class="hidden md:flex">
	<div class="min-w-0">
		<svelte:element this={contentTitle ? 'p' : 'h1'} class="truncate heading">
			{title}
		</svelte:element>
		{#if description}<div class="truncate text-xs text-muted">{@render description()}</div>{/if}
	</div>
</TitleBar>
<div class="mx-2 mb-2 flex flex-1 flex-col sheet">
	<main class={['page flex flex-1 flex-col', width && widths[width]]}>
		<header class={['space-y-1', !contentTitle && 'md:hidden']}>
			<h1 class="title wrap-anywhere">{title}</h1>
			{#if description}<div class="text-muted md:hidden">{@render description()}</div>{/if}
		</header>
		{@render children()}
	</main>
</div>
