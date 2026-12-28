<script lang="ts">
	import Button from '@geordi/ui/Button.svelte';
	import Markdown from '../Markdown.svelte';

	/**
	 * A comment on lines of a diff (FDR-023), under the last of them: being written, or
	 * written and waiting to be sent with the next message.
	 */
	let {
		body = '',
		editing = false,
		changed = false,
		onsave,
		oncancel,
		onedit,
		onremove,
		shown = false,
		onshown
	}: {
		body?: string;
		editing?: boolean;
		/** The lines it is about are not what they were when it was written. */
		changed?: boolean;
		onsave: (body: string) => void;
		oncancel: () => void;
		onedit?: () => void;
		onremove?: () => void;
		/** Bring it into view: it was asked for elsewhere. Then `onshown` is called. */
		shown?: boolean;
		onshown?: () => void;
	} = $props();

	const show = (node: HTMLElement) => {
		if (!shown) return;
		node.scrollIntoView({ block: 'center' });
		onshown?.();
	};

	let text = $state('');
	$effect.pre(() => {
		if (editing) text = body;
	});

	const save = () => {
		if (text.trim()) onsave(text.trim());
	};
	function keys(event: KeyboardEvent) {
		if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
			event.preventDefault();
			save();
		} else if (event.key === 'Escape') {
			event.preventDefault();
			oncancel();
		}
	}
	const focus = (node: HTMLTextAreaElement) => {
		// The diff viewer moves annotations out of a hidden container. Wait for layout
		// in the visible slot before focusing the editor.
		const observer = new ResizeObserver(() => {
			if (!node.checkVisibility()) return;
			observer.disconnect();
			node.focus({ preventScroll: true });
			node.setSelectionRange(node.value.length, node.value.length);
		});
		observer.observe(node);
		return () => observer.disconnect();
	};
</script>

<div class="px-3 py-2 font-sans" {@attach show}>
	<div class="max-w-prose card p-3">
		{#if editing}
			<textarea
				class="field-sizing-content min-h-16 w-full resize-none bg-transparent text-sm outline-none placeholder:text-faint"
				placeholder="Comment on these lines"
				aria-label="Comment"
				bind:value={text}
				onkeydown={keys}
				{@attach focus}></textarea>
			<div class="mt-2 flex justify-end gap-2">
				<Button variant="ghost" onclick={oncancel}>Cancel</Button>
				<Button variant="primary" disabled={!text.trim()} onclick={save}>
					{body ? 'Save' : 'Add comment'}
				</Button>
			</div>
		{:else}
			<div class="flex items-start gap-2">
				<div class="min-w-0 flex-1 text-sm">
					<Markdown text={body} />
					{#if changed}<p class="mt-1 text-sm text-muted">The lines have changed.</p>{/if}
				</div>
				<div class="-mt-1 -mr-1 tools shrink-0">
					<span class="mr-1 self-center text-xs text-muted">Draft</span>
					<Button
						size="sm"
						variant="ghost"
						icon="icon-[lucide--pencil]"
						label="Edit"
						onclick={onedit}
					/>
					<Button
						size="sm"
						variant="ghost"
						icon="icon-[lucide--trash-2]"
						label="Remove"
						onclick={onremove}
					/>
				</div>
			</div>
		{/if}
	</div>
</div>
