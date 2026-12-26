import { expect, onTestFinished, test, vi } from 'vitest';
import { userEvent } from 'vitest/browser';
import { createMarkdownEditor } from './markdown-editor.ts';

function mount(value = '') {
	const parent = document.body.appendChild(document.createElement('div'));
	const onchange = vi.fn<(text: string) => void>();
	const editor = createMarkdownEditor(parent, { label: 'Notes', value, onchange });
	onTestFinished(() => {
		editor.destroy();
		parent.remove();
	});
	return { parent, editor, onchange };
}

test('loads agent edits silently and saves table cells as Markdown', async () => {
	const { parent, editor, onchange } = mount();

	editor.set('## Results\n\n- [ ] Check\n\n| Tool | Status |\n| --- | --- |\n| **Web** | OK |');
	expect(parent.querySelector('h2')?.textContent).toBe('Results');
	expect(onchange).not.toHaveBeenCalled();
	await userEvent.click(parent.querySelector('input')!);
	await userEvent.click(parent.querySelector('td:last-child')!);
	await userEvent.keyboard('{End}{Enter}Done');
	const saved = onchange.mock.lastCall![0];
	expect(saved).toContain('- [x] Check');
	expect(saved).toContain('**Web**');
	expect(saved).toContain('OK<br>Done');
	editor.set('');
	editor.set(saved);
	expect(parent.querySelector('td strong')?.textContent).toBe('Web');
	expect(parent.querySelector('td:last-child br')).not.toBeNull();
	expect(parent.querySelector('input')?.checked).toBe(true);
});

test('typing a Markdown task creates a checkbox', async () => {
	const { parent } = mount();
	await userEvent.click(parent.querySelector('[role=textbox]')!);
	await userEvent.keyboard('- [[ ] Write notes');
	expect(parent.querySelector('input')?.checked).toBe(false);
	expect(parent.textContent).toContain('Write notes');
});

test('pastes Markdown at the caret and imports tables', async () => {
	const { parent } = mount('Try');
	const textbox = parent.querySelector('[role=textbox]')!;
	await userEvent.click(textbox);
	await userEvent.keyboard('{End}');
	function paste(text: string) {
		const clipboardData = new DataTransfer();
		clipboardData.setData('text/plain', text);
		textbox.dispatchEvent(
			new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true })
		);
	}
	paste('**this**');
	expect(parent.querySelector('p')?.textContent).toBe('Trythis');
	expect(parent.querySelector('strong')?.textContent).toBe('this');
	await userEvent.keyboard('{Enter}');
	paste('| A | B |\n| --- | --- |\n| 1 | 2 |');
	expect(parent.querySelector('td')?.textContent).toBe('1');
});

test('keeps typing at the caret when an agent appends notes', async () => {
	const { parent, editor, onchange } = mount('One two');
	await userEvent.click(parent.querySelector('p')!);
	await userEvent.keyboard('{End}{ArrowLeft>4}');
	await expect.poll(() => document.getSelection()?.anchorOffset).toBe(3);
	editor.set('One two\n\nAgent notes');
	expect(onchange).not.toHaveBeenCalled();
	await userEvent.keyboard('!');
	expect(parent.querySelector('p')?.textContent).toBe('One! two');
});

test('keeps a selection when an agent inserts a heading above it', async () => {
	const { parent, editor } = mount('One two');
	await userEvent.click(parent.querySelector('p')!);
	await userEvent.keyboard('{End}{Shift>}{ArrowLeft>3}{/Shift}');
	editor.set('## Plan\n\nOne two');
	await userEvent.keyboard('three');
	expect(parent.querySelector('p')?.textContent).toBe('One three');
});

test('keeps a valid caret when the edited paragraph disappears', async () => {
	const { parent, editor, onchange } = mount('Start\n\nRemoved paragraph');
	await userEvent.click(parent.querySelector('p:last-child')!);
	editor.set('Start');
	expect(onchange).not.toHaveBeenCalled();
	await userEvent.keyboard('!');
	expect(parent.textContent).toBe('Start!');
});

test('keeps reference links through a save and reload', async () => {
	const { parent, editor, onchange } = mount(
		'Review [#9](https://example.com/pull/9 "Closed pull request · Change the name") in [$Room names](/workspaces/rooms).'
	);
	await userEvent.click(parent.querySelector('[role=textbox]')!);
	await userEvent.keyboard('{End} Done');
	const saved = onchange.mock.lastCall![0];
	expect(saved).toContain('](/workspaces/rooms)');
	expect(saved).toContain('](https://example.com/pull/9 "Closed pull request · Change the name")');
	editor.set('');
	editor.set(saved);
	expect(parent.querySelector('.reference-pill')?.classList.contains('tone-danger')).toBe(true);
	expect([...parent.querySelectorAll('.reference-pill')].map((node) => node.textContent)).toEqual([
		'#9',
		'$Room names'
	]);
});
