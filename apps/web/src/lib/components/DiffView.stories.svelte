<script module lang="ts">
	import { waitForRender } from '#lib/wait-for-render.ts';
	import { expect } from 'storybook/test';
	import { defineMeta } from '@storybook/addon-svelte-csf';
	import DiffSection from '@geordi/ui/DiffSection.svelte';
	import DiffView from '@geordi/ui/DiffView.svelte';

	const { Story } = defineMeta({ title: 'Geordi/Diff view', component: DiffView });

	// A file long enough that most of it is collapsed between the two changes.
	const lines = Array.from({ length: 120 }, (_, i) => `export const value${i + 1} = ${i + 1};`);
	const before = ['// Values used across the app.', ...lines].join('\n') + '\n';
	const after =
		[
			'// Values used across the app, in order.',
			...lines.slice(0, 60),
			"export const added = 'new';",
			...lines.slice(60, 110),
			...lines.slice(112)
		].join('\n') + '\n';

	const notes = '# Notes\n\n- one\n- two\n';
	const script = '#!/bin/sh\necho "goodbye"\n';
</script>

<script lang="ts">
	let sectionViewed = $state(false);
</script>

<!--
	Unchanged lines between changes are collapsed; the separators expand them 20 at a time,
	up, down or all at once.
-->
<Story name="Modified, with collapsed context" asChild>
	<div class="overflow-hidden card"><DiffView path="src/values.ts" old={before} new={after} /></div>
</Story>

<Story
	name="New file"
	asChild
	play={async ({ canvasElement }) => {
		await waitForRender(() =>
			expect(
				canvasElement.querySelector('diffs-container')?.shadowRoot?.querySelector('code')
					?.textContent
			).toContain('# Notes')
		);
	}}
>
	<div class="overflow-hidden card">
		<DiffView path="notes.md" old={null} new={notes} />
	</div>
</Story>

<Story name="Deleted file" asChild>
	<div class="overflow-hidden card">
		<DiffView path="old.sh" old={script} new={null} />
	</div>
</Story>

<Story name="In a file section" asChild>
	<DiffSection path="notes.md" added={4} removed={0}>
		<DiffView path="notes.md" old={null} new={notes} />
	</DiffSection>
</Story>

<!-- Marked as viewed from its heading, a file's section folds away (FDR-023). -->
<Story
	name="In a file section, marked as viewed"
	asChild
	play={async ({ canvas, canvasElement, userEvent }) => {
		const box = canvas.getByRole('checkbox', { name: 'Viewed: notes.md' });
		await userEvent.click(box);
		await expect(box).toHaveAttribute('aria-checked', 'true');
		await expect(canvasElement.querySelector('details')?.open).toBe(false);
	}}
>
	<DiffSection
		path="notes.md"
		added={4}
		removed={0}
		viewed={sectionViewed}
		onviewed={(on) => (sectionViewed = on)}
	>
		<DiffView path="notes.md" old={null} new={notes} />
	</DiffSection>
</Story>

<!--
	Lines can be picked, with the button beside a line or by their numbers, and things shown
	under them: comments on the changes (FDR-023).
-->
<Story
	name="With a comment under a line"
	asChild
	play={async ({ canvasElement }) => {
		// shown in its place in the viewer, not where the story put it
		await waitForRender(() =>
			expect(canvasElement.querySelector('diffs-container')?.textContent).toContain(
				'Is this one needed?'
			)
		);
	}}
>
	<div class="overflow-hidden card">
		<DiffView
			path="src/values.ts"
			old={before}
			new={after}
			annotations={[{ key: 'question', side: 'additions', line: 62 }]}
			selected={{ start: 62, end: 62, side: 'additions' }}
			onselect={() => {}}
		>
			{#snippet annotation()}
				<div class="px-3 py-2 font-sans">
					<p class="max-w-prose card p-3 text-sm">Is this one needed?</p>
				</div>
			{/snippet}
		</DiffView>
	</div>
</Story>
