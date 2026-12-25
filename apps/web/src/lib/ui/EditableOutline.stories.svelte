<script module lang="ts">
	import { defineMeta } from '@storybook/addon-svelte-csf';
	import { expect, waitFor, within } from 'storybook/test';
	import Outline from '@geordi/ui/Outline.svelte';
	import EditableOutline from './EditableOutline.svelte';

	import { applyOutline, type OutlineList, type SaveOutline } from '#lib/editable-outline.ts';
	const { Story } = defineMeta({ title: 'UI/Editable Outline', component: EditableOutline });
	const initial: OutlineList = {
		version: 0,
		items: [
			{ id: 'a', text: 'Research', checked: false, description: 'Interview users.\nShare notes.' },
			{ id: 'b', parentId: 'a', text: 'Schedule calls', checked: true },
			{ id: 'c', text: 'Prototype', checked: false }
		]
	};
	let list = $state.raw(initial);
	const save: SaveOutline = async (change) =>
		(list = applyOutline(
			list,
			change.kind === 'add' ? { ...change, id: crypto.randomUUID() } : change
		));
	let pending = Promise.withResolvers<void>();
	const delayedSave: SaveOutline = async (change) => {
		await pending.promise;
		return save(change);
	};
</script>

<Story
	name="Keyboard"
	asChild
	beforeEach={() => {
		list = initial;
	}}
	play={async ({ canvas, userEvent }) => {
		const button = (name: string) => canvas.getByRole('button', { name });
		const title = () => canvas.getByRole('textbox', { name: 'Edit step' }) as HTMLInputElement;
		const notes = () => canvas.getByRole('textbox', { name: 'Plan description' });
		await userEvent.click(button('Prototype'));
		await userEvent.keyboard('{End} draft{Alt>}{ArrowUp}{/Alt}');
		await expect(title()).toHaveValue('Prototype draft');
		await expect(title().selectionStart).toBe(15);
		await expect(list.items[0].id).toBe('c');
		await userEvent.keyboard('{Shift>}{Enter}{/Shift}Notes{Alt>}{ArrowDown}{/Alt}');
		await expect(notes()).toHaveFocus();
		await expect(notes()).toHaveValue('Notes');
		await expect(list.items[0].id).toBe('a');
		await userEvent.keyboard('{Escape}');
		await userEvent.click(button('Collapse Research'));
		await userEvent.click(button('Prototype'));
		await userEvent.keyboard('{End} sketch{Home}{ArrowRight}{ArrowRight}{ArrowUp}');
		await waitFor(() => expect(notes()).toHaveFocus());
		await expect(button('Prototype sketch')).toBeVisible();
		await userEvent.keyboard('{End}{ArrowRight}');
		await expect(title()).toHaveValue('Prototype sketch');
		await expect(title().selectionStart).toBe(0);
		await userEvent.keyboard('{Escape}');
		await userEvent.click(button('Expand Research'));
		await userEvent.click(button('Prototype sketch'));
		await userEvent.keyboard('{Home}{ArrowRight}{ArrowRight}{ArrowUp}');
		await expect(title()).toHaveValue('Schedule calls');
		await expect(title().selectionStart).toBe(2);
		await userEvent.keyboard('{ArrowDown}{Tab}');
		await waitFor(() => expect(title()).toHaveFocus());
		await expect(title().selectionStart).toBe(2);
		await userEvent.keyboard('{Shift>}{Tab}{/Shift}');
		await waitFor(() => expect(title()).toHaveFocus());
		await userEvent.keyboard('{Home}{ArrowLeft}');
		await expect(title()).toHaveValue('Schedule calls');
		await expect(title().selectionStart).toBe(14);
		await expect(title()).toHaveFocus();
		await userEvent.keyboard('{Enter}{ArrowDown}');
		await expect(title()).toHaveValue('Prototype sketch');
		await userEvent.keyboard('{Escape}');
		await userEvent.click(button('Research'));
		await userEvent.keyboard('{Enter}First child{Enter}{Enter}Next heading{Enter}{Escape}');
		await expect(list.items.find((item) => item.text === 'First child')?.parentId).toBe('a');
		await expect(list.items.find((item) => item.text === 'Next heading')?.parentId).toBeUndefined();
		await expect(button('Next heading')).toBeVisible();
		await userEvent.click(button('Add step'));
		await userEvent.keyboard(
			'Draft{Alt>}{ArrowUp}{/Alt}{Shift>}{Enter}{/Shift}Details{Shift>}{Enter}{/Shift}'
		);
		await expect(list.items.at(-2)).toMatchObject({ text: 'Draft', description: 'Details' });
		await userEvent.keyboard('{Escape}');
	}}
>
	<Outline class="max-w-md sheet-quiet p-2">
		<EditableOutline title="Plan" itemName="step" {list} {save} />
	</Outline>
</Story>

<Story
	name="Folded"
	asChild
	beforeEach={() => {
		list = initial;
	}}
	play={async ({ canvas, userEvent }) => {
		const button = (name: string) => canvas.getByRole('button', { name });
		await expect(button('Research')).not.toHaveTextContent('1');
		await userEvent.click(button('Collapse Research'));
		const count = within(button('Research')).getByText('1');
		await expect(count).toBeVisible();
		// The count is not part of the title: a click there edits at the title's end.
		const { left, top } = count.getBoundingClientRect();
		await userEvent.pointer({
			keys: '[MouseLeft]',
			target: count,
			coords: { clientX: left + 6, clientY: top + 16 }
		});
		const input = canvas.getByRole('textbox', { name: 'Edit step' }) as HTMLInputElement;
		await expect(input).toHaveValue('Research');
		await userEvent.keyboard('{Escape}');
		await userEvent.click(button('Plan'));
		await expect(button('Plan')).toHaveTextContent('2');
		await userEvent.click(button('Plan'));
		await expect(button('Research')).toHaveTextContent('1');
	}}
>
	<Outline class="max-w-md sheet-quiet p-2">
		<EditableOutline title="Plan" itemName="step" {list} {save} />
	</Outline>
</Story>

<Story
	name="Pending save"
	asChild
	beforeEach={() => {
		list = initial;
		pending = Promise.withResolvers<void>();
	}}
	play={async ({ canvas, userEvent }) => {
		await userEvent.click(canvas.getByRole('button', { name: 'Prototype' }));
		await userEvent.keyboard('{End} sketch');
		await userEvent.click(canvas.getByRole('button', { name: 'Research' }));
		await expect(list).toEqual(initial);
		pending.resolve();
		await waitFor(() =>
			expect(canvas.getByRole('textbox', { name: 'Edit step' })).toHaveValue('Research')
		);
		await expect(canvas.getByRole('textbox', { name: 'Edit step' })).toHaveFocus();
		await expect(canvas.getByRole('button', { name: 'Prototype sketch' })).toBeVisible();
	}}
>
	<Outline class="max-w-md sheet-quiet p-2">
		<EditableOutline title="Plan" itemName="step" {list} save={delayedSave} />
	</Outline>
</Story>

<Story
	name="Removed sibling"
	asChild
	beforeEach={() => {
		list = initial;
	}}
	play={async ({ canvas, userEvent }) => {
		await userEvent.click(canvas.getByRole('button', { name: 'Research' }));
		await userEvent.keyboard('{Enter}Confirm guests');
		const draft = canvas.getByRole('textbox', { name: 'New step' });
		await save({ kind: 'remove', id: 'b' });
		await waitFor(() => expect(canvas.queryByText('Schedule calls')).toBeNull());
		await expect(draft).toHaveFocus();
		await expect(draft).toHaveValue('Confirm guests');
		await userEvent.keyboard('{Control>}{Enter}{/Control}');
		await waitFor(() =>
			expect(list.items.at(-1)).toMatchObject({ text: 'Confirm guests', parentId: 'a' })
		);
	}}
>
	<Outline class="max-w-md sheet-quiet p-2">
		<EditableOutline title="Plan" itemName="step" {list} {save} />
	</Outline>
</Story>

<Story
	name="Edit in place"
	asChild
	beforeEach={() => {
		list = applyOutline(initial, {
			kind: 'edit',
			id: 'c',
			text: 'Prototype the invitation flow with every kind of guest account',
			previous: 'Prototype'
		});
	}}
	play={async ({ canvas, userEvent }) => {
		for (const { text } of [list.items[0], list.items[2]]) {
			const button = canvas.getByRole('button', { name: text });
			const title = within(button).getByText(text);
			await expect(getComputedStyle(title).cursor).toBe('text');
			const before = title.getBoundingClientRect();
			const { right } = button.getBoundingClientRect();
			const font = getComputedStyle(title);
			const [size, line] = [font.fontSize, font.lineHeight];
			await userEvent.pointer({
				keys: '[MouseLeft]',
				target: title,
				coords: { clientX: before.left + 30, clientY: before.top + 16 }
			});
			const input = canvas.getByRole('textbox', { name: 'Edit step' }) as HTMLInputElement;
			const after = input.getBoundingClientRect();
			const style = getComputedStyle(input);
			await expect([style.fontSize, style.lineHeight]).toEqual([size, line]);
			await expect([after.top, after.height]).toEqual([before.top, before.height]);
			await expect(after.left + parseFloat(style.paddingLeft)).toBe(before.left);
			await expect(Math.abs(after.right - right)).toBeLessThanOrEqual(1);
			await expect(input.scrollLeft).toBe(0);
			await userEvent.keyboard('{Escape}');
		}
	}}
>
	<Outline class="max-w-xs sheet-quiet p-2">
		<EditableOutline title="Plan" itemName="step" {list} {save} />
	</Outline>
</Story>
