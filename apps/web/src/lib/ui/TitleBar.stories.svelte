<script module lang="ts">
	import { expect, within } from 'storybook/test';
	import { defineMeta } from '@storybook/addon-svelte-csf';
	import Badge from '@geordi/ui/Badge.svelte';
	import Button from '@geordi/ui/Button.svelte';
	import WorkspaceActions from '@geordi/ui/WorkspaceActions.svelte';
	import TitleBar from '@geordi/ui/TitleBar.svelte';

	const { Story } = defineMeta({ title: 'UI/TitleBar', component: TitleBar });
</script>

<Story name="With a title and actions" asChild>
	<div class="card">
		<TitleBar>
			<h1 class="min-w-0 flex-1 truncate heading">Never look inside submodules</h1>
			<Badge>Idle</Badge>
			<Button variant="ghost" icon="icon-[lucide--archive]" label="Archive" />
		</TitleBar>
		<p class="p-5 text-muted">The page's content</p>
	</div>
</Story>

<Story
	name="Responsive workspace ribbon"
	asChild
	play={async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		const bar = canvas.getByRole('banner');
		const frame = bar.parentElement!;
		const status = canvas.getByText('Uncommitted changes');
		const button = canvas.getByRole('button', { name: 'Commit' });
		const label = within(button).getByText('Commit');
		for (const width of [800, 550, 320, 800]) {
			frame.style.width = width + 'px';
			await expect(bar.getBoundingClientRect().height).toBe(56);
			await expect(status.getBoundingClientRect().width > 1).toBe(width === 800);
			await expect(label.getBoundingClientRect().width > 1).toBe(width !== 320);
			await expect(button.getBoundingClientRect().right).toBeLessThanOrEqual(
				bar.getBoundingClientRect().right
			);
			const title = canvas.getByRole('heading');
			await expect(title.getBoundingClientRect().right).toBeLessThan(
				button.getBoundingClientRect().left
			);
			if (width === 320) await expect(title.scrollWidth).toBeGreaterThan(title.clientWidth);
		}
	}}
>
	<div class="sheet">
		<TitleBar>
			<h1 class="truncate heading">Return people to their original workspace after sign-in</h1>
			{#snippet actions()}
				<WorkspaceActions
					standing={{
						label: 'Uncommitted changes',
						icon: 'icon-[lucide--circle-dot]',
						tone: 'neutral'
					}}
					actions={[
						{ id: 'commit', icon: 'icon-[lucide--git-commit-horizontal]', label: 'Commit' }
					]}
					onaction={() => {}}
					onopenpull={() => {}}
				/>
			{/snippet}
		</TitleBar>
	</div>
</Story>
