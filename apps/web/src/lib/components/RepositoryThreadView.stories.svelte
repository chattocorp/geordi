<script module lang="ts">
	import { defineMeta } from '@storybook/addon-svelte-csf';
	import { expect, userEvent, within } from 'storybook/test';
	import type { RepositoryThread } from '@geordi/upstream';
	import RepositoryThreadView from './RepositoryThreadView.svelte';
	import ContextMenu from '#lib/ui/ContextMenu.svelte';
	const { Story } = defineMeta({
		title: 'Geordi/Repository thread',
		component: RepositoryThreadView
	});

	const now = Date.parse('2026-12-02T12:00:00Z');
	const ago = (hours: number) => new Date(now - hours * 3_600_000).toISOString();
	const hrefOf = (item: { kind: string; number: string }) => `#${item.kind}-${item.number}`;
	const milestoneHref = (milestone: { id: string }) => `#milestone-${milestone.id}`;
	const pull: RepositoryThread = {
		item: {
			kind: 'pull',
			number: '612',
			title: 'Keep the last terminal row visible',
			url: 'https://github.com/acme/forge/pull/612',
			state: 'open',
			draft: false,
			author: 'alice',
			createdAt: ago(30)
		},
		body: 'The prompt scrolled under the dock when a terminal **resized**.\n\n- Measure after layout\n- Keep the row in view',
		labels: ['bug', 'terminals'],
		assignees: ['alice'],
		participants: ['alice', 'bob', 'carol'],
		milestone: { id: '1', title: '1.0' },
		linked: [
			{ kind: 'issue', number: '598', title: 'The prompt hides under the dock', state: 'open' }
		],
		pull: {
			head: 'fix/terminal-last-row',
			base: 'main',
			summary: {
				number: '612',
				title: 'Keep the last terminal row visible',
				url: null,
				state: 'open',
				draft: false,
				base: 'main',
				checks: { state: 'failure', total: 3, failed: 1, url: null },
				otherChecks: [
					{
						id: 'release',
						name: 'Sign desktop app',
						status: 'failure',
						state: 'failure',
						url: 'https://ci.example/release'
					}
				],
				review: 'changes_requested',
				stats: { additions: 48, deletions: 12, files: 3, commits: 2 }
			},
			reviewers: [
				{ login: 'carol', state: 'changes_requested' },
				{ login: 'dave', state: 'pending' }
			],
			checks: [
				{ name: 'lint', state: 'success' },
				{ name: 'test (chromium)', state: 'failure', url: 'https://ci.example/1' },
				{ name: 'check', state: 'success' }
			]
		},
		conversation: [
			{ kind: 'comment', author: 'bob', at: ago(20), body: 'Does this also happen in the dock?' },
			{
				kind: 'review',
				author: 'carol',
				at: ago(4),
				state: 'changes_requested',
				body: 'Please add a test for the resize.'
			}
		],
		more: false
	};
</script>

<Story
	name="A pull request"
	args={{
		thread: pull,
		forge: 'GitHub',
		workspaces: [{ id: 'w1', title: 'Terminal rows', href: '#w1' }],
		hrefOf,
		milestoneHref,
		now
	}}
	play={async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await expect(canvas.getByText(/requested changes/)).toBeTruthy();
		await expect(canvas.getByText('Other checks')).toBeVisible();
		await expect(canvas.getByRole('link', { name: 'Sign desktop app' })).toHaveAttribute(
			'href',
			'https://ci.example/release'
		);
		await expect(canvas.getByRole('link', { name: 'On GitHub' }).getAttribute('href')).toBe(
			pull.item.url
		);
	}}
/>
<Story
	name="Commit checks without PR membership"
	args={{
		thread: {
			...pull,
			pull: {
				...pull.pull!,
				checks: [],
				summary: {
					...pull.pull!.summary,
					commitChecks: pull.pull!.summary.otherChecks,
					otherChecks: undefined
				}
			}
		},
		forge: 'GitHub',
		hrefOf,
		milestoneHref,
		now
	}}
	play={async ({ canvas }) => {
		await expect(canvas.getByText('Commit checks')).toBeVisible();
		await expect(canvas.queryByText('Other checks')).toBeNull();
		await expect(canvas.getByRole('link', { name: 'Sign desktop app' })).toBeVisible();
	}}
/>
<Story
	name="A closed issue"
	args={{
		thread: {
			...pull,
			item: { ...pull.item, kind: 'issue', state: 'closed', title: 'Windows executable not found' },
			pull: undefined,
			labels: [],
			assignees: [],
			participants: ['alice'],
			linked: [],
			closed: { at: ago(2), reason: 'completed' },
			conversation: []
		},
		hrefOf,
		milestoneHref,
		forge: 'GitHub',
		now
	}}
/>
<Story
	name="An issue with several workspaces"
	args={{
		thread: {
			...pull,
			item: { ...pull.item, kind: 'issue', title: 'The last terminal row is hidden' },
			pull: undefined
		},
		forge: 'GitHub',
		workspaces: [
			{ id: 'w1', title: 'Terminal rows', href: '#w1' },
			{ id: 'w2', title: 'Measure after layout', href: '#w2' }
		],
		start: '/?issue=612',
		hrefOf,
		milestoneHref,
		now
	}}
	play={async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await userEvent.click(canvas.getByRole('button', { name: 'Open workspace…' }));
		await expect(canvas.getAllByRole('menuitem')).toHaveLength(2);
		await expect(
			canvas.getByRole('link', { name: 'Start another workspace' }).getAttribute('href')
		).toBe('/?issue=612');
	}}
>
	{#snippet template(args)}
		<RepositoryThreadView {...args} />
		<ContextMenu />
	{/snippet}
</Story>
<Story
	name="Checks unknown"
	args={{
		thread: {
			...pull,
			pull: {
				...pull.pull!,
				reviewers: [],
				summary: {
					...pull.pull!.summary,
					checks: { state: 'unknown', total: null, failed: null, url: null },
					otherChecks: undefined,
					review: null
				}
			}
		},
		forge: 'Forgejo',
		hrefOf,
		milestoneHref,
		now
	}}
	play={async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await expect(canvas.getByText('Checks unknown')).toBeVisible();
		await expect(canvas.queryByText('Ready to merge')).toBeNull();
	}}
/>
<Story name="Loading" args={{ thread: undefined, forge: 'GitHub', hrefOf, milestoneHref }} />
