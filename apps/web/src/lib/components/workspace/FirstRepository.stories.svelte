<script module lang="ts">
	import { defineMeta } from '@storybook/addon-svelte-csf';
	import { expect, fn, userEvent } from 'storybook/test';
	import FirstRepository from './FirstRepository.svelte';

	const { Story } = defineMeta({
		title: 'Workspace/First repository',
		component: FirstRepository
	});
</script>

<Story
	name="Ready to add"
	args={{ add: fn(), missingAgent: false }}
	play={async ({ canvas, args }) => {
		await expect(canvas.queryByRole('status')).toBeNull();
		await userEvent.click(canvas.getByRole('button', { name: 'Add repository…' }));
		await expect(args.add).toHaveBeenCalledOnce();
	}}
/>

<Story
	name="No coding agent installed"
	args={{ add: fn(), missingAgent: true }}
	play={async ({ canvas }) => {
		await expect(canvas.getByRole('status')).toHaveTextContent(
			'Install Claude Code, Codex, or OpenCode'
		);
		await expect(canvas.getByRole('button', { name: 'Add repository…' })).toBeEnabled();
	}}
/>
