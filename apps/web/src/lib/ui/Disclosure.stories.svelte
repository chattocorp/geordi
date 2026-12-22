<script module lang="ts">
	import { expect } from 'storybook/test';
	import { defineMeta } from '@storybook/addon-svelte-csf';
	import Disclosure from '@geordi/ui/Disclosure.svelte';

	const { Story } = defineMeta({ title: 'UI/Disclosure', component: Disclosure });
</script>

<Story
	name="Nested sections"
	asChild
	play={async ({ canvas, userEvent }) => {
		const row = canvas.getByText('Build output');
		await expect(canvas.getByText('Build complete')).not.toBeVisible();
		await userEvent.click(row);
		await expect(canvas.getByText('Build complete')).toBeVisible();
		await userEvent.click(row);
		await expect(canvas.getByText('Build complete')).not.toBeVisible();
		await expect(canvas.getByText('Build output')).toBeVisible();
	}}
>
	<div class="w-64 rounded-card bg-surface p-3 text-sm">
		<Disclosure open>
			{#snippet heading()}Build{/snippet}
			<Disclosure class="mt-2 pl-4">
				{#snippet heading()}Build output{/snippet}
				<p class="pt-2 text-muted">Build complete</p>
			</Disclosure>
		</Disclosure>
	</div>
</Story>

<!-- Rows in a filled section reach both edges, so they are square (`fold-body`). -->
<Story
	name="Filled section"
	asChild
	play={async ({ canvas }) => {
		const row = canvas.getByRole('button', { name: 'Unit tests' });
		await expect(getComputedStyle(row).borderRadius).toBe('0px');
		const outside = canvas.getByRole('button', { name: 'Outside' });
		await expect(getComputedStyle(outside).borderRadius).toBe('8px');
	}}
>
	<div class="w-64 space-y-2 rounded-card bg-bg p-1 text-sm">
		<Disclosure
			open
			class="group/fold rounded-control bg-sidebar"
			summaryClass="item px-2 py-1 group-open/fold:rounded-b-none"
		>
			{#snippet heading()}Checks{/snippet}
			<div class="fold-body">
				<button type="button" class="item w-full px-2 py-1">Unit tests</button>
				<button type="button" class="item w-full px-2 py-1">Lint</button>
			</div>
		</Disclosure>
		<button type="button" class="item w-full px-2 py-1">Outside</button>
	</div>
</Story>
