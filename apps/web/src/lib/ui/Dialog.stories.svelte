<script module lang="ts">
	import { defineMeta } from '@storybook/addon-svelte-csf';
	import { expect, userEvent, waitFor } from 'storybook/test';
	import Button from '@geordi/ui/Button.svelte';
	import Dialog from './Dialog.svelte';

	const { Story } = defineMeta({ title: 'UI/Dialog', component: Dialog });

	let open = $state(false);
	let drawer = $state(false);
</script>

<Story
	name="Open"
	asChild
	play={async ({ canvas }) => {
		await userEvent.click(canvas.getByRole('button', { name: 'Open the dialog' }));
		const dialog = canvas.getByRole('dialog', { name: 'An example' });
		await waitFor(() => expect(dialog).toBeVisible());
	}}
>
	<Button onclick={() => (open = true)}>Open the dialog</Button>
	<Dialog bind:open label="An example">
		<div class="space-y-4 p-6">
			<p class="heading">An example</p>
			<p class="text-muted">Escape, or a click beside it, closes it.</p>
			<Button variant="primary" onclick={() => (open = false)}>Done</Button>
		</div>
	</Dialog>
</Story>

<Story
	name="Left overlay"
	asChild
	play={async ({ canvas }) => {
		const trigger = canvas.getByRole('button', { name: 'Show navigation' });
		await userEvent.click(trigger);
		const panel = canvas.getByRole<HTMLDialogElement>('dialog', { name: 'Navigation' });
		await waitFor(() => expect(panel.getBoundingClientRect().left).toBe(0));
		// Synthetic key events do not invoke the browser’s native Escape action.
		panel.requestClose();
		await waitFor(() => expect(trigger).toHaveFocus());
	}}
>
	<Button onclick={() => (drawer = true)}>Show navigation</Button>
	<Dialog bind:open={drawer} label="Navigation" placement="left">
		<div class="h-dvh p-2"><Button onclick={() => (drawer = false)}>Close navigation</Button></div>
	</Dialog>
</Story>
