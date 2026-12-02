<script module lang="ts">
	import { defineMeta } from '@storybook/addon-svelte-csf';
	import { expect, fn, userEvent } from 'storybook/test';
	import QuestionCard from './QuestionCard.svelte';

	const { Story } = defineMeta({
		title: 'Workspace/Question card',
		component: QuestionCard,
		args: {
			questions: [{ question: 'Which database should we use?', options: [], multiSelect: false }],
			answers: ['SQLite'],
			open: false,
			onanswer: fn()
		}
	});
</script>

<Story
	name="Open"
	args={{
		open: true,
		answers: null,
		questions: [
			{
				header: 'Apple team',
				question: 'Does the Developer ID identity belong to the intended publishing team?',
				options: [
					{
						label: 'The teams match (Recommended)',
						description: 'Continue with the existing identity.'
					},
					{
						label: 'Different team',
						description: 'Set up an identity for the intended publisher.'
					},
					{ label: 'Unable to verify', description: 'Get help finding the team.' }
				],
				multiSelect: false
			},
			{
				header: 'Platforms',
				question: 'Which platforms should we build for?',
				options: [{ label: 'macOS' }, { label: 'Linux' }, { label: 'Windows' }],
				multiSelect: true,
				optional: true
			},
			{ question: 'Anything else?', options: [], multiSelect: false, optional: true }
		]
	}}
	play={async ({ canvas, args }) => {
		const next = () => canvas.getByRole('button', { name: 'Next' });
		const back = () => canvas.getByRole('button', { name: 'Back' });
		await expect(canvas.getAllByRole('group')).toHaveLength(1);
		await expect(next()).toBeDisabled();
		await userEvent.type(canvas.getByRole('textbox'), 'Use the release team{Enter}');
		await expect(canvas.getByRole('button', { name: 'macOS' })).toHaveFocus();
		await expect(next()).toBeEnabled();
		await userEvent.click(canvas.getByRole('button', { name: 'Linux' }));
		await userEvent.click(canvas.getByRole('button', { name: 'Windows' }));
		await userEvent.click(back());
		await expect(canvas.getByRole('textbox')).toHaveValue('Use the release team');
		await userEvent.click(next());
		await expect(canvas.getByRole('button', { name: 'Linux' })).toHaveAttribute(
			'aria-pressed',
			'true'
		);
		await userEvent.click(next());
		await expect(args.onanswer).not.toHaveBeenCalled();
		await userEvent.click(canvas.getByRole('button', { name: 'Answer' }));
		await expect(args.onanswer).toHaveBeenCalledWith([
			'Use the release team',
			'Linux\nWindows',
			''
		]);
	}}
/>
<Story name="Single written answer" args={{ open: true, answers: null }} />
<Story name="Answered" args={{ answers: ['SQLite, for now.\nPostgreSQL later.'] }} />
<Story name="Waiting for delivery" args={{ delivery: 'pending' }} />
<Story name="Closed before confirmation" args={{ delivery: 'unconfirmed' }} />
<Story
	name="Optional note left out"
	args={{
		questions: [
			{ question: 'Which database should we use?', options: [], multiSelect: false },
			{ question: 'Additional answer or note', options: [], multiSelect: false, optional: true }
		],
		answers: ['SQLite', '']
	}}
/>
