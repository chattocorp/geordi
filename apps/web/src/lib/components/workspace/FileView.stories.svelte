<script module lang="ts">
	import { waitForRender } from '#lib/wait-for-render.ts';
	import { defineMeta } from '@storybook/addon-svelte-csf';
	import { expect, waitFor } from 'storybook/test';
	import FileView from './FileView.svelte';
	import { tone } from '#lib/ui/tone.ts';
	import logo from '#lib/assets/favicon.svg?raw';

	// Empty braces followed by prose in a struct comment stall the JavaScript regex engine.
	const goSource = `type Options struct {
	// Use {}. This is a comment with several words after the empty braces.
	Data string
}
`;

	/** A PNG of one red pixel. */
	const dot =
		'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==';

	const { Story } = defineMeta({ title: 'Geordi/File preview', component: FileView });
</script>

<script lang="ts">
	import type { ComponentProps } from 'svelte';
	import ConversationPreview from '@geordi/ui/ConversationPreview.svelte';
	import Panes from '#lib/ui/Panes.svelte';
	import { open, singleGroup, type Layout } from '#lib/layout.ts';
	import Pill from '@geordi/ui/Pill.svelte';
	import {
		conversationMarkdown,
		previewConversations,
		type ConversationSnapshot
	} from '@geordi/ui/pills';
	import WindowTools from './WindowTools.svelte';
	import type { FileTools, OnTools } from './window-tools.svelte.ts';

	// as in a workspace: the file's tools in the bar above it
	let layout = $state.raw<Layout>(singleGroup(['chat']));
	function showSnapshot(value: ConversationSnapshot) {
		snapshot = value;
		layout = open(layout, 'snapshot');
	}
	let snapshot = $state.raw<ConversationSnapshot>();
	let files = $state.raw<FileTools[]>([]);
	const wrap = $state({ current: false });
	const ontools: OnTools = (tools) => {
		files = [...files, tools];
		return () => (files = files.filter((other) => other !== tools));
	};
</script>

{#snippet withTools(args: ComponentProps<typeof FileView>)}
	<div class="flex h-96 flex-col">
		<div class="flex justify-end p-2">
			<WindowTools tools={files} {wrap} />
		</div>
		<FileView {...args} {ontools} wrap={wrap.current} />
	</div>
{/snippet}

<Story
	name="SVG"
	args={{ path: 'logo.svg', current: logo }}
	template={withTools}
	play={async ({ canvas, canvasElement, userEvent }) => {
		await expect(canvas.getByRole('img').getBoundingClientRect().width).toBeGreaterThan(0);
		await userEvent.click(canvas.getByRole('button', { name: 'Enlarge image' }));
		await expect(canvas.getByRole('dialog')).toBeVisible();
		await userEvent.keyboard('{Escape}');
		await userEvent.click(canvas.getByRole('radio', { name: 'Source' }));
		await waitFor(() => expect(canvasElement.querySelector('pre')).toHaveTextContent(logo.trim()));
	}}
/>

<Story
	name="Sound"
	args={{ path: 'assets/beep.wav', current: { mediaType: 'audio/wav', data: tone(440, 2) } }}
	play={async ({ canvas }) => {
		await expect(canvas.getByRole('button', { name: 'Play assets/beep.wav' })).toBeVisible();
		await waitFor(() =>
			expect(canvas.getByRole('slider')).toHaveAttribute('aria-valuetext', '0:00.0 of 0:02.0')
		);
	}}
/>

<Story
	name="Changed sound"
	args={{
		path: 'assets/beep.wav',
		old: { mediaType: 'audio/wav', data: tone(330, 1.5) },
		current: { mediaType: 'audio/wav', data: tone(660, 0.8) }
	}}
	play={async ({ canvas }) => {
		await expect(canvas.getByRole('button', { name: 'Play Before' })).toBeVisible();
		await expect(canvas.getByRole('button', { name: 'Play After' })).toBeVisible();
		await expect(canvas.getAllByRole('slider')).toHaveLength(2);
	}}
/>

<Story
	name="New sound"
	args={{
		path: 'assets/beep.wav',
		old: null,
		current: { mediaType: 'audio/wav', data: tone(440, 1) }
	}}
	play={async ({ canvas }) => {
		await expect(canvas.getByText('New file')).toBeVisible();
		await expect(canvas.getAllByRole('slider')).toHaveLength(1);
		await expect(canvas.queryByText('Before')).toBeNull();
	}}
/>

<Story
	name="Moved sound"
	args={{
		path: 'assets/beep.wav',
		old: { mediaType: 'audio/wav', data: tone(440, 1) },
		current: { mediaType: 'audio/wav', data: tone(440, 1) }
	}}
	play={async ({ canvas }) => {
		await expect(canvas.getByText('Content unchanged')).toBeVisible();
		await expect(canvas.getAllByRole('slider')).toHaveLength(1);
	}}
/>

<Story
	name="Changed image"
	args={{ path: 'logo.svg', old: logo, current: { mediaType: 'image/png', data: dot } }}
	play={async ({ canvas, userEvent }) => {
		await expect(canvas.getAllByRole('img')).toHaveLength(2);
		await expect(canvas.getByText('Before')).toBeVisible();
		await userEvent.click(canvas.getAllByRole('button', { name: 'Enlarge image' })[1]);
		await expect(canvas.getByRole('dialog')).toBeVisible();
	}}
/>

<Story
	name="Changed SVG"
	args={{
		path: 'logo.svg',
		old: logo,
		current: { mediaType: 'image/svg+xml', data: btoa(logo.replace('#2c2f3b', '#b8862b')) }
	}}
	play={async ({ canvas }) => {
		await expect(canvas.getAllByRole('img')).toHaveLength(2);
	}}
/>

<Story
	name="Markdown change"
	args={{ path: 'notes.md', old: null, current: '# Release notes\n\nImages in the workspace.' }}
	template={withTools}
	play={async ({ canvas, canvasElement, userEvent }) => {
		const rendered = () =>
			waitForRender(() =>
				expect(
					canvasElement.querySelector('diffs-container')?.shadowRoot?.querySelector('code')
				).toHaveTextContent('# Release notes')
			);
		await rendered();
		await expect(canvas.getByRole('radio', { name: 'Diff', checked: true })).toBeVisible();
		await expect(canvas.getByRole('button', { name: 'Wrap lines' })).toBeVisible();
		await userEvent.click(canvas.getByRole('radio', { name: 'Preview' }));
		await expect(canvas.getByRole('heading', { name: 'Release notes' })).toBeVisible();
		await expect(canvas.queryByRole('button', { name: 'Wrap lines' })).toBeNull();
		await userEvent.click(canvas.getByRole('radio', { name: 'Diff' }));
		await expect(canvas.queryByRole('heading', { name: 'Release notes' })).toBeNull();
		await rendered();
	}}
/>

<Story
	name="TypeScript source"
	args={{
		path: 'src/greeting.ts',
		current:
			'// Build a greeting for the workspace.\nexport function greet(name: string) {\n  return `Hello, ${name}!`;\n}\n',
		line: 3
	}}
	play={async ({ canvasElement, canvas }) => {
		// The plain text appears before highlightFile loads @pierre/diffs.
		await waitForRender(() =>
			expect(canvas.getByLabelText('Line 3').querySelector('span[style]')).toBeTruthy()
		);
		await expect(canvasElement.querySelector('pre')?.textContent).toContain(
			'export function greet(name: string)'
		);
	}}
/>

<Story
	name="Wrapping long lines"
	args={{
		path: 'notes.txt',
		current: `short line\n${'a long line that goes on and on '.repeat(20)}\nanother short line\n`,
		wrap: true
	}}
	play={async ({ canvasElement }) => {
		await expect(getComputedStyle(canvasElement.querySelector('pre')!).whiteSpace).toBe('pre-wrap');
	}}
/>

<Story
	name="Go struct with braces in a comment"
	args={{ path: 'options.go', old: goSource, current: goSource.replace('Data', 'Name') }}
	play={async ({ canvasElement }) => {
		const { getHighlighterType } = await import('@pierre/diffs');
		await waitForRender(() => {
			expect(getHighlighterType()).toBe('shiki-wasm');
			expect(
				canvasElement.querySelector('diffs-container')?.shadowRoot?.querySelector('pre')
			).toHaveTextContent('Name');
		});
	}}
/>

<Story
	name="Wrapping a diff"
	args={{
		path: 'src/app.ts',
		old: `const a = 1;\nconst b = 2;\n`,
		current: `const a = 1;\nconst b = ${'"a very long string that runs off the edge of the pane", '.repeat(8)};\n`,
		wrap: true
	}}
	play={async ({ canvasElement }) => {
		await waitForRender(() =>
			expect(
				canvasElement.querySelector('diffs-container')?.shadowRoot?.querySelector('pre')
			).toHaveAttribute('data-overflow', 'wrap')
		);
	}}
/>

<!-- Wrapping does something only while text is shown: not for the preview of a Markdown file. -->
<Story
	name="Tools for a Markdown file"
	args={{ path: 'README.md', current: `# Hello\n\n${'Some long text. '.repeat(30)}\n` }}
	template={withTools}
	play={async ({ canvas, canvasElement, userEvent }) => {
		await expect(canvas.queryByRole('button', { name: 'Wrap lines' })).toBeNull();
		await userEvent.click(canvas.getByRole('radio', { name: 'Source' }));
		await userEvent.click(canvas.getByRole('button', { name: 'Wrap lines', pressed: false }));
		await waitFor(() =>
			expect(getComputedStyle(canvasElement.querySelector('pre')!).whiteSpace).toBe('pre-wrap')
		);
		await userEvent.click(canvas.getByRole('radio', { name: 'Preview' }));
		await expect(canvas.queryByRole('button', { name: 'Wrap lines' })).toBeNull();
	}}
/>

<Story
	name="Conversation snapshot"
	asChild
	play={async ({ canvas, canvasElement, userEvent }) => {
		await userEvent.click(canvas.getByRole('button', { name: 'Parser review · 2 messages' }));
		await waitFor(() =>
			expect(canvas.getByRole('tab', { name: 'Parser review', selected: true })).toBeVisible()
		);
		await expect(canvas.queryByRole('dialog')).toBeNull();
		await expect(canvas.getByRole('group', { name: 'You' })).toHaveTextContent('Check the input.');
		await expect(canvas.getByRole('heading', { name: 'Codex' })).toBeVisible();
		await userEvent.click(canvas.getByRole('radio', { name: 'Source' }));
		await waitFor(() => expect(canvasElement.querySelector('pre')).toHaveTextContent('## Codex'));
		await expect(canvas.getByRole('button', { name: 'Wrap lines' })).toBeVisible();
		await userEvent.click(canvas.getByRole('radio', { name: 'Preview' }));
		await expect(canvas.getByRole('heading', { name: 'Codex' })).toBeVisible();
		await userEvent.click(canvas.getByRole('tab', { name: 'Conversation' }));
		await expect(canvas.getByRole('button', { name: 'Parser review · 2 messages' })).toBeVisible();
	}}
>
	<div class="flex h-96 sheet" {@attach previewConversations(showSnapshot)}>
		<Panes {layout} onchange={(next) => (layout = next)} closable={(id) => id !== 'chat'}>
			{#snippet tab(id)}{id === 'chat' ? 'Conversation' : snapshot?.title}{/snippet}
			{#snippet tools(group)}
				{#if group.active === 'snapshot'}<WindowTools tools={files} {wrap} />{/if}
			{/snippet}
			{#snippet window(id)}
				{#if id === 'chat'}
					<div class="p-5">
						<Pill
							kind="conversation"
							text={conversationMarkdown('Parser review', [
								'## You\n\nCheck the input.',
								'## Codex\n\nThe parser accepts **both** formats.'
							])}
						/>
					</div>
				{:else if snapshot}
					<FileView path="conversation.md" current={snapshot.text} {ontools} wrap={wrap.current}>
						{#snippet rendered()}
							{#if snapshot}<ConversationPreview text={snapshot.text} count={snapshot.count} />{/if}
						{/snippet}
					</FileView>
				{/if}
			{/snippet}
		</Panes>
	</div>
</Story>
