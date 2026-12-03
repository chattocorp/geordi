<script module lang="ts">
	import { expect, fn, userEvent, within } from 'storybook/test';
	import { defineMeta } from '@storybook/addon-svelte-csf';
	import ReviewComment from './ReviewComment.svelte';

	const { Story } = defineMeta({
		title: 'Geordi/ReviewComment',
		component: ReviewComment,
		args: { onsave: fn(), oncancel: fn(), onedit: fn(), onremove: fn() }
	});
</script>

<Story
	name="Writing"
	args={{ editing: true }}
	play={async ({ args, canvasElement }) => {
		const canvas = within(canvasElement);
		const add = canvas.getByRole('button', { name: 'Add comment' });
		await expect(add).toBeDisabled();
		await userEvent.type(canvas.getByRole('textbox', { name: 'Comment' }), 'Use a token');
		await userEvent.keyboard('{Meta>}{Enter}{/Meta}');
		await expect(args.onsave).toHaveBeenCalledWith('Use a token');
	}}
/>

<Story name="Written" args={{ body: 'Use a **token** here, not a raw colour.' }} />

<Story
	name="Its lines have changed"
	args={{ body: 'Use a **token** here, not a raw colour.', changed: true }}
/>

<Story name="Editing" args={{ body: 'Use a token here.', editing: true }} />
