<script module lang="ts">
	import { defineMeta } from '@storybook/addon-svelte-csf';
	import { expect, fn, userEvent, waitFor } from 'storybook/test';
	import MarkdownEditor from './MarkdownEditor.svelte';

	const { Story } = defineMeta({ title: 'UI/MarkdownEditor', component: MarkdownEditor });

	const notes = `# Before the release

Things to **check** once the branch is green, and what I *still* want to ask.

- [x] Read the diff
- [ ] Try it in the dev app, in both colour modes, and with a line long enough to wrap
  - A nested one, which also has rather a lot to say for itself, more than fits
- [ ] Write the release note

| Check | Result |
| --- | --- |
| Preview | **Ready** |
| Tests | Pending |

## Ideas

1. Let agents read this
2. A shortcut to jump here, and to come back from, wherever the caret was before

> Nothing here is sent anywhere.

Run \`pnpm check\` first, see [the docs](https://example.com).
`;
</script>

<Story name="Notes" asChild>
	<div class="flex h-96 w-96 flex-col sheet-quiet">
		<MarkdownEditor value={notes} label="Notes" />
	</div>
</Story>

<Story name="Empty" asChild>
	<div class="flex h-48 w-96 flex-col sheet-quiet">
		<MarkdownEditor value="" label="Notes" placeholder="Notes, todos, anything…" />
	</div>
</Story>

<Story name="Read only" asChild>
	<div class="flex h-48 w-96 flex-col sheet-quiet">
		<MarkdownEditor value="- [x] Shipped&#10;- [ ] Never done" label="Notes" readonly />
	</div>
</Story>

<Story
	name="Ticks a task"
	args={{ value: '- [ ] Try it', label: 'Notes', onchange: fn() }}
	play={async ({ canvas, args }) => {
		const box = await canvas.findByRole('checkbox');
		await userEvent.click(box);
		await waitFor(() =>
			expect(args.onchange).toHaveBeenLastCalledWith(expect.stringMatching(/^- \[x\] Try it\s*$/))
		);
	}}
/>
