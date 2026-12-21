<script lang="ts">
	import type { ComponentProps, Snippet } from 'svelte';
	import TitleBar from '@geordi/ui/TitleBar.svelte';
	import TeamHeading from './TeamHeading.svelte';
	let { children, ...heading }: ComponentProps<typeof TeamHeading> & { children: Snippet } =
		$props();
</script>

<svelte:head><title>{heading.title} · Geordi</title></svelte:head>
<main class="flex h-below-bar min-w-0 flex-col overflow-hidden md:h-dvh">
	<TitleBar>
		<TeamHeading {...heading} />
	</TitleBar>
	<div class="relative mx-2 mb-2 flex min-h-0 flex-1 flex-col sheet">
		{@render children()}
	</div>
</main>
