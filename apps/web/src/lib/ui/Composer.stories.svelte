<script module lang="ts">
	import { tick } from 'svelte';
	import { fuzzyMatch } from '@geordi/protocol/fuzzy';
	import { expect, fn, waitFor } from 'storybook/test';
	import { defineMeta } from '@storybook/addon-svelte-csf';
	import ComposerButton from '@geordi/ui/ComposerButton.svelte';
	import ReplyComposer from '@geordi/ui/ReplyComposer.svelte';
	import Composer from '@geordi/ui/Composer.svelte';
	import Segmented from '@geordi/ui/Segmented.svelte';
	import Select from './Select.svelte';

	const { Story } = defineMeta({ title: 'UI/Composer', component: Composer });

	const passage = (count: number) =>
		Array.from({ length: count }, (_, i) => `Line ${i + 1}`).join('\n');

	const slowFiles = fn(async (query: string) => [{ path: query + '.ts', indices: [0] }]);

	let prompt = $state('');
	let mode = $state('review');

	const form = { onsubmit: (event: SubmitEvent) => event.preventDefault() };

	let pending = $state(false);
	let field = $state<{ name: string }>();
	const replyForm = {
		async onsubmit(event: SubmitEvent) {
			event.preventDefault();
			pending = true;
			await tick();
			// Refresh the text field while the form is still pending.
			field = field ? undefined : { name: 'text' };
			await tick();
			pending = false;
		}
	};

	const sentMode = fn<(mode: string) => void>();
	const stop = fn();
	const workingForm = {
		onsubmit(event: SubmitEvent) {
			event.preventDefault();
			sentMode((event.submitter as HTMLButtonElement).value);
		}
	};
	const sentSuggestion = fn<(message: string) => void>();
	const suggestionForm = {
		onsubmit(event: SubmitEvent) {
			event.preventDefault();
			const textarea = (event.currentTarget as HTMLFormElement).querySelector('textarea')!;
			sentSuggestion(textarea.value);
		}
	};

	const longSuggestion =
		'Review the failing tests and find out why the workspace loses its draft after a restart.\n\nFix the cause, add a regression test, and summarize what changed.';

	const commands = [
		{ text: '/review', description: 'Review uncommitted changes', hint: 'optional instructions' },
		{ text: '/compact', description: 'Summarize the conversation to free up context' },
		{ text: '/context', description: 'Show how much of the context is in use' },
		{ text: '/code-review', description: 'Review a pull request', hint: '[level] [target]' },
		{ text: '/status', description: 'Show the session’s configuration and token usage' },
		{ text: '/$skill-creator', description: 'Create or update a skill' }
	];
	// as many as an agent with a few plugins offers
	const many = Array.from({ length: 100 }, (_, i) => ({
		text: `/skill-${String(i + 1).padStart(3, '0')}`,
		description: `What skill number ${i + 1} is for, in a sentence that may well run long`,
		hint: i % 3 ? undefined : '<topic>'
	}));
</script>

<Story name="Prompt" asChild>
	<div class="max-w-2xl">
		<Composer {form} bind:value={prompt} focused rows={5} placeholder="What should the agent do?">
			{#snippet footer()}
				<ComposerButton
					type="submit"
					variant="primary"
					icon={prompt.trim() ? 'icon-[lucide--arrow-up]' : 'icon-[lucide--plus]'}
					class="ml-auto"
				>
					{prompt.trim() ? 'Start workspace' : 'Create workspace'}
				</ComposerButton>
			{/snippet}
		</Composer>
	</div>
</Story>

<!-- Choosing an option puts the cursor back in the text. -->
<Story
	name="With a picker"
	asChild
	play={async ({ canvas, userEvent }) => {
		const text = canvas.getByRole('textbox');
		await userEvent.type(text, 'Check ');
		await userEvent.click(canvas.getByRole('radio', { name: 'Edit' }));
		await expect(text).toHaveFocus();
		await userEvent.keyboard('this');
		await expect(text).toHaveTextContent('Check this');
	}}
>
	<div class="max-w-2xl">
		<Composer {form} placeholder="What should the agent do?">
			{#snippet header()}
				<div class="px-3">
					<Segmented
						label="Task"
						size="sm"
						bind:value={mode}
						options={[
							{ value: 'review', label: 'Review' },
							{ value: 'edit', label: 'Edit' }
						]}
					/>
				</div>
			{/snippet}
			{#snippet footer()}
				<Select
					label="Model"
					value="opus"
					options={[
						{ value: 'opus', label: 'Opus' },
						{ value: 'sonnet', label: 'Sonnet' }
					]}
				/>
				<ComposerButton
					type="submit"
					variant="primary"
					icon="icon-[lucide--arrow-up]"
					class="ml-auto"
				>
					Start workspace
				</ComposerButton>
			{/snippet}
		</Composer>
	</div>
</Story>

<Story
	name="Reply"
	asChild
	play={async ({ canvas, userEvent }) => {
		const text = canvas.getByRole('textbox');
		await expect(text).toHaveFocus();
		await userEvent.keyboard('First reply{Enter}');
		await waitFor(() => expect(text).toHaveFocus());
		await userEvent.click(canvas.getByRole('button', { name: 'Send' }));
		await waitFor(() => expect(text).toHaveFocus());
	}}
>
	<div class="max-w-2xl">
		<ReplyComposer form={replyForm} focused disabled={pending} onstop={() => {}} />
	</div>
</Story>

<Story
	name="Queue restores focus after a field refresh"
	asChild
	play={async ({ canvas, userEvent }) => {
		await userEvent.type(canvas.getByRole('textbox'), 'Follow up');
		await userEvent.click(canvas.getByRole('button', { name: 'Queue' }));
		await waitFor(() => expect(canvas.getByRole('textbox')).toHaveFocus());
	}}
>
	<ReplyComposer running {field} form={replyForm} disabled={pending} onstop={() => {}} />
</Story>

<Story
	name="While the agent works"
	globals={{ theme: 'dark' }}
	asChild
	play={async ({ canvas, userEvent }) => {
		sentMode.mockClear();
		const text = canvas.getByRole('textbox');
		await userEvent.type(text, 'Check the tests{Enter}');
		await expect(sentMode).toHaveBeenLastCalledWith('steer');
		await userEvent.keyboard(
			/Mac|iPhone|iPad/.test(navigator.platform)
				? '{Meta>}{Enter}{/Meta}'
				: '{Control>}{Enter}{/Control}'
		);
		await expect(sentMode).toHaveBeenLastCalledWith('queue');
		await userEvent.click(canvas.getByRole('button', { name: 'Stop the agent' }));
		await expect(stop).toHaveBeenCalled();
	}}
>
	<div class="max-w-2xl"><ReplyComposer running form={workingForm} onstop={stop} /></div>
</Story>

<Story name="While the agent works, tall prompt" args={{ live: true }}>
	{#snippet template(args)}
		<div class="max-w-2xl">
			<Composer {form} live={args.live} rows={6} placeholder="Steer the agent, or queue a message">
				{#snippet footer()}
					<ComposerButton
						type="submit"
						variant="primary"
						icon="icon-[lucide--arrow-up]"
						label="Send"
						class="ml-auto"
					/>
				{/snippet}
			</Composer>
		</div>
	{/snippet}
</Story>

<Story name="Busy, with a problem" asChild>
	<div class="max-w-2xl">
		<Composer
			{form}
			rows={2}
			placeholder="The agent is working…"
			disabled
			problems={['Write something first']}
		>
			{#snippet footer()}
				<ComposerButton icon="icon-[lucide--square]" class="ml-auto">Stop</ComposerButton>
			{/snippet}
		</Composer>
	</div>
</Story>

<Story name="With attachments" asChild>
	<div class="max-w-2xl">
		<Composer {form} placeholder="Describe this image">
			{#snippet attachments()}
				<div class="px-4 py-2">
					<img
						src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII="
						alt="Screenshot attachment"
						class="size-20 rounded-control bg-sunken object-contain"
					/>
				</div>
			{/snippet}
			{#snippet footer()}
				<ComposerButton
					type="submit"
					variant="primary"
					icon="icon-[lucide--arrow-up]"
					label="Send"
					class="ml-auto"
				/>
			{/snippet}
		</Composer>
	</div>
</Story>

<!-- A slash at the start offers what the text can begin with; choosing one puts it in. -->
<Story
	name="With commands"
	asChild
	play={async ({ canvas, userEvent }) => {
		const text = canvas.getByRole('combobox');
		await userEvent.type(text, 'hello');
		await expect(canvas.queryByRole('listbox')).toBeNull();
		await userEvent.clear(text);
		await userEvent.type(text, '/rev');
		const options = canvas.getAllByRole('option');
		await expect(options.map((option) => option.textContent?.trim().split(/\s/)[0])).toEqual([
			'/review',
			'/code-review'
		]);
		await userEvent.keyboard('{ArrowDown}{Enter}');
		await expect(text.closest('form')!.querySelector('textarea')).toHaveValue('/code-review ');
		await expect(canvas.queryByRole('listbox')).toBeNull();
		await userEvent.clear(text);
		await userEvent.type(text, '/c');
		await userEvent.keyboard('{Escape}');
		await expect(canvas.queryByRole('listbox')).toBeNull();
		await userEvent.type(text, 'o', { skipClick: true });
		await expect(canvas.getAllByRole('option')).toHaveLength(3);
	}}
>
	<div class="max-w-2xl pt-80">
		<Composer {form} rows={2} completions={commands} placeholder="Reply to the agent">
			{#snippet footer()}
				<ComposerButton
					type="submit"
					variant="primary"
					icon="icon-[lucide--arrow-up]"
					label="Send"
					class="ml-auto"
				/>
			{/snippet}
		</Composer>
	</div>
</Story>

<!-- A hundred of them: the list scrolls, and the one chosen with the arrow keys stays in view. -->
<Story
	name="With many commands"
	asChild
	play={async ({ canvas, userEvent }) => {
		await userEvent.type(canvas.getByRole('combobox'), '/');
		await expect(canvas.getAllByRole('option')).toHaveLength(100);
		await userEvent.keyboard('{ArrowUp}');
		await expect(canvas.getByRole('option', { selected: true })).toHaveTextContent('/skill-100');
	}}
>
	<div class="max-w-2xl pt-80">
		<Composer {form} rows={2} completions={many} placeholder="Reply to the agent">
			{#snippet footer()}
				<ComposerButton
					type="submit"
					variant="primary"
					icon="icon-[lucide--arrow-up]"
					label="Send"
					class="ml-auto"
				/>
			{/snippet}
		</Composer>
	</div>
</Story>

<Story name="With a suggestion" asChild>
	<div class="max-w-2xl">
		<Composer
			{form}
			focused
			rows={2}
			placeholder="Reply to the agent"
			suggestion="Merge PR #308 once the checks pass."
		>
			{#snippet footer()}
				<ComposerButton
					type="submit"
					variant="primary"
					icon="icon-[lucide--arrow-up]"
					label="Send"
					class="ml-auto"
				/>
			{/snippet}
		</Composer>
	</div>
</Story>

<Story
	name="Long suggestion"
	asChild
	play={async ({ canvas }) => {
		const send = canvas.getByRole('button', { name: /Review the failing tests/ });
		await expect(send.textContent).toBe(longSuggestion);
		const lastLine = Array.from(send.getClientRects()).at(-1)!;
		const pen = canvas
			.getByRole('button', { name: 'Edit suggested reply' })
			.querySelector('span')!
			.getBoundingClientRect();
		await expect(pen.left).toBeGreaterThanOrEqual(lastLine.right);
		const lift = lastLine.top + lastLine.height / 2 - (pen.top + pen.height / 2);
		await expect(Math.abs(lift)).toBeLessThan(1);
		const text = canvas.getByRole('textbox');
		await expect(text).toHaveAttribute('placeholder', '');
		await expect(send.getBoundingClientRect().top).toBeGreaterThanOrEqual(
			text.getBoundingClientRect().top
		);
		await expect(send.getBoundingClientRect().bottom).toBeLessThanOrEqual(
			text.closest('.composer-editor')!.getBoundingClientRect().bottom
		);
	}}
>
	<div class="max-w-sm">
		<Composer {form} rows={2} placeholder="Reply to the agent" suggestion={longSuggestion}>
			{#snippet footer()}
				<ComposerButton
					type="submit"
					variant="primary"
					icon="icon-[lucide--arrow-up]"
					label="Send"
					class="ml-auto"
				/>
			{/snippet}
		</Composer>
	</div>
</Story>

<Story
	name="Scrollable suggestion"
	asChild
	play={async ({ canvas }) => {
		const prompt = canvas.getByRole('button', { name: /Review the failing tests/ });
		const send = canvas.getByRole('button', { name: 'Send' });
		const pane = canvas.getByTestId('conversation-pane');
		await expect(canvas.getByRole('textbox').closest('form')).toContainElement(prompt);
		const group = canvas.getByRole('group', { name: 'Suggested reply' });
		await expect(group.scrollHeight).toBeGreaterThan(group.clientHeight);
		await expect(send.getBoundingClientRect().bottom).toBeLessThanOrEqual(
			pane.getBoundingClientRect().bottom
		);
		const edit = canvas.getByRole('button', { name: 'Edit suggested reply' });
		group.scrollTop = group.scrollHeight;
		await expect(edit.getBoundingClientRect().bottom).toBeLessThanOrEqual(
			group.getBoundingClientRect().bottom + 1
		);
		group.scrollTop = 0;
	}}
>
	<div data-testid="conversation-pane" class="flex h-64 max-w-sm flex-col">
		<Composer
			{form}
			rows={2}
			placeholder="Reply to the agent"
			suggestion={Array(12).fill(longSuggestion).join('\n\n')}
		>
			{#snippet footer()}
				<ComposerButton
					type="submit"
					variant="primary"
					icon="icon-[lucide--arrow-up]"
					label="Send"
					class="ml-auto"
				/>
			{/snippet}
		</Composer>
	</div>
</Story>

{#snippet editableSuggestion()}
	<div class="max-w-2xl pt-80">
		<Composer
			form={suggestionForm}
			rows={2}
			completions={commands}
			placeholder="Reply to the agent"
			suggestion="Run the tests again."
		>
			{#snippet footer()}
				<ComposerButton
					type="submit"
					variant="primary"
					icon="icon-[lucide--arrow-up]"
					label="Send"
					class="ml-auto"
				/>
			{/snippet}
		</Composer>
	</div>
{/snippet}

<Story
	name="Editing a suggestion with Tab"
	asChild
	play={async ({ canvas, userEvent }) => {
		sentSuggestion.mockClear();
		const text = canvas.getByRole('combobox');
		const offer = () => canvas.queryByRole('button', { name: 'Run the tests again.' });
		await userEvent.click(text);
		await userEvent.tab({ shift: true });
		await expect(canvas.getByRole('button', { name: 'Edit suggested reply' })).toHaveFocus();
		await userEvent.tab();
		await expect(text).toHaveFocus();
		await userEvent.tab();
		await expect(text).toHaveFocus();
		await expect(text.closest('form')!.querySelector('textarea')).toHaveValue(
			'Run the tests again.'
		);
		await expect(sentSuggestion).not.toHaveBeenCalled();
		await expect(offer()).toBeNull();
		await userEvent.clear(text);
		await expect(offer()).toBeNull();
		await userEvent.type(text, '/rev');
		await expect(offer()).toBeNull();
		await expect(canvas.getAllByRole('option')).toHaveLength(2);
	}}
>
	{@render editableSuggestion()}
</Story>

<Story
	name="Editing a suggestion with the pencil"
	asChild
	play={async ({ canvas, userEvent }) => {
		sentSuggestion.mockClear();
		const edit = canvas.getByRole('button', { name: 'Edit suggested reply' });
		await userEvent.hover(edit);
		await expect(edit).toHaveStyle({ backgroundColor: 'rgba(0, 0, 0, 0)' });
		await userEvent.click(edit);
		const text = canvas.getByRole('combobox');
		await expect(text).toHaveFocus();
		await expect(text.closest('form')!.querySelector('textarea')).toHaveValue(
			'Run the tests again.'
		);
		await expect(sentSuggestion).not.toHaveBeenCalled();
		await expect(canvas.queryByRole('group', { name: 'Suggested reply' })).toBeNull();
	}}
>
	{@render editableSuggestion()}
</Story>

<Story
	name="Sending a suggestion"
	asChild
	play={async ({ canvas, userEvent }) => {
		sentSuggestion.mockClear();
		await userEvent.click(canvas.getByRole('button', { name: 'Run the tests again.' }));
		await expect(sentSuggestion).toHaveBeenCalledTimes(1);
		await expect(sentSuggestion).toHaveBeenCalledWith('Run the tests again.');
		await expect(canvas.queryByRole('group', { name: 'Suggested reply' })).toBeNull();
	}}
>
	<Composer
		form={suggestionForm}
		placeholder="Reply to the agent"
		suggestion="Run the tests again."
	>
		{#snippet footer()}<ComposerButton type="submit">Send</ComposerButton>{/snippet}
	</Composer>
</Story>

<Story
	name="Repository files"
	asChild
	play={async ({ canvas, userEvent }) => {
		const text = canvas.getByRole('combobox');
		await userEvent.type(text, 'Review @comp');
		const second = await canvas.findByRole('option', { name: 'src/ui/Composer.stories.svelte' });
		await userEvent.keyboard('{ArrowDown}');
		await expect(second).toHaveAttribute('aria-selected', 'true');
		await userEvent.type(text, 'ose', { skipClick: true });
		await waitFor(() => expect(second).toHaveAttribute('aria-selected', 'true'));
		await userEvent.keyboard('{ArrowUp}');
		const option = await canvas.findByRole('option', { name: 'src/ui/Composer.svelte' });
		await expect(option.querySelector('mark')).toHaveTextContent('Compose');
		await expect(
			canvas.getByRole('option', { name: 'src/workspace/components/Composer.svelte' })
		).toBeVisible();
		await userEvent.keyboard('{Enter}');
		await expect(text.closest('form')!.querySelector('textarea')).toHaveValue(
			'Review @src/ui/Composer.svelte '
		);
		await userEvent.clear(text);
		await userEvent.type(text, '@msgcomp');
		const fuzzy = await canvas.findByRole('option', {
			name: 'src/components/MessageComposer.svelte'
		});
		await expect(Array.from(fuzzy.querySelectorAll('mark'), (mark) => mark.textContent)).toEqual([
			'M',
			's',
			'g',
			'Comp'
		]);
		await userEvent.keyboard('{Tab}');
		await expect(text.closest('form')!.querySelector('textarea')).toHaveValue(
			'@src/components/MessageComposer.svelte '
		);
		await userEvent.clear(text);
		await userEvent.type(text, '@ui/Composer.');
		await expect(
			Array.from(
				(await canvas.findByRole('option', { name: 'src/ui/Composer.svelte' })).querySelectorAll(
					'mark'
				),
				(mark) => mark.textContent
			)
		).toEqual(['Composer.', 'ui']);
		await userEvent.clear(text);
		await userEvent.type(text, 'Check @comp next');
		await userEvent.keyboard('{ArrowLeft>5/}');
		await canvas.findByRole('listbox', { name: 'Repository files' });
		await userEvent.keyboard('{Tab}');
		await expect(text.closest('form')!.querySelector('textarea')).toHaveValue(
			'Check @src/ui/Composer.svelte next'
		);
	}}
>
	<div class="mx-auto mt-64 max-w-2xl">
		<Composer
			{form}
			placeholder="Reply to the agent"
			files={async (query) =>
				[
					'src/ui/Composer.svelte',
					'src/ui/Composer.stories.svelte',
					'src/components/MessageComposer.svelte',
					'src/workspace/components/Composer.svelte'
				].flatMap((path) => {
					const indices = fuzzyMatch(query, path)?.indices;
					return indices ? [{ path, indices }] : [];
				})}
		>
			{#snippet footer()}<ComposerButton type="submit" variant="primary" class="ml-auto">
					Send
				</ComposerButton>{/snippet}
		</Composer>
	</div>
</Story>

<Story
	name="Typing while file results load"
	asChild
	play={async ({ canvas, userEvent }) => {
		const text = canvas.getByRole('combobox');
		const pending = Promise.withResolvers<{ path: string; indices: number[] }[]>();
		sentSuggestion.mockClear();
		slowFiles.mockClear();
		await userEvent.type(text, '@');
		await new Promise((resolve) => setTimeout(resolve, 550));
		await expect(slowFiles).not.toHaveBeenCalled();
		await expect(text).toHaveAttribute('aria-expanded', 'false');
		await userEvent.type(text, 'a', { skipClick: true });
		const first = await canvas.findByRole('option', { name: 'a.ts' });
		slowFiles.mockImplementationOnce(() => pending.promise);
		try {
			await userEvent.type(text, 'b', { skipClick: true });
			await expect(first).toBeVisible();
			await expect(first).toHaveAttribute('aria-disabled', 'true');
			await expect(first.querySelector('.icon-\\[lucide--corner-down-left\\]')).toBeVisible();
			await userEvent.click(first);
			await expect(text.closest('form')!.querySelector('textarea')).toHaveValue('@ab');
			await userEvent.keyboard('{Enter}');
			await expect(sentSuggestion).toHaveBeenCalledWith('@ab');
			await userEvent.clear(text);
			await userEvent.type(text, '@z');
			await userEvent.tab();
			await expect(canvas.getByRole('button', { name: 'Send' })).toHaveFocus();
		} finally {
			pending.resolve([]);
			slowFiles.mockReset();
		}
	}}
>
	<div class="mx-auto mt-64 max-w-2xl">
		<Composer form={suggestionForm} files={slowFiles} placeholder="Reply to the agent">
			{#snippet footer()}<ComposerButton type="submit" variant="primary" class="ml-auto">
					Send
				</ComposerButton>{/snippet}
		</Composer>
	</div>
</Story>

<Story
	name="Inline pills"
	asChild
	play={async ({ canvas, userEvent }) => {
		const editor = canvas.getByRole('combobox');
		const field = editor.closest('form')!.querySelector('textarea')!;
		const paste = (text: string, data = new DataTransfer()) => {
			data.setData('text/plain', text);
			editor.dispatchEvent(
				new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true })
			);
		};
		await userEvent.type(editor, 'Use /rev{Tab}');
		await canvas.findByRole('button', { name: '/review' });
		paste('src/app.ts\nsrc/lib');
		await canvas.findByRole('button', { name: 'app.ts' });
		await canvas.findByRole('button', { name: 'lib' });
		await userEvent.keyboard(' with ');
		const lines = passage(20);
		paste(lines);
		const pill = await canvas.findByRole('button', { name: 'Pasted 20 lines' });
		await expect(field).toHaveValue('Use /review src/app.ts\nsrc/lib with ' + lines);
		await userEvent.click(pill);
		const preview = await canvas.findByRole('textbox', { name: 'Pasted text' });
		await expect(preview).toHaveValue(lines);
		await userEvent.clear(preview);
		await userEvent.type(preview, 'Adjusted');
		await userEvent.click(canvas.getByRole('button', { name: 'Apply' }));
		await canvas.findByRole('button', { name: 'Pasted 1 line' });
		await userEvent.keyboard('{Backspace}');
		await expect(field.value.endsWith('Adjusted')).toBe(true);
		await userEvent.keyboard('{Backspace}');
		await expect(field.value.endsWith(' with ')).toBe(true);
		await userEvent.keyboard(
			/Mac/.test(navigator.platform) ? '{Meta>}z{/Meta}' : '{Control>}z{/Control}'
		);
		await canvas.findByRole('button', { name: 'Pasted 1 line' });
		await userEvent.keyboard(
			/Mac/.test(navigator.platform) ? '{Meta>}a{/Meta}' : '{Control>}a{/Control}'
		);
		const data = new DataTransfer();
		editor.dispatchEvent(
			new ClipboardEvent('copy', { clipboardData: data, bubbles: true, cancelable: true })
		);
		expect(data.getData('text/plain')).toBe(field.value);
		paste(data.getData('text/plain'), data);
		await canvas.findByRole('button', { name: 'Pasted 1 line' });
	}}
>
	<div class="mx-auto max-w-2xl pt-32">
		<Composer
			{form}
			completions={commands}
			paths={async () => ['file', 'folder']}
			placeholder="Reply to the agent"
		>
			{#snippet footer()}<ComposerButton
					class="ml-auto"
					variant="primary"
					icon="icon-[lucide--arrow-up]"
					label="Send"
				/>{/snippet}
		</Composer>
	</div>
</Story>

<Story
	name="Paste while writing"
	asChild
	play={async ({ canvas, userEvent }) => {
		const editor = canvas.getByRole('textbox');
		const paste = (value: string) => {
			const clipboardData = new DataTransfer();
			clipboardData.setData('text/plain', value);
			editor.dispatchEvent(
				new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true })
			);
		};
		await userEvent.click(editor);
		paste('notes.md');
		await userEvent.keyboard(' and ');
		await canvas.findByRole('button', { name: 'notes.md' });
		paste('README.md\nmissing.txt');
		await userEvent.keyboard(' ');
		paste(passage(19));
		await expect(editor).toHaveTextContent('Line 19');
		await userEvent.keyboard(' ');
		editor.dispatchEvent(
			new KeyboardEvent('keydown', {
				code: 'KeyV',
				key: 'V',
				shiftKey: true,
				ctrlKey: true,
				bubbles: true
			})
		);
		paste(passage(20));
		await expect(editor).toHaveTextContent('Line 20');
		await expect(editor).toHaveTextContent('missing.txt');
		await expect(canvas.queryByRole('button', { name: 'Pasted 20 lines' })).toBeNull();
	}}
>
	<div class="mx-auto max-w-2xl">
		<Composer
			{form}
			paths={async (paths) => {
				await new Promise((r) => setTimeout(r, 150));
				return paths.map((p) => (p === 'missing.txt' ? null : 'file'));
			}}
			placeholder="Reply to the agent"
		>
			{#snippet footer()}<ComposerButton
					class="ml-auto"
					variant="primary"
					icon="icon-[lucide--arrow-up]"
					label="Send"
				/>{/snippet}
		</Composer>
	</div>
</Story>

<Story
	name="Pills in a sentence"
	asChild
	play={async ({ canvas }) => {
		const editor = canvas.getByRole('textbox');
		await canvas.findByRole('button', { name: 'Pasted 5,000 lines' });
		await document.fonts.ready;
		// Measure a copy so the baseline probes never become edits in CodeMirror.
		const line = editor.querySelector('.cm-line')!.cloneNode(true) as HTMLElement;
		line.style.whiteSpace = 'pre';
		line.style.position = 'absolute';
		editor.closest('.cm-editor')!.append(line);
		function baseline(at: Element) {
			const probe = document.createElement('span');
			probe.style.display = 'inline-block';
			at.append(probe);
			return probe.getBoundingClientRect().top;
		}
		try {
			const y = baseline(line);
			const buttons = line.querySelectorAll('button[data-kind]');
			expect(buttons.length).toBe(4);
			for (const button of buttons) {
				const rect = button.getBoundingClientRect();
				const icon = button.firstElementChild!.getBoundingClientRect();
				expect(Math.abs(baseline(button.lastElementChild!) - y)).toBeLessThan(0.5);
				expect(Math.abs(icon.top + icon.height / 2 - rect.top - rect.height / 2)).toBeLessThan(0.5);
				const widget = button.closest('[contenteditable="false"]')!;
				expect(widget.getBoundingClientRect().width).toBeCloseTo(rect.width, 0);
			}
		} finally {
			line.remove();
		}
		const scroller = editor.closest<HTMLElement>('.cm-scroller')!;
		try {
			scroller.style.width = '10rem';
			expect(scroller.scrollWidth).toBe(scroller.clientWidth);
		} finally {
			scroller.style.removeProperty('width');
		}
	}}
>
	{@const log = Array(5000).fill('Build output').join('\n')}
	{@const prefix = 'Review @main.ts in src/ with /check and inspect '}
	<div class="mx-auto max-w-4xl">
		<Composer
			{form}
			value={prefix + log + '.'}
			pills={[
				{ kind: 'file', from: 7, to: 15 },
				{ kind: 'folder', from: 19, to: 23 },
				{ kind: 'skill', from: 29, to: 35 },
				{ kind: 'text', from: prefix.length, to: prefix.length + log.length }
			]}
			placeholder="Reply to the agent"
		>
			{#snippet footer()}<ComposerButton
					class="ml-auto"
					variant="primary"
					icon="icon-[lucide--arrow-up]"
					label="Send"
				/>{/snippet}
		</Composer>
	</div>
</Story>
