<script module lang="ts">
	import { defineMeta } from '@storybook/addon-svelte-csf';
	import { expect, fn } from 'storybook/test';
	import { RESUME, RETRY } from '@geordi/ui/actions';
	import TurnNotice from './TurnNotice.svelte';

	const { Story } = defineMeta({
		title: 'Geordi/Turn notice',
		component: TurnNotice,
		args: { name: 'Linus', onretry: fn() }
	});
</script>

<Story
	name="Interrupted"
	args={{ interrupted: true }}
	play={async ({ canvas, userEvent, args }) => {
		await expect(canvas.getByText('Linus was interrupted')).toBeVisible();
		await userEvent.click(canvas.getByRole('button', { name: 'Resume' }));
		await expect(args.onretry).toHaveBeenLastCalledWith(RESUME.prompt);
	}}
/>

<Story
	name="Failed"
	args={{ reason: 'Claude stopped unexpectedly' }}
	play={async ({ canvas, userEvent, args }) => {
		await expect(
			canvas.getByText('Linus could not finish: Claude stopped unexpectedly')
		).toBeVisible();
		await userEvent.click(canvas.getByRole('button', { name: 'Retry' }));
		await expect(args.onretry).toHaveBeenLastCalledWith(RETRY.prompt);
	}}
/>

<Story name="Failed, with a long reason" asChild>
	<div class="max-w-md">
		<TurnNotice
			name="Linus"
			reason={'You have reached your usage limit for this model. It resets at 18:00. '.repeat(5)}
			onretry={() => {}}
		/>
	</div>
</Story>
