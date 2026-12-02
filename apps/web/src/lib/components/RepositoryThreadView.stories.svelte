<script module lang="ts">
	import { defineMeta } from '@storybook/addon-svelte-csf';
	import { expect, within } from 'storybook/test';
	import type { RepositoryThread } from '@geordi/upstream';
	import RepositoryThreadView from './RepositoryThreadView.svelte';
	const { Story } = defineMeta({
		title: 'Geordi/Repository thread',
		component: RepositoryThreadView
	});

	const now = Date.parse('2026-12-02T12:00:00Z');
	const ago = (hours: number) => new Date(now - hours * 3_600_000).toISOString();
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
				review: 'changes_requested'
			}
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
	args={{ thread: pull, forge: 'GitHub', workspace: '#w1', now }}
	play={async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await expect(canvas.getByText(/requested changes/)).toBeTruthy();
		await expect(canvas.getByRole('link', { name: 'On GitHub' }).getAttribute('href')).toBe(
			pull.item.url
		);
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
			conversation: []
		},
		forge: 'GitHub',
		now
	}}
/>
<Story name="Loading" args={{ thread: undefined, forge: 'GitHub' }} />
