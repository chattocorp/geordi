<script module lang="ts">
	import { defineMeta } from '@storybook/addon-svelte-csf';
	import { expect, within } from 'storybook/test';
	import RepositoryMilestones from './RepositoryMilestones.svelte';
	const { Story } = defineMeta({
		title: 'Geordi/Repository milestones',
		component: RepositoryMilestones
	});

	const now = Date.parse('2026-12-02T12:00:00Z');
	const hrefOf = (milestone: { id: string }) => `#milestone-${milestone.id}`;
	const milestones = [
		{
			id: '3',
			title: '1.0',
			state: 'open' as const,
			dueOn: '2026-11-28T00:00:00Z',
			description: 'The first stable release.\n\nEverything else waits.',
			open: 3,
			closed: 9
		},
		{
			id: '4',
			title: '1.1',
			state: 'open' as const,
			dueOn: '2027-01-15T00:00:00Z',
			open: 6,
			closed: 0
		},
		{ id: '5', title: 'Someday', state: 'open' as const },
		{ id: '1', title: '0.9', state: 'closed' as const, open: 0, closed: 31 }
	];
</script>

<Story
	name="Open and closed"
	args={{ milestones: { milestones }, hrefOf, now }}
	play={async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await expect(canvas.getByText(/Overdue since/)).toBeTruthy();
		await expect(canvas.getByText('9 of 12 done · 75%')).toBeTruthy();
		await expect(canvas.getByText('1.0').closest('a')?.getAttribute('href')).toBe('#milestone-3');
	}}
/>
<Story name="None open" args={{ milestones: { milestones: milestones.slice(3) }, hrefOf, now }} />
<Story name="Loading" args={{ milestones: undefined, hrefOf }} />
<Story
	name="Single milestone"
	args={{
		milestones: {
			milestones: [
				{
					id: '7',
					title: '0.7.0',
					state: 'open',
					description: 'Chatto 0.7.0 focuses on moderation and safety.',
					open: 33,
					closed: 3
				}
			]
		},
		hrefOf,
		now
	}}
	play={async ({ canvasElement }) => {
		const row = within(canvasElement).getByRole('link');
		await expect(getComputedStyle(row).borderRadius).toBe('14px');
	}}
/>
