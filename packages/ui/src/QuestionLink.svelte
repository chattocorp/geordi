<script lang="ts">
	let {
		workspaceHref,
		question,
		labelled = false,
		worded = false
	}: {
		workspaceHref: string;
		/** Which question it leads to, where several can wait: the first one unless given. */
		question?: number;
		labelled?: boolean;
		worded?: boolean;
	} = $props();
</script>

<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- the caller resolves the workspace path -->
<a
	href={`${workspaceHref}?question${question === undefined ? '' : `=${question}`}`}
	aria-label="Open agent question"
	title="Open agent question"
	class={[
		'hover:bg-hover',
		labelled && 'labelled',
		worded
			? 'inline-flex items-center gap-2 rounded-full px-2 py-1 text-accent-ink'
			: 'indicator-action tone-accent'
	]}
>
	<span class="icon-[lucide--message-circle-question] size-4 shrink-0"></span>
	{#if worded}<span class="@max-2xl/titlebar:sr-only">
			Waiting for your answer
		</span>{:else}Answer{/if}
</a>
