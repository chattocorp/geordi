<script module lang="ts">
	import { defineMeta } from '@storybook/addon-svelte-csf';
	import { expect, fn, userEvent, within } from 'storybook/test';
	import type { RepositoryItem } from '@geordi/upstream';
	import RepositoryList from './RepositoryList.svelte';
	const { Story } = defineMeta({ title: 'Geordi/Repository list', component: RepositoryList });

	const now = Date.parse('2026-12-02T12:00:00Z');
	const pull = (number: string, title: string, fields: Partial<RepositoryItem> = {}) =>
		({
			kind: 'pull',
			number,
			title,
			url: `https://github.com/acme/forge/pull/${number}`,
			state: 'open',
			draft: false,
			author: 'alice',
			createdAt: new Date(now - Number(number) * 600_000).toISOString(),
			updatedAt: new Date(now - Number(number) * 300_000).toISOString(),
			...fields
		}) satisfies RepositoryItem;
	const common = {
		workspaceOf: () => undefined,
		hrefOf: (item: RepositoryItem) => `#${item.kind}-${item.number}`,
		startFrom: () => '/',
		now
	};
</script>

<Story
	name="A page, and more"
	args={{
		...common,
		kind: 'pull',
		onmore: fn(),
		onrefresh: fn(),
		pages: [
			{
				items: [
					pull('12', 'Keep the last terminal row visible'),
					pull('11', 'Draw diffs with word-level changes', { draft: true }),
					pull('9', 'Show release notes in Settings', { state: 'merged' }),
					pull('8', 'Try a denser changes tree', { state: 'closed' })
				],
				next: 'page-2'
			}
		]
	}}
	play={async ({ canvasElement, args }) => {
		const canvas = within(canvasElement);
		await userEvent.click(canvas.getByRole('button', { name: 'Show more' }));
		await expect(args.onmore).toHaveBeenCalledWith('page-2');
		await userEvent.click(canvas.getByRole('button', { name: 'Refresh from the forge' }));
		await expect(args.onrefresh).toHaveBeenCalledOnce();
	}}
/>
<Story
	name="Filtered as you type"
	args={{
		...common,
		kind: 'pull',
		onmore: fn(),
		pages: [
			{
				items: [
					pull('12', 'Keep the last terminal row visible'),
					pull('11', 'Draw diffs with word-level changes'),
					pull('9', 'Show release notes in Settings')
				]
			}
		]
	}}
	play={async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await userEvent.type(canvas.getByRole('searchbox'), 'trmnl');
		await expect(canvas.getAllByRole('listitem')).toHaveLength(1);
		await expect(canvas.getByText('Keep the last', { exact: false })).toBeTruthy();
	}}
/>
<Story name="Loading" args={{ ...common, kind: 'issue', onmore: fn(), pages: [undefined] }} />
<Story
	name="Refresh failed"
	args={{
		...common,
		kind: 'issue',
		onmore: fn(),
		onrefresh: fn(),
		problem: 'The forge is unavailable.',
		pages: [{ items: [{ ...pull('12', 'Keep the last terminal row visible'), kind: 'issue' }] }]
	}}
	play={async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await expect(canvas.getByRole('status')).toHaveTextContent('The forge is unavailable.');
		await expect(canvas.getByText('Keep the last terminal row visible')).toBeVisible();
		await expect(canvas.getByRole('button', { name: 'Refresh from the forge' })).toBeEnabled();
	}}
/>
<Story
	name="Nothing yours"
	args={{ ...common, kind: 'pull', filter: 'yours', onmore: fn(), pages: [{ items: [] }] }}
/>
