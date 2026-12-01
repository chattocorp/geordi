<script module lang="ts">
	import { expect, fn } from 'storybook/test';
	import { defineMeta } from '@storybook/addon-svelte-csf';
	import type { CheckState, WorkflowStep } from '@geordi/protocol';
	import type { Workflow } from '#lib/workflow.ts';
	import WorkflowPane from './WorkflowPane.svelte';

	const { Story } = defineMeta({ title: 'Geordi/Workflow', component: WorkflowPane });

	const steps: WorkflowStep[] = [
		{
			title: 'Implement',
			prompt: 'Implement what was asked, with tests. Keep the change small and focused.',
			checks: [{ run: 'pnpm check', name: 'Types check' }, { run: 'pnpm test' }]
		},
		{
			title: 'Open a pull request',
			prompt: 'Commit, push and open a pull request.',
			checks: [{ builtin: 'pushed' }, { builtin: 'pr-open' }]
		},
		{
			title: 'Get it green',
			prompt: 'Make the pull request’s checks pass.',
			checks: [{ builtin: 'mergeable' }]
		}
	];
	const at = (step: number, fields: Partial<Workflow> = {}): Workflow => ({
		steps,
		step,
		run: 1,
		results: {},
		overruled: [],
		...fields
	});
	const failing = at(0, {
		results: {
			'0.0': { run: 1, status: 0, at: '' },
			'0.1': {
				run: 1,
				status: 1,
				output:
					' FAIL  src/lib/workflow.spec.ts > how checks stand\nAssertionError: expected "waiting" to be "passed"',
				at: ''
			}
		}
	});
	const done = async () => {};
</script>

{#snippet pane(workflow: Workflow | null, states: CheckState[] = [], outputs = false)}
	<div class="flex h-120 w-96 flex-col sheet-quiet">
		<WorkflowPane
			{steps}
			{workflow}
			{states}
			hasOutput={() => outputs}
			onstart={fn(done)}
			onnext={fn(done)}
			oncheck={fn(done)}
			onstop={fn(done)}
			onopen={fn()}
		/>
	</div>
{/snippet}

<Story
	name="Not started"
	asChild
	play={async ({ canvas }) => {
		await expect(canvas.getByRole('button', { name: 'Start the workflow' })).toBeVisible();
		await expect(canvas.queryByRole('button', { name: /^Next step/ })).toBeNull();
	}}
>
	{@render pane(null)}
</Story>

<Story
	name="Checks failing"
	asChild
	play={async ({ canvas, userEvent }) => {
		// a lean list: the current step says how its checks went, and opens on a click
		await expect(canvas.getByRole('img', { name: 'Failed' })).toBeVisible();
		await expect(canvas.queryByText(/Implement what was asked/)).toBeNull();
		await userEvent.click(canvas.getByRole('button', { name: /Implement/ }));
		await expect(canvas.getByText(/Implement what was asked/)).toBeVisible();
		await expect(canvas.getByText('Types check')).toBeVisible();
		await userEvent.click(canvas.getByText('pnpm test'));
		await expect(canvas.getByText(/AssertionError/)).toBeVisible();
		await expect(canvas.getAllByRole('button', { name: /^Show the output of/ })).toHaveLength(2);
		// with a check failing, going on is still possible, and says so
		await expect(
			canvas.getByRole('button', { name: /^Next step: not every check passed/ })
		).toBeVisible();
	}}
>
	{@render pane(failing, ['passed', 'failed'], true)}
</Story>

<Story name="Checks running" asChild>
	{@render pane(at(0), ['running', 'unknown'], true)}
</Story>

<Story name="Waiting for CI" asChild>
	{@render pane(at(2, { overruled: [0] }), ['waiting'])}
</Story>

<Story
	name="Ready to finish"
	asChild
	play={async ({ canvas }) => {
		// every check passed: finishing is the one thing left, and the only thing in colour
		await expect(canvas.getByRole('button', { name: 'Finish' })).toBeVisible();
	}}
>
	{@render pane(at(2), ['passed'])}
</Story>

<Story name="Done" asChild>
	{@render pane(at(3))}
</Story>
