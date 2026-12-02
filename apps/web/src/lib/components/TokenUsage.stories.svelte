<script module lang="ts">
	import { defineMeta } from '@storybook/addon-svelte-csf';
	import TokenUsage from './TokenUsage.svelte';

	const { Story } = defineMeta({ title: 'Geordi/Token usage', component: TokenUsage });
</script>

<Story
	name="Workspace total"
	args={{
		label: 'Workspace tokens',
		usage: {
			totalTokens: 228000,
			inputTokens: 124000,
			outputTokens: 4000,
			cachedReadTokens: 100000
		}
	}}
/>
