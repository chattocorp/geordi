<script module lang="ts">
	import { defineMeta } from '@storybook/addon-svelte-csf';
	import { expect, within } from 'storybook/test';
	import ConversationSupervisor from './ConversationSupervisor.svelte';

	const { Story } = defineMeta({
		title: 'Workspace/Conversation supervisor',
		component: ConversationSupervisor
	});
</script>

<Story
	name="Delegated conversation"
	asChild
	play={async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await expect(canvas.getByRole('link', { name: 'Update the demo site' })).toHaveAttribute(
			'href',
			'#supervisor'
		);
	}}
>
	<div class="sheet p-5">
		<ConversationSupervisor title="Update the demo site" href="#supervisor" />
	</div>
</Story>
