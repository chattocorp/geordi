<script module lang="ts">
	import { expect, fireEvent, fn, waitFor, within } from 'storybook/test';
	import { defineMeta } from '@storybook/addon-svelte-csf';
	import {
		close,
		open,
		move,
		singleGroup,
		groupsOf,
		type Group,
		type Layout
	} from '#lib/layout.ts';
	import Button from '@geordi/ui/Button.svelte';
	import RunTools from '@geordi/ui/RunTools.svelte';
	import type { Task } from '@geordi/protocol';
	import Scratchpad from '#lib/components/workspace/Scratchpad.svelte';
	import TaskHint from '#lib/components/workspace/TaskHint.svelte';
	import Panes from './Panes.svelte';

	const { Story } = defineMeta({ title: 'UI/Panes', component: Panes });

	const ask = fn(async () => {});
	const start = singleGroup(['One', 'Two', 'Three']);
	const split = move(start, 'Three', groupsOf(start)[0].id, 'right');
	const notesText = '## Next steps\n\n- [ ] Check the preview';
	const tasks: Task[] = [
		{
			name: 'preview',
			label: 'Preview',
			command: 'pnpm dev',
			approved: true,
			ports: [],
			href: null,
			needs: [],
			default: true
		}
	];
</script>

<script lang="ts">
	let single = $state.raw<Layout>(singleGroup(['Conversation', 'TeamChat.svelte']));
	let folded = $state(false);
	let halves = $state.raw<Layout>(split);
	let crowded = $state.raw<Layout>(
		singleGroup([
			'pnpm dev',
			'pnpm desktop:dev',
			'pnpm test',
			'pnpm check',
			'zsh',
			'pnpm lint',
			'pnpm format',
			'git log',
			'htop',
			'pnpm storybook',
			'node'
		])
	);
	let narrow = $state.raw<Layout>({
		...singleGroup(['Changes', '#651', 'Changeset']),
		active: '#651'
	});
	let nothing = $state.raw<Layout>(singleGroup([]));
	let main = $state.raw<Layout>(singleGroup(['Conversation']));
	let side = $state.raw<Layout>(singleGroup(['Changes', 'Files']));
	let notes = $state.raw<Layout>(open(singleGroup(['Changes']), 'Scratchpad'));
	let files = $state.raw<Layout>(singleGroup(['Changes', 'notes.md']));
	let dock = $state.raw<Layout>(singleGroup(['Tasks', 'Terminal']));
	let docked = $state.raw<Layout>(singleGroup(['Work', 'Notes']));
	let previewRunning = $state(false);
	let wrap = $state(false);
	let terminals = $state.raw<Layout>(singleGroup(['Terminal 1', 'Terminal 2']));
	let count = 3;
</script>

{#snippet tab(id: string)}
	<span class="icon-[lucide--file] size-3.5 shrink-0"></span>
	<span class="truncate">{id}</span>
{/snippet}

{#snippet window(id: string)}
	<div class="grid flex-1 place-items-center text-muted">{id}</div>
{/snippet}

<!-- Drag a tab onto another group, or towards an edge to split. Drag the dividers to resize. -->
<Story
	name="Tabs"
	asChild
	play={async ({ canvas, userEvent }) => {
		const file = canvas.getByRole('tab', { name: 'TeamChat.svelte' });
		await userEvent.click(file);
		await expect(file).toHaveAttribute('aria-selected', 'true');
		await expect(canvas.getByRole('tabpanel', { name: 'TeamChat.svelte' })).toBeVisible();
		await userEvent.click(canvas.getByRole('button', { name: 'New window' }));
		const added = canvas.getByRole('tab', { name: /^Tab / });
		const conversation = canvas.getByRole('tab', { name: 'Conversation' });
		const dataTransfer = new DataTransfer();
		await fireEvent.dragStart(added, { dataTransfer });
		await expect(dataTransfer.getData('text/plain')).toBe('');
		await fireEvent.dragOver(conversation, {
			dataTransfer,
			clientX: conversation.getBoundingClientRect().left
		});
		await fireEvent.drop(conversation, { dataTransfer });
		await expect(canvas.getAllByRole('tab')[0]).toHaveTextContent(added.textContent!.trim());
		await userEvent.click(
			within(added.closest('[draggable]') as HTMLElement).getByRole('button', { name: 'Close' })
		);
		await expect(conversation).toHaveAttribute('aria-selected', 'true');
	}}
>
	<div class="flex h-80 bg-frame p-2">
		<Panes
			layout={single}
			onchange={(next) => (single = next)}
			closable={(id) => id !== 'Conversation'}
			{window}
			newTab={() => `Tab ${++count}`}
		>
			{#snippet tab(id: string)}
				{#if id === 'Conversation'}
					<span class="icon-[lucide--code-xml] size-3.5 shrink-0 text-codex"></span>
					{id}
				{:else}
					<span class="icon-[lucide--file-diff] size-3.5 shrink-0"></span>
					<span class="truncate code-dense">{id}</span>
				{/if}
			{/snippet}
		</Panes>
	</div>
</Story>

<!-- A long branch gives way to the name before it, which stays on one line. -->
<Story
	name="Tabs with branches"
	asChild
	play={async ({ canvas }) => {
		for (const name of ['Terminal 1', 'Terminal 2']) {
			const tab = canvas.getByRole('tab', { name: new RegExp(name) });
			await expect(tab.scrollHeight).toBeLessThanOrEqual(tab.clientHeight);
		}
	}}
>
	<div class="flex h-48 bg-frame p-2">
		<Panes
			layout={terminals}
			onchange={(next) => (terminals = next)}
			closable={() => true}
			{window}
		>
			{#snippet tab(id: string)}
				<span class="icon-[lucide--square-terminal] size-3.5 shrink-0"></span>
				{id}
				<span class="truncate code-dense text-muted">geordi/document-the-release-process</span>
			{/snippet}
		</Panes>
	</div>
</Story>

<!-- A sidebar: Work stays put, and a tab dropped near the bottom docks below it. -->
<Story
	name="Rows with a fixed tab"
	asChild
	play={async ({ canvas }) => {
		const drop = async (name: string, y: number) => {
			const dataTransfer = new DataTransfer();
			const to = canvas.getAllByRole('tabpanel')[0];
			const rect = to.getBoundingClientRect();
			await fireEvent.dragStart(canvas.getByRole('tab', { name }), { dataTransfer });
			await fireEvent.dragOver(to, {
				dataTransfer,
				clientX: rect.right - 2,
				clientY: rect.top + rect.height * y
			});
			await fireEvent.drop(to, { dataTransfer });
		};
		await drop('Work', 0.95);
		await expect(canvas.queryByRole('separator')).toBeNull();
		// at the right edge, still below: no columns here
		await drop('Notes', 0.95);
		await waitFor(() => expect(canvas.getByRole('separator')).toBeVisible());
		const work = canvas.getByRole('tabpanel', { name: 'Work' }).getBoundingClientRect();
		const notes = canvas.getByRole('tabpanel', { name: 'Notes' }).getBoundingClientRect();
		await expect(notes.top).toBeGreaterThan(work.top);
		await expect(notes.left).toBe(work.left);
	}}
>
	<div class="flex h-96 w-80 bg-frame p-2">
		<Panes
			quiet
			layout={docked}
			onchange={(next) => (docked = next)}
			splits="rows"
			movable={(id) => id !== 'Work'}
			closable={(id) => id !== 'Work'}
			{tab}
			{window}
		/>
	</div>
</Story>

<Story name="Split" asChild>
	<div class="flex h-80 bg-frame p-2">
		<Panes
			layout={halves}
			onchange={(next) => (halves = next)}
			{tab}
			{window}
			newTab={() => `Tab ${++count}`}
		>
			{#snippet footer(group)}
				<div class="p-2 text-xs text-muted">
					{group.tabs.length}
					{group.tabs.length === 1 ? 'tab' : 'tabs'}
				</div>
			{/snippet}
		</Panes>
	</div>
</Story>

<!-- Short of room, the tabs beside the current one give way first: their labels end in an ellipsis. -->
<Story
	name="Narrow"
	asChild
	play={async ({ canvas }) => {
		const bar = canvas.getByRole('tablist');
		await expect(bar.scrollWidth).toBeLessThanOrEqual(bar.clientWidth);
		const current = canvas.getByRole('tab', { name: '#651' });
		await expect(current.scrollWidth).toBeLessThanOrEqual(current.clientWidth);
	}}
>
	<div class="flex h-48 w-64 bg-frame p-2">
		<Panes
			quiet
			layout={narrow}
			onchange={(next) => (narrow = next)}
			{tab}
			{window}
			splits={false}
			fold={{ folded, toggle: () => (folded = !folded) }}
		/>
	</div>
</Story>

<!-- More tabs than fit even then: they scroll, and the + beside them stays clear of them. -->
<Story
	name="Many tabs"
	asChild
	play={async ({ canvas }) => {
		const bar = canvas.getByRole('tablist');
		await expect(bar.scrollWidth).toBeGreaterThan(bar.clientWidth);
		const plus = canvas.getByRole('button', { name: 'New window' }).getBoundingClientRect();
		await expect(bar.getBoundingClientRect().right).toBeLessThanOrEqual(plus.left);
	}}
>
	<div class="flex h-48 w-96 bg-frame p-2">
		<Panes
			layout={crowded}
			onchange={(next) => (crowded = next)}
			closable={() => true}
			{tab}
			{window}
			newTab={() => `Tab ${++count}`}
		/>
	</div>
</Story>

<Story
	name="Foldable pane"
	asChild
	play={async ({ canvas, userEvent }) => {
		await userEvent.click(canvas.getByRole('button', { name: 'Fold' }));
		await expect(canvas.getByRole('button', { name: 'Unfold' })).toHaveAttribute(
			'aria-expanded',
			'false'
		);
		await userEvent.click(canvas.getByRole('tab', { selected: true }));
		await expect(canvas.getByRole('button', { name: 'Fold' })).toHaveAttribute(
			'aria-expanded',
			'true'
		);
	}}
>
	<div class={['flex bg-frame p-2', !folded && 'h-48']}>
		<Panes
			quiet
			layout={side}
			onchange={(next) => (side = next)}
			{tab}
			{window}
			splits={false}
			fold={{ folded, toggle: () => (folded = !folded) }}
		/>
	</div>
</Story>

<Story
	name="With an open scratchpad"
	asChild
	play={async ({ canvas, userEvent }) => {
		const button = canvas.getByRole('button', { name: 'Open scratchpad' });
		const tab = canvas.getByRole('tab', { name: 'Scratchpad' });
		await expect(tab).toHaveAttribute('aria-selected', 'true');
		await expect(
			await canvas.findByRole('textbox', { name: 'Scratchpad' }, { timeout: 4000 })
		).toHaveTextContent('Check the preview');
		await expect(canvas.getByRole('tablist').getBoundingClientRect().right).toBeLessThanOrEqual(
			button.getBoundingClientRect().left
		);
		await userEvent.click(canvas.getByRole('tab', { name: 'Changes' }));
		await userEvent.click(button);
		await expect(tab).toHaveAttribute('aria-selected', 'true');
		await userEvent.click(
			within(tab.closest('[draggable]')!).getByRole('button', { name: 'Close' })
		);
		await waitFor(() => expect(tab).not.toBeInTheDocument());
		await userEvent.click(button);
		await expect(canvas.getByRole('tab', { name: 'Scratchpad' })).toHaveAttribute(
			'aria-selected',
			'true'
		);
	}}
>
	<div class="flex h-48 bg-frame p-2">
		<Panes
			quiet
			layout={notes}
			onchange={(next) => (notes = next)}
			closable={(id) => id === 'Scratchpad'}
			{tab}
			splits={false}
		>
			{#snippet window(id: string)}
				{#if id === 'Scratchpad'}
					<Scratchpad text={notesText} onsave={async () => {}} />
				{:else}
					<div class="grid flex-1 place-items-center text-muted">{id}</div>
				{/if}
			{/snippet}
			{#snippet actions()}
				<Button
					variant="ghost"
					size="sm"
					icon="icon-[lucide--notebook-pen]"
					label="Open scratchpad"
					onclick={() => (notes = open(notes, 'Scratchpad'))}
				/>
			{/snippet}
		</Panes>
	</div>
</Story>

<!-- What can be done with the window shown: here, wrapping a file's long lines. -->
<Story
	name="With window tools"
	asChild
	play={async ({ canvas, userEvent }) => {
		await expect(canvas.queryByRole('button', { name: 'Wrap lines' })).toBeNull();
		await userEvent.click(canvas.getByRole('tab', { name: 'notes.md' }));
		await userEvent.click(canvas.getByRole('button', { name: 'Wrap lines', pressed: false }));
		await expect(canvas.getByRole('button', { name: 'Wrap lines', pressed: true })).toBeVisible();
	}}
>
	<div class="flex h-48 bg-frame p-2">
		<Panes quiet layout={files} onchange={(next) => (files = next)} {tab} {window} splits={false}>
			{#snippet tools({ active }: Group)}
				{#if active?.endsWith('.md')}
					<Button
						variant="ghost"
						size="sm"
						icon="icon-[lucide--wrap-text]"
						label="Wrap lines"
						aria-pressed={wrap}
						onclick={() => (wrap = !wrap)}
					/>
				{/if}
			{/snippet}
		</Panes>
	</div>
</Story>

<Story
	name="With task controls"
	asChild
	play={async ({ canvas, userEvent }) => {
		await userEvent.click(canvas.getByRole('tab', { name: 'Terminal' }));
		const run = canvas.getByRole('button', { name: 'Run Preview' });
		const terminal = canvas.getByRole('button', { name: 'New terminal' });
		await userEvent.click(run);
		const stop = canvas.getByRole('button', { name: 'Stop all' });
		await expect(canvas.getByRole('tablist').getBoundingClientRect().right).toBeLessThanOrEqual(
			run.getBoundingClientRect().left
		);
		await expect(run.getBoundingClientRect().right).toBeLessThanOrEqual(
			stop.getBoundingClientRect().left
		);
		await expect(stop.getBoundingClientRect().right).toBeLessThanOrEqual(
			terminal.getBoundingClientRect().left
		);
		await userEvent.click(stop);
		await expect(canvas.queryByRole('button', { name: 'Stop all' })).toBeNull();
		await expect(canvas.getByRole('tab', { name: 'Terminal' })).toHaveAttribute(
			'aria-selected',
			'true'
		);
	}}
>
	<div class="flex h-48 bg-frame p-2">
		<Panes
			quiet
			layout={dock}
			onchange={(next) => (dock = next)}
			{tab}
			{window}
			splits={false}
			newTab={() => `Terminal ${++count}`}
			newLabel="New terminal"
			newIcon="icon-[lucide--square-terminal]"
		>
			{#snippet tools({ tabs }: Group)}
				{#if tabs.includes('Tasks')}
					<RunTools
						{tasks}
						stateOf={() => (previewRunning ? 'running' : 'stopped')}
						runDefault={() => (previewRunning = true)}
						stop={() => (previewRunning = false)}
					/>
				{/if}
			{/snippet}
		</Panes>
	</div>
</Story>

<Story
	name="Empty"
	asChild
	globals={{ theme: 'dark' }}
	play={async ({ canvas, userEvent }) => {
		await userEvent.click(canvas.getByRole('button', { name: 'Ask agent to set up tasks' }));
		await expect(ask).toHaveBeenCalledWith(expect.stringContaining('.geordi.yml'));
	}}
>
	<div class="flex h-48 w-120 bg-frame p-2">
		<Panes
			quiet
			layout={nothing}
			onchange={(next) => (nothing = next)}
			{tab}
			{window}
			newTab={() => `Tab ${++count}`}
			newLabel="New terminal"
			newIcon="icon-[lucide--square-terminal]"
		>
			{#snippet empty()}<TaskHint {ask} />{/snippet}
		</Panes>
	</div>
</Story>

<Story
	name="Promote a tab"
	asChild
	play={async ({ canvas, userEvent }) => {
		const [mainBar, sideBar] = canvas.getAllByRole('tablist').map((bar) => within(bar));
		const files = sideBar.getByRole('tab', { name: 'Files' });
		await userEvent.click(files);
		await expect(files).toHaveAttribute('aria-selected', 'true');
		await userEvent.dblClick(files);
		await expect(mainBar.getByRole('tab', { name: 'Files' })).toHaveAttribute(
			'aria-selected',
			'true'
		);
		await expect(sideBar.getByRole('tab', { name: 'Changes' })).toHaveAttribute(
			'aria-selected',
			'true'
		);
	}}
>
	<div class="flex h-80 gap-2">
		<Panes layout={main} onchange={(next) => (main = next)} {tab} {window} />
		<Panes
			layout={side}
			onchange={(next) => (side = next)}
			{tab}
			{window}
			ondoubleclick={(id) => {
				main = open(main, id);
				side = close(side, id);
			}}
		/>
	</div>
</Story>
