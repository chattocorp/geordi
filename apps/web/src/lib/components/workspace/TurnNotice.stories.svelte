<script module lang="ts">
	import { defineMeta } from '@storybook/addon-svelte-csf';
	import { expect, fn } from 'storybook/test';
	import { RESUME, RETRY } from '@geordi/ui/actions';
	import TurnNotice from './TurnNotice.svelte';

	const { Story } = defineMeta({
		title: 'Geordi/Turn notice',
		component: TurnNotice,
		args: {
			name: 'Linus',
			onretry: fn(),
			onsignin: fn(async () => {}),
			oncancelsignin: fn(async () => {})
		}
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

<Story
	name="Needs to sign in with a hardware key"
	args={{ signIn: { hardwareKey: true, step: 'sign-in' } }}
	play={async ({ canvas, userEvent, args }) => {
		await expect(canvas.getByText('Linus needs you to sign in to Codex again')).toBeVisible();
		await userEvent.click(canvas.getByRole('button', { name: 'Sign in again' }));
		await expect(args.onsignin).toHaveBeenCalledOnce();
		await expect(args.onretry).not.toHaveBeenCalled();
		// for someone who signed in elsewhere
		await userEvent.click(canvas.getByRole('button', { name: 'Retry' }));
		await expect(args.onretry).toHaveBeenCalledWith(RETRY.prompt);
	}}
/>

<Story
	name="Signing in with a hardware key"
	args={{ signIn: { hardwareKey: true, step: 'waiting', id: 'login-1' } }}
	play={async ({ canvas, userEvent, args }) => {
		await expect(canvas.queryByRole('button', { name: 'Retry' })).toBeNull();
		await userEvent.click(canvas.getByRole('button', { name: 'Cancel' }));
		await expect(args.oncancelsignin).toHaveBeenLastCalledWith('login-1');
		// until the login says that it is over
		await expect(canvas.getByRole('button', { name: /Cancel/ })).toBeDisabled();
	}}
/>

<Story
	name="Signed in, hardware key asked for"
	args={{ signIn: { hardwareKey: true, step: 'retry' } }}
	play={async ({ canvas, userEvent, args }) => {
		await expect(
			canvas.getByText('Signed in to Codex. Retry to have Linus continue.')
		).toBeVisible();
		await expect(args.onretry).not.toHaveBeenCalled();
		await userEvent.click(canvas.getByRole('button', { name: 'Retry' }));
		await expect(args.onretry).toHaveBeenCalledWith(RETRY.prompt);
		await expect(canvas.getByRole('button', { name: 'Sign in again' })).toBeVisible();
	}}
/>

<Story
	name="Sign-in failed"
	args={{
		signIn: { hardwareKey: true, step: 'sign-in', problem: 'The login timed out. Try again.' }
	}}
	play={async ({ canvas }) => {
		await expect(canvas.getByText('The login timed out. Try again.')).toBeVisible();
		await expect(canvas.getByRole('button', { name: 'Sign in again' })).toBeEnabled();
	}}
/>

<Story
	name="Sign-in could not start"
	args={{
		signIn: { hardwareKey: true, step: 'sign-in' },
		onsignin: fn(() => Promise.reject(new Error('No daemon connected')))
	}}
	play={async ({ canvas, userEvent }) => {
		await userEvent.click(canvas.getByRole('button', { name: 'Sign in again' }));
		await expect(await canvas.findByText('No daemon connected')).toBeVisible();
		await expect(canvas.getByRole('button', { name: 'Sign in again' })).toBeEnabled();
	}}
/>

<Story
	name="Needs to sign in"
	args={{ signIn: { hardwareKey: false, step: 'sign-in' } }}
	play={async ({ canvas, canvasElement, userEvent, args }) => {
		// it may be the first time
		await expect(canvas.getByText('Linus needs you to sign in to Codex')).toBeVisible();
		await expect(canvasElement).not.toHaveTextContent(/hardware|key|again/i);
		await userEvent.click(canvas.getByRole('button', { name: 'Sign in' }));
		await expect(args.onsignin).toHaveBeenCalledOnce();
		await expect(args.onretry).not.toHaveBeenCalled();
		await expect(canvas.getByRole('button', { name: 'Retry' })).toBeVisible();
	}}
/>

<Story
	name="Signing in"
	args={{ signIn: { hardwareKey: false, step: 'waiting', id: 'login-1' } }}
	play={async ({ canvas, canvasElement }) => {
		await expect(canvas.getByRole('button', { name: 'Cancel' })).toBeVisible();
		await expect(canvas.queryByRole('button', { name: 'Retry' })).toBeNull();
		await expect(canvasElement).not.toHaveTextContent(/hardware|key/i);
	}}
/>

<Story
	name="Signed in"
	args={{ signIn: { hardwareKey: false, step: 'retry' } }}
	play={async ({ canvas, canvasElement, userEvent, args }) => {
		await expect(canvasElement).not.toHaveTextContent(/hardware|key/i);
		await userEvent.click(canvas.getByRole('button', { name: 'Retry' }));
		await expect(args.onretry).toHaveBeenCalledWith(RETRY.prompt);
	}}
/>

<Story name="Signing in, narrow" asChild>
	<div class="max-w-xs">
		<TurnNotice name="Linus" signIn={{ hardwareKey: true, step: 'sign-in' }} onretry={() => {}} />
		<TurnNotice
			name="Linus"
			signIn={{ hardwareKey: true, step: 'waiting', id: 'login-1' }}
			onretry={() => {}}
		/>
		<TurnNotice name="Linus" signIn={{ hardwareKey: true, step: 'retry' }} onretry={() => {}} />
	</div>
</Story>

<Story name="Failed, with a long reason" asChild>
	<div class="max-w-md">
		<TurnNotice
			name="Linus"
			reason={'You have reached your usage limit for this model. It resets at 18:00. '.repeat(5)}
			onretry={() => {}}
		/>
	</div>
</Story>
