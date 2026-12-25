import '../../routes/layout.css';
import { mount, unmount } from 'svelte';
import { beforeEach, expect, onTestFinished, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { applyOutline, type OutlineList, type SaveOutline } from '#lib/editable-outline.ts';
import EditableOutlineTest from './EditableOutlineTest.svelte';

const initial: OutlineList = {
	version: 0,
	items: [
		{ id: 'a', text: 'Research', checked: false, description: 'Interview users.\nShare notes.' },
		{ id: 'b', parentId: 'a', text: 'Schedule calls', checked: false },
		{ id: 'c', text: 'Prototype', checked: false }
	]
};
let list = $state.raw(initial);
const save: SaveOutline = async (change) =>
	(list = applyOutline(
		list,
		change.kind === 'add' ? { ...change, id: crypto.randomUUID() } : change
	));
beforeEach(() => {
	list = initial;
});
function open(saveList = save) {
	const app = mount(EditableOutlineTest, {
		target: document.body,
		props: {
			get list() {
				return list;
			},
			save: saveList
		}
	});
	onTestFinished(() => unmount(app));
}

const keys = (text: string) => userEvent.keyboard(text);
const row = (name: string) => page.getByRole('button', { name, exact: true });
const edited = (label = 'Edit step') => page.getByRole('textbox', { name: label });
const notes = () => edited('Plan description');
const item = (text: string) => list.items.find((item) => item.text === text);
const caret = () => document.getSelection()?.focusOffset;
/** Move the caret to an end of its line. Chromium on macOS ignores the first End or Home of a page. */
async function moveTo(end: 'forward' | 'backward') {
	document.getSelection()!.modify('move', end, 'lineboundary');
	await new Promise(requestAnimationFrame);
}
/** Click a character of the text where it is on the page. */
async function clickText(text: string, offset = 1) {
	const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
	for (let node = walk.nextNode(); node; node = walk.nextNode()) {
		const at = node.textContent!.indexOf(text);
		if (at < 0) continue;
		const range = document.createRange();
		range.setStart(node, at + offset);
		range.setEnd(node, at + offset + 1);
		const { left, top, height } = range.getBoundingClientRect();
		await userEvent.click(document.body, {
			position: {
				x: left + 1 - document.body.getBoundingClientRect().left,
				y: top + height / 2 - document.body.getBoundingClientRect().top
			},
			force: true
		});
		return { left, top };
	}
	throw new Error('No text ' + text);
}
/** Where text is painted. */
function textAt(text: string) {
	const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
	for (let node = walk.nextNode(); node; node = walk.nextNode()) {
		const at = node.textContent!.indexOf(text);
		if (at < 0) continue;
		const range = document.createRange();
		range.setStart(node, at);
		range.setEnd(node, at + text.length);
		const { left, top, width, height } = range.getBoundingClientRect();
		return [left, top, width, height].map((n) => Math.round(n * 10) / 10);
	}
}

test('formats a title and a description as you type', async () => {
	open();
	await clickText('Prototype');
	await expect.element(edited()).toHaveFocus();
	await moveTo('forward');
	await keys(' the **invite** flow{Shift>}{Enter}{/Shift}');
	await expect.element(notes()).toHaveFocus();
	await keys('- `one`{Enter}two{Control>}{Enter}{/Control}');
	await expect.poll(() => list.version).toBe(1);
	expect(list.items[2]).toMatchObject({
		text: 'Prototype the **invite** flow',
		description: '- `one`\n- two'
	});
	expect(document.querySelector('[data-text] strong')?.textContent).toBe('invite');
	expect(document.querySelectorAll('[data-text] li')).toHaveLength(2);
});

test('keeps formatted text where it is and puts the caret where you click', async () => {
	list = {
		version: 0,
		items: [
			{
				id: 'a',
				text: 'Try **every** `guest_kind` account in the whole long invitation flow',
				description:
					'First **line**\nsecond\n\n- a bullet\n- another\n\n```\ncode\n```\n\nLast words',
				checked: false
			}
		]
	};
	open();
	const parts = [
		'Try',
		'every',
		'guest_kind',
		'whole',
		'line',
		'second',
		'a bullet',
		'another',
		'code'
	];
	const all = [...parts, 'Last words'];
	await document.fonts.ready;
	const before = all.map(textAt);
	const width = document.querySelector('pre')!.offsetWidth;
	await clickText('every', 3);
	await expect.element(edited()).toHaveFocus();
	expect(caret()).toBe(3);
	expect(all.map(textAt)).toEqual(before);
	expect(edited().element().scrollLeft).toBe(0);
	expect(document.querySelector('pre')!.offsetWidth).toBe(width);
	await keys('{Escape}');
	await clickText('another', 4);
	await expect.element(notes()).toHaveFocus();
	expect(caret()).toBe(4);
	expect(all.map(textAt)).toEqual(before);
	await keys('{Escape}');
	expect(list.version).toBe(0);
});

test('counts the items under a folded row', async () => {
	open();
	const count = () => document.querySelector('[data-entry="a"] [data-row-count]');
	expect(count()).toBeNull();
	await userEvent.click(row('Collapse Research'));
	await expect.poll(() => count()?.textContent?.trim()).toBe('1');
	// It is not part of the title: a click there edits at the title's end.
	await userEvent.click(count()!);
	await expect.element(edited()).toHaveFocus();
	await expect.element(edited()).toHaveTextContent(/^Research$/);
	expect(caret()).toBe('Research'.length);
	await keys('{Escape}');
	await userEvent.click(row('Plan'));
	await expect.element(row('Plan')).toHaveTextContent(/^Plan 2$/);
});

test('opens links instead of editing', async () => {
	list = applyOutline(initial, {
		kind: 'edit',
		id: 'c',
		text: 'Read [the docs](https://example.com)'
	});
	open();
	const followed = vi.fn((event: Event) => event.preventDefault());
	document.addEventListener('click', followed, { once: true });
	await userEvent.click(page.getByRole('link', { name: 'the docs' }));
	expect(followed).toHaveBeenCalledOnce();
	await expect.element(edited()).not.toBeInTheDocument();
	await clickText('Read');
	await expect.element(edited()).toHaveFocus();
});

test('moves the caret between fields and rows', async () => {
	open();
	await clickText('Prototype', 2);
	await keys('{ArrowUp}');
	await expect.element(edited()).toHaveTextContent('Schedule calls');
	await moveTo('backward');
	await keys('{ArrowUp}');
	await expect.element(notes()).toHaveFocus();
	expect(document.getSelection()?.focusNode?.textContent).toBe('Share notes.');
	await keys('{ArrowUp}{ArrowUp}');
	await expect.element(edited()).toHaveFocus();
	await expect.element(edited()).toHaveTextContent('Research');
	await moveTo('forward');
	await keys('{ArrowRight}');
	await expect.element(notes()).toHaveFocus();
	expect(caret()).toBe(0);
	await keys('{ArrowLeft}');
	await expect.element(edited()).toHaveFocus();
	expect(caret()).toBe('Research'.length);
	expect(list.version).toBe(0);
});

test('keeps the text, caret and history of an item that moves', async () => {
	open();
	await clickText('Prototype');
	await moveTo('forward');
	await keys(' draft {Alt>}{ArrowUp}{/Alt}');
	await expect.poll(() => list.items[0].id).toBe('c');
	await expect.element(edited()).toHaveFocus();
	await keys('one{Alt>}{ArrowDown}{/Alt}');
	await expect.poll(() => list.items[0].id).toBe('a');
	await keys('{Tab}');
	await expect.poll(() => item('Prototype')?.parentId).toBe('a');
	await expect.element(edited()).toHaveFocus();
	await keys('!{Shift>}{Tab}{/Shift}');
	await expect.poll(() => item('Prototype')?.parentId).toBeUndefined();
	await expect.element(edited()).toHaveTextContent('Prototype draft one!');
	await keys('{Control>}{Enter}{/Control}');
	await expect.poll(() => item('Prototype draft one!')).toBeDefined();
});

test('adds items one after another', async () => {
	open();
	await clickText('Research');
	await keys('{Enter}');
	await expect.element(edited('New step')).toHaveFocus();
	await keys('First child{Enter}');
	await expect.element(edited('New step')).toHaveTextContent('');
	await expect.poll(() => item('First child')?.parentId).toBe('a');
	await keys('{Enter}Next heading{Enter}');
	await expect.poll(() => item('Next heading')).toBeDefined();
	expect(item('Next heading')?.parentId).toBeUndefined();
	await keys('{Escape}');
	await userEvent.click(row('Add step'));
	await keys('Draft{Alt>}{ArrowUp}{/Alt}{Shift>}{Enter}{/Shift}Details{Shift>}{Enter}{/Shift}');
	await expect
		.poll(() => list.items.at(-2))
		.toMatchObject({ text: 'Draft', description: 'Details' });
});

test('starts an empty list from its blank row', async () => {
	list = { version: 0, items: [] };
	open();
	const blank = page.getByPlaceholder('Enter an item here');
	const { x, y } = blank.element().getBoundingClientRect();
	await userEvent.click(blank);
	await expect.element(edited('New step')).toHaveFocus();
	const editor = edited('New step').element().getBoundingClientRect();
	expect([editor.x, editor.y]).toEqual([x, y]);
	await keys('{Escape}');
	await expect.element(blank).toBeVisible();
	await userEvent.click(blank);
	await keys('First{Shift>}{Enter}{/Shift}{Backspace}{Shift>}{Enter}{/Shift}');
	await expect.poll(() => list.items.map(({ text }) => text)).toEqual(['First']);
	expect(list.items[0].description).toBeUndefined();
});

test('waits for a save before it edits the next item', async () => {
	const pending = Promise.withResolvers<void>();
	open(async (change) => {
		await pending.promise;
		return save(change);
	});
	await clickText('Prototype');
	await moveTo('forward');
	await keys(' sketch');
	await clickText('Research');
	expect(list).toEqual(initial);
	await keys('ignored');
	pending.resolve();
	await expect.element(edited()).toHaveTextContent('Research');
	await expect.element(edited()).toHaveFocus();
	await expect.element(row('Prototype sketch')).toBeVisible();
});

test('keeps a new item when the sibling below it is removed', async () => {
	open();
	await clickText('Research');
	await keys('{Enter}Confirm guests');
	await save({ kind: 'remove', id: 'b' });
	await expect.element(row('Schedule calls')).not.toBeInTheDocument();
	await expect.element(edited('New step')).toHaveFocus();
	await keys('{Control>}{Enter}{/Control}');
	await expect
		.poll(() => list.items.at(-1))
		.toMatchObject({ text: 'Confirm guests', parentId: 'a' });
});

test('drags a row by its text', async () => {
	open();
	const text = (name: string) => page.getByText(name);
	await userEvent.dragAndDrop(text('Prototype'), text('Research'));
	await expect.poll(() => list.items[0].id).toBe('c');
	await userEvent.dragAndDrop(text('Prototype'), text('Share notes.'));
	await expect.poll(() => item('Prototype')?.parentId).toBe('a');
});
