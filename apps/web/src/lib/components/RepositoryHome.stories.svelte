<script module lang="ts">
	import { defineMeta } from '@storybook/addon-svelte-csf';
	import { expect, within } from 'storybook/test';
	import type { RepositoryItem } from '@geordi/upstream';
	import RepositoryHome from './RepositoryHome.svelte';
	const { Story } = defineMeta({ title: 'Geordi/Repository home', component: RepositoryHome });

	const now = Date.parse('2026-12-02T12:00:00Z');
	const ago = (hours: number) => new Date(now - hours * 3_600_000).toISOString();
	const item = (
		number: string,
		title: string,
		fields: Partial<RepositoryItem> = {}
	): RepositoryItem => ({
		kind: 'pull',
		number,
		title,
		url: `https://github.com/acme/forge/${fields.kind === 'issue' ? 'issues' : 'pull'}/${number}`,
		state: 'open',
		draft: false,
		author: 'alice',
		createdAt: ago(Number(number) % 50),
		...fields
	});
	const overview = {
		viewer: 'me',
		webUrl: 'https://github.com/acme/forge',
		forge: 'github',
		milestones: 0,
		needsYou: [
			item('612', 'Keep the last terminal row visible', { why: 'review-requested' }),
			item('609', 'Draw diffs with word-level changes', { why: 'checks-failing', author: 'me' }),
			item('611', 'Sidebar loses its scroll position after archiving', {
				kind: 'issue',
				why: 'assigned',
				author: 'carol'
			}),
			item('601', 'Show release notes in Settings', { why: 'ready', author: 'me' })
		],
		waiting: [
			item('598', 'Support Forgejo behind a proxy', { why: 'awaiting-review', author: 'me' })
		],
		drafts: [item('590', 'Try a denser changes tree', { draft: true, author: 'me' })],
		openPulls: [],
		newIssues: [
			item('614', 'Archive asks twice for a running task', { kind: 'issue', author: 'dave' }),
			item('613', 'Release notes miss the highlight type', { kind: 'issue', author: 'erin' })
		]
	};
	const workspaces = [
		{
			id: 'w1',
			title: 'Draw diffs with word-level changes',
			href: '#w1',
			working: true,
			standing: null
		},
		{ id: 'w2', title: 'Tidy the settings page', href: '#w2', working: false, standing: null },
		{
			id: 'w3',
			title: 'Try a denser changes tree',
			href: '#w3',
			working: false,
			standing: null,
			snoozedUntil: 'indefinitely' as const
		}
	];
	const common = {
		workspaces,
		newWorkspace: '/?repo=forge',
		hrefOf: (item: RepositoryItem) => `#${item.kind}-${item.number}`,
		workspaceOf: (item: RepositoryItem) => (item.number === '609' ? '#w1' : undefined),
		startFrom: (issue: RepositoryItem) => `/?issue=${issue.number}`,
		now
	};
</script>

<Story
	name="What needs you"
	args={{ ...common, home: { overview, looking: false } }}
	play={async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await expect(canvas.getByRole('img', { name: 'Review requested' })).toBeTruthy();
		// the pull request a workspace made opens that workspace
		await expect(canvas.getByRole('link', { name: 'Open workspace' }).getAttribute('href')).toBe(
			'#w1'
		);
		await expect(canvas.getAllByRole('link', { name: 'Start workspace' })).toHaveLength(3);
	}}
/>
<Story
	name="Nothing needs you"
	args={{
		...common,
		home: {
			overview: { ...overview, needsYou: [], waiting: [], drafts: [], newIssues: [] },
			looking: false
		}
	}}
/>
<Story
	name="Not signed in"
	args={{
		...common,
		home: {
			overview: {
				...overview,
				viewer: null,
				needsYou: [],
				waiting: [],
				drafts: [],
				openPulls: [item('612', 'Keep the last terminal row visible')]
			},
			looking: false
		}
	}}
/>
<Story name="Loading" args={{ ...common, home: { looking: true } }} />
<Story
	name="Not on a forge"
	args={{
		...common,
		workspaces: [],
		home: {
			looking: false,
			problem: 'This repository has no origin on a forge Geordi knows.'
		},
		onretry: () => {}
	}}
/>
