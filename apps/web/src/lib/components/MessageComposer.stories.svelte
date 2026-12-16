<script module lang="ts">
	import { defineMeta } from '@storybook/addon-svelte-csf';
	import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
	import ComposerButton from '@geordi/ui/ComposerButton.svelte';
	import MessageComposer from './MessageComposer.svelte';

	const { Story } = defineMeta({ title: 'Workspace/MessageComposer', component: MessageComposer });
	const form = { onsubmit: fn((event: SubmitEvent) => event.preventDefault()) };

	async function exercise({ canvasElement }: { canvasElement: HTMLElement }) {
		const canvas = within(canvasElement);
		const original = window.fetch;
		let uploads = 0;
		let fail = false;
		window.fetch = async (input, init) => {
			if (input !== '/images') return original(input, init);
			uploads++;
			return fail ? new Response('', { status: 500 }) : Response.json({ id: `image-${uploads}` });
		};
		try {
			const textarea = canvas.getByRole('textbox');
			form.onsubmit.mockClear();
			await userEvent.type(textarea, '  {Enter}');
			await userEvent.click(canvas.getByRole('button', { name: 'Send' }));
			expect(form.onsubmit).not.toHaveBeenCalled();
			await userEvent.clear(textarea);
			const file = new File(['png'], 'screen.png', { type: 'image/png' });
			const clipboard = new DataTransfer();
			clipboard.items.add(file);
			textarea.dispatchEvent(
				new ClipboardEvent('paste', { clipboardData: clipboard, bubbles: true, cancelable: true })
			);
			await canvas.findByRole('img', { name: 'Attached image 1' });
			const element = canvasElement.querySelector('form')!;
			expect(new FormData(element).get('images')).toBe('["image-1"]');
			await userEvent.click(canvas.getByRole('button', { name: 'Send' }));
			expect(form.onsubmit).toHaveBeenCalledTimes(1);
			// A failed submission leaves the images in place.
			expect(new FormData(element).get('images')).toBe('["image-1"]');
			await userEvent.click(canvas.getByRole('button', { name: 'Remove image 1' }));
			expect(new FormData(element).get('images')).toBe('[]');

			const dragged = new DataTransfer();
			dragged.items.add(file);
			const drag = (type: string) =>
				textarea.dispatchEvent(
					new DragEvent(type, { dataTransfer: dragged, bubbles: true, cancelable: true })
				);
			drag('dragenter');
			await waitFor(() => expect(element).toHaveAttribute('data-dropping'));
			drag('drop');
			await canvas.findByRole('img', { name: 'Attached image 1' });
			expect(element).not.toHaveAttribute('data-dropping');
			expect(new FormData(element).get('images')).toBe('["image-2"]');
			await userEvent.click(canvas.getByRole('button', { name: 'Remove image 1' }));

			drag('drop');
			await canvas.findByRole('img', { name: 'Attached image 1' });
			element.reset(); // successful remote forms reset the native form
			await waitFor(() => expect(new FormData(element).get('images')).toBe('[]'));

			fail = true;
			drag('drop');
			await canvas.findByRole('alert');
			expect(new FormData(element).get('images')).toBe('[]');
			fail = false;
			for (let i = 1; i < 5; i++) dragged.items.add(file);
			drag('drop');
			await waitFor(() =>
				expect(canvas.getByRole('alert')).toHaveTextContent('Add up to 4 images')
			);
			expect(uploads).toBe(4);
			element.reset();

			// In the app, other files are named by their path, typed where the cursor is.
			const desktop = window as { geordiDesktop?: { pathOf: (file: File) => string } };
			desktop.geordiDesktop = { pathOf: (dropped) => `/Users/me/${dropped.name}` };
			try {
				const other = new DataTransfer();
				other.items.add(new File(['notes'], 'notes.md', { type: 'text/markdown' }));
				other.items.add(new File(['plan'], 'my plan.txt', { type: 'text/plain' }));
				other.items.add(file);
				await userEvent.type(textarea, 'Read');
				textarea.dispatchEvent(
					new DragEvent('drop', { dataTransfer: other, bubbles: true, cancelable: true })
				);
				await canvas.findByRole('img', { name: 'Attached image 1' });
				expect(canvas.getByRole('button', { name: 'notes.md' })).toBeVisible();
				expect(element.querySelector('textarea')).toHaveValue(
					'Read /Users/me/notes.md "/Users/me/my plan.txt"'
				);
				element.reset();
			} finally {
				delete desktop.geordiDesktop;
			}
		} finally {
			window.fetch = original;
		}
	}
</script>

<Story name="Paste, drop, remove and retry" play={exercise} asChild>
	<div class="max-w-2xl">
		<MessageComposer imageField={{ name: 'images' }} {form} placeholder="Reply to the agent">
			{#snippet footer()}
				<ComposerButton
					type="submit"
					variant="primary"
					icon="icon-[lucide--arrow-up]"
					label="Send"
					class="ml-auto"
				/>
			{/snippet}
		</MessageComposer>
	</div>
</Story>
