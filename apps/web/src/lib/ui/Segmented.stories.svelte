<script module lang="ts">
	import { defineMeta } from '@storybook/addon-svelte-csf';
	import { expect } from 'storybook/test';
	import Button from '@geordi/ui/Button.svelte';
	import Segmented from '@geordi/ui/Segmented.svelte';

	const { Story } = defineMeta({ title: 'UI/Segmented', component: Segmented });

	let value = $state('system');
	let smallValue = $state('light');
	let view = $state('list');
	let mode = $state('preview');
</script>

<Story name="Choices" asChild>
	<Segmented
		label="Theme"
		bind:value
		options={[
			{ value: 'system', label: 'System', icon: 'icon-[lucide--monitor]' },
			{ value: 'light', label: 'Light', icon: 'icon-[lucide--sun]' },
			{ value: 'dark', label: 'Dark', icon: 'icon-[lucide--moon]' }
		]}
	/>
</Story>

<Story name="Small" asChild>
	<Segmented
		label="Theme"
		size="sm"
		bind:value={smallValue}
		options={[
			{ value: 'system', label: 'System' },
			{ value: 'light', label: 'Light' },
			{ value: 'dark', label: 'Dark' }
		]}
	/>
</Story>

<Story
	name="Icons"
	asChild
	play={async ({ canvas }) => {
		const group = canvas.getByRole('radiogroup', { name: 'Show the changes' });
		const copy = canvas.getByRole('button', { name: 'Open combined diff' });
		await expect(getComputedStyle(group).borderRadius).toBe(getComputedStyle(copy).borderRadius);
	}}
>
	<div class="flex items-center gap-4">
		<div class="tools">
			<Button variant="ghost" icon="icon-[lucide--files]" label="Open combined diff" />
			<Segmented
				label="Show the changes"
				icons
				bind:value={view}
				options={[
					{ value: 'list', label: 'As a list', icon: 'icon-[lucide--list]' },
					{ value: 'tree', label: 'As a tree', icon: 'icon-[lucide--list-tree]' }
				]}
			/>
		</div>
		<Segmented
			label="Show the file"
			icons
			size="sm"
			bind:value={mode}
			options={[
				{ value: 'preview', label: 'Preview', icon: 'icon-[lucide--eye]' },
				{ value: 'source', label: 'Source', icon: 'icon-[lucide--code]' }
			]}
		/>
	</div>
</Story>
