<script module lang="ts">
	import { defineMeta } from '@storybook/addon-svelte-csf';
	import { expect, userEvent, within } from 'storybook/test';
	import ContextMenu from '#lib/ui/ContextMenu.svelte';
	import ConversationSupervisor from './ConversationSupervisor.svelte';

	const { Story } = defineMeta({
		title: 'Workspace/Conversation supervisor',
		component: ConversationSupervisor
	});

	let direct = $state(false);
</script>

<Story
	name="Delegated conversation"
	asChild
	play={async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await expect(canvas.getByRole('link', { name: 'Message supervisor' })).toBeVisible();
		await userEvent.click(canvas.getByRole('button', { name: 'Conversation menu' }));
		await userEvent.click(canvas.getByRole('menuitem', { name: 'Message this agent directly…' }));
		await expect(canvas.getByText('Replying directly to this agent')).toBeVisible();
		await userEvent.click(canvas.getByRole('button', { name: 'Close direct reply' }));
		await expect(canvas.getByRole('link', { name: 'Message supervisor' })).toBeVisible();
	}}
>
	<div class="sheet p-5">
		<ConversationSupervisor
			title="Update the demo site"
			href="#supervisor"
			{direct}
			ondirect={(open) => (direct = open)}
		/>
		<ContextMenu />
	</div>
</Story>
