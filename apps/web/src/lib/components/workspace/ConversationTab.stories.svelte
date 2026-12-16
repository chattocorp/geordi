<script module lang="ts">
	import { defineMeta } from '@storybook/addon-svelte-csf';
	import { expect, within, fireEvent, userEvent } from 'storybook/test';
	import { singleGroup } from '#lib/layout.ts';
	import ContextMenu from '#lib/ui/ContextMenu.svelte';
	import ReplyComposer from '@geordi/ui/ReplyComposer.svelte';
	import Panes from '#lib/ui/Panes.svelte';
	import ConversationTab from './ConversationTab.svelte';

	const { Story } = defineMeta({
		title: 'Workspace/Conversation tabs',
		component: ConversationTab
	});
</script>

<Story name="Working" asChild>
	<div class="flex sheet overflow-hidden">
		<Panes layout={singleGroup(['chat', 'aide', 'reviewer'])} onchange={() => {}}>
			{#snippet tab(id)}
				{#if id === 'chat'}
					<ConversationTab agent="codex" running />
				{:else if id === 'reviewer'}
					<ConversationTab agent="claude" subagent="native" title="Backend reviewer" running />
				{:else}
					<ConversationTab agent="claude" title="Review" running={false} />
				{/if}
			{/snippet}
			{#snippet window()}{/snippet}
		</Panes>
	</div>
</Story>

<Story name="Waiting for daemon" args={{ agent: 'codex', running: true, waiting: true }} />

<Story
	name="Delegated and waiting"
	args={{ agent: 'codex', subagent: 'delegated', running: true, waiting: true }}
	play={async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await expect(canvas.getByRole('img', { name: 'Delegated workspace' })).toHaveClass(
			'icon-[lucide--bot]'
		);
		await expect(canvas.getByRole('img', { name: 'Waiting for daemon' })).toBeVisible();
	}}
/>

<Story
	name="Copy conversation"
	asChild
	play={async ({ canvas }) => {
		const user = userEvent.setup();
		const tab = canvas.getByRole('tab', { name: /Parser review/ });
		await fireEvent.contextMenu(tab.parentElement!);
		await user.click(await canvas.findByRole('menuitem', { name: 'Copy conversation' }));
		await canvas.findByText('Copied');
		expect(tab).toHaveAttribute('aria-selected', 'false');
		const text = await navigator.clipboard.readText();
		expect(text).toContain('## Claude Code\n\nThe parser accepts both formats.');
		const editor = canvas.getByRole('textbox');
		await user.click(editor);
		await user.paste(text);
		const pill = await canvas.findByRole('button', { name: 'Parser review · 2 messages' });
		expect(editor.closest('form')!.querySelector('textarea')).toHaveValue(text);
		await user.click(pill);
		const dialog = canvas.getByRole('dialog');
		const preview = within(dialog);
		expect(await preview.findByRole('group', { name: 'You' })).toHaveTextContent(
			'Check the input formats.'
		);
		expect(preview.getByRole('heading', { name: 'Claude Code' })).toBeVisible();
		expect(preview.getByRole('heading', { name: 'Examples' })).toBeVisible();
		expect(dialog.querySelector('code')).toHaveTextContent('parse(input)');
		expect(dialog.querySelector('img')).toBeNull();
		expect(dialog).not.toHaveTextContent('Geordi conversation');
		await navigator.clipboard.writeText('');
		await user.click(preview.getByRole('button', { name: 'Copy conversation' }));
		expect(await navigator.clipboard.readText()).toBe(text);
		await user.click(canvas.getByRole('button', { name: 'Close' }));
	}}
>
	<div class="flex h-72 max-w-3xl sheet overflow-hidden">
		<Panes layout={singleGroup(['chat', 'aide'])} onchange={() => {}} closable={() => false}>
			{#snippet tab(id)}
				{#if id === 'chat'}
					<ConversationTab
						agent="codex"
						running={false}
						source={() => ({ title: 'New task', transcript: [] })}
					/>
				{:else}
					<ConversationTab
						agent="claude"
						running={false}
						title="Parser review"
						source={() => ({
							title: 'Parser review',

							transcript: [
								{ kind: 'user', text: 'Check the input formats.', at: '' },
								{
									kind: 'text',
									text: 'The parser accepts both formats.\n\n## Examples\n\nTry `parse(input)`.\n\n![Example](https://example.invalid/image.png)',
									at: ''
								},
								{ kind: 'turn', at: '' }
							]
						})}
					/>
				{/if}
			{/snippet}
			{#snippet window(id)}
				{#if id === 'chat'}
					<div class="mt-auto p-5">
						<ReplyComposer form={{ onsubmit: (e) => e.preventDefault() }} onstop={() => {}} />
					</div>
				{/if}
			{/snippet}
		</Panes>
	</div>
	<ContextMenu />
</Story>
