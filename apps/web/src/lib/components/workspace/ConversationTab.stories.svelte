<script module lang="ts">
	import { defineMeta } from '@storybook/addon-svelte-csf';
	import { expect, within } from 'storybook/test';
	import { singleGroup } from '#lib/layout.ts';
	import Panes from '#lib/ui/Panes.svelte';
	import ConversationTab from './ConversationTab.svelte';

	const { Story } = defineMeta({
		title: 'Workspace/Conversation tabs',
		component: ConversationTab
	});
</script>

<Story name="Working" asChild>
	<div class="flex sheet overflow-hidden">
		<Panes layout={singleGroup(['chat', 'aide', 'reviewer'])} onchange={() => {}}>
			{#snippet tab(id)}
				{#if id === 'chat'}
					<ConversationTab agent="codex" running />
				{:else if id === 'reviewer'}
					<ConversationTab agent="claude" subagent="native" title="Backend reviewer" running />
				{:else}
					<ConversationTab agent="claude" title="Review" running={false} />
				{/if}
			{/snippet}
			{#snippet window()}{/snippet}
		</Panes>
	</div>
</Story>

<Story name="Waiting for daemon" args={{ agent: 'codex', running: true, waiting: true }} />

<Story
	name="Delegated and waiting"
	args={{ agent: 'codex', subagent: 'delegated', running: true, waiting: true }}
	play={async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await expect(canvas.getByRole('img', { name: 'Delegated workspace' })).toHaveClass(
			'icon-[lucide--bot]'
		);
		await expect(canvas.getByRole('img', { name: 'Waiting for daemon' })).toBeVisible();
	}}
/>
