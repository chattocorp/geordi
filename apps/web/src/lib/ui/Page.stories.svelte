<script module lang="ts">
	import { defineMeta } from '@storybook/addon-svelte-csf';
	import Page from './Page.svelte';

	const { Story } = defineMeta({ title: 'UI/Page', component: Page });
</script>

<Story name="With a description" asChild>
	<Page title="Repositories">
		{#snippet description()}What needs doing, and what has been done.{/snippet}
		<div class="card p-4">The page's content</div>
	</Page>
</Story>

<Story name="Wide" asChild>
	<Page title="New workspace" width="wide">
		<div class="card p-4">The page content uses the wider column.</div>
	</Page>
</Story>

<Story name="Wider" asChild>
	<Page title="Keep the last terminal row visible" width="wider">
		<div class="flex gap-8">
			<div class="min-w-0 flex-1 card p-4">Text, as wide as a page of text</div>
			<div class="w-72 shrink-0 card p-4">A column beside it</div>
		</div>
	</Page>
</Story>
