import { expect, onTestFinished, test } from 'vitest';
import { userEvent } from 'vitest/browser';
import { OutlineField } from './outline-field.ts';
import { plainTitle, renderDescription, renderTitle } from './outline-text.ts';

function field(kind: 'title' | 'description', text = '') {
	const field = new OutlineField(kind, {
		text,
		label: 'Text',
		class: '',
		busy: () => false,
		onkeydown: () => {}
	});
	document.body.append(field.element);
	onTestFinished(() => {
		field.destroy();
		field.element.remove();
	});
	return field;
}
/** The Markdown after an edit that changes nothing but has it written anew. */
async function rewritten(kind: 'title' | 'description', text: string) {
	const edited = field(kind, text);
	expect(edited.text).toBe(text);
	edited.focus('end');
	await userEvent.keyboard('!');
	return edited.text;
}

test.each([
	'Fix snake_case_name in README.md',
	'Keep x < y && z > w &amp; <div>',
	'1. Not a list',
	'# Not a heading',
	'- Not a bullet',
	'Make it **bold**, *slanted*, ~~gone~~ or `a_b` now',
	'Read [the docs](https://example.com/a_b_c) first'
])('keeps a title as it was written: %s', async (text) => {
	expect(await rewritten('title', text)).toBe(text + '!');
});

test.each([
	'One\nTwo\n\nThree',
	'Steps\n\n- a\n- b\n  - c\n\nDone',
	'1. a\n2. b',
	'\\- a dash',
	'One\n\\- a dash',
	'- `x`\n\n```ts\nconst a = 1 < 2;\n\nb_c_d\n```\n\nEnd'
])('keeps a description as it was written: %j', async (text) => {
	expect(await rewritten('description', text)).toBe(text + '!');
});

test('writes typed characters as text and typed Markdown as formatting', async () => {
	const title = field('title');
	title.focus('end');
	await userEvent.keyboard('**bold** 2 * 3 see https://example.com/_a_b');
	expect(renderTitle(title.text)).toBe(
		'<strong>bold</strong> 2 * 3 see <a href="https://example.com/_a_b" target="_blank" rel="noreferrer">https://example.com/_a_b</a>'
	);
	const notes = field('description');
	notes.focus('end');
	await userEvent.keyboard('- one{Enter}two');
	expect(notes.text).toBe('- one\n- two');
});

test('selects everything, but only places the caret in an empty field', async () => {
	const selected = () => getSelection()!.isCollapsed === false;
	for (const kind of ['title', 'description'] as const) {
		const empty = field(kind);
		empty.focus('all');
		expect(selected()).toBe(false);
		await userEvent.keyboard('{ControlOrMeta>}a{/ControlOrMeta}');
		expect(selected()).toBe(false);
		await userEvent.keyboard('Hi');
		expect(empty.text).toBe('Hi');
		empty.focus('all');
		expect(selected()).toBe(true);
	}
});

test.each(['- ', '``` ', '{Enter}{Enter}'])(
	'replaces all of a description without text: %j',
	async (keys) => {
		const notes = field('description');
		notes.focus('end');
		await userEvent.keyboard(keys);
		expect(notes.element.querySelector('li, pre, p + p')).not.toBeNull();
		await userEvent.keyboard('{ControlOrMeta>}a{/ControlOrMeta}Hi');
		expect(notes.element.querySelector('li, pre, p + p')).toBeNull();
		expect(notes.text).toBe('Hi');
	}
);

test('pastes several lines into a title as one', () => {
	const title = field('title', 'Try');
	title.focus('end');
	const clipboardData = new DataTransfer();
	clipboardData.setData('text/plain', ' **this**\nand that\n');
	clipboardData.setData('text/html', '<h1>this</h1><p>and that</p>');
	title.element.dispatchEvent(
		new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true })
	);
	expect(title.text).toBe('Try**this** and that');
});

test('shows nothing from the web and links only to it', () => {
	expect(renderDescription('![x](https://example.com/a.png) <img src=x>')).not.toContain('<img');
	expect(renderTitle('[x](javascript:alert(1))')).not.toContain('<a');
	expect(plainTitle('**Fix** `a_b` in [docs](https://example.com)')).toBe('Fix a_b in docs');
});
