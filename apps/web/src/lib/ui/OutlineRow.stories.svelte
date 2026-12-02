<script module lang="ts">
	import { defineMeta } from '@storybook/addon-svelte-csf';
	import { expect, userEvent, within } from 'storybook/test';
	import Button from '@geordi/ui/Button.svelte';
	import OutlineRow from './OutlineRow.svelte';

	const { Story } = defineMeta({ title: 'UI/OutlineRow', component: OutlineRow });
</script>

<script lang="ts">
	let project = $state(true);
	let notes = $state(true);
	let message = $state(false);
</script>

<Story name="Rows" asChild>
	<div class="flex max-w-xl flex-col gap-px p-4">
		<!-- folds with a click anywhere on it; folded, its sign gives way to a chevron on hover -->
		<OutlineRow open={project} ontoggle={() => (project = !project)} class="font-medium text-ink">
			{#snippet sign()}<span class="icon-[lucide--folder-git-2] size-4 text-muted"></span>{/snippet}
			The project
			{#snippet nested()}
				<OutlineRow open={notes} ontoggle={() => (notes = !notes)} class="text-muted">
					{#snippet sign()}<span class="icon-[lucide--notebook-pen] size-3.5"></span>{/snippet}
					Notes, which run on long enough that they wrap onto a second line in a narrow window, and line
					up with the first
					{#snippet end()}<span class="text-faint tabular-nums">3</span>{/snippet}
					{#snippet nested()}
						<!-- a leaf: nothing to fold, something to do at its end -->
						<OutlineRow class="text-ink">
							{#snippet sign()}<span class="icon-[lucide--file-text] size-3.5 text-muted"
								></span>{/snippet}
							A leaf
							{#snippet trailing()}
								<Button variant="ghost" size="sm" icon="icon-[lucide--copy]" label="Copy" />
							{/snippet}
						</OutlineRow>
						<!-- only its sign folds it: what it says is to be read and selected -->
						<OutlineRow
							open={message}
							ontoggle={() => (message = !message)}
							toggles="sign"
							label={message ? 'Fold this message' : 'Unfold this message'}
							class="text-prose"
						>
							{#snippet sign()}<span class="icon-[lucide--sparkles] size-3.5 text-muted"
								></span>{/snippet}
							A message whose text can be selected
							{#snippet nested()}
								<OutlineRow class="text-muted">
									{#snippet sign()}<span class="icon-[lucide--wrench] size-3.5"></span>{/snippet}
									What is under it
								</OutlineRow>
							{/snippet}
						</OutlineRow>
						<!-- folds, without a sign: the chevron is its sign -->
						<OutlineRow open={false} ontoggle={() => {}} class="text-muted">
							No sign of its own
						</OutlineRow>
					{/snippet}
				</OutlineRow>
			{/snippet}
		</OutlineRow>
	</div>
</Story>

<Story
	name="Folding"
	asChild
	play={async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		const row = canvas.getByRole('button', { name: /The project/ });
		await expect(row).toHaveAttribute('aria-expanded', 'true');
		await userEvent.click(row);
		await expect(row).toHaveAttribute('aria-expanded', 'false');
		await expect(canvas.queryByText('Under it')).toBeNull();
	}}
>
	<div class="flex max-w-xl flex-col gap-px p-4">
		<OutlineRow open={project} ontoggle={() => (project = !project)} class="text-ink">
			{#snippet sign()}<span class="icon-[lucide--folder-git-2] size-4 text-muted"></span>{/snippet}
			The project
			{#snippet nested()}
				<OutlineRow class="text-muted">Under it</OutlineRow>
			{/snippet}
		</OutlineRow>
	</div>
</Story>
