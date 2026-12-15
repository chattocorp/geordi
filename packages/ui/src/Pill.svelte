<script lang="ts">
	import Button from './Button.svelte';
	import type { Pill } from './pills.ts';
	let {
		kind,
		text,
		edit,
		selected = false
	}: {
		kind: Pill['kind'];
		text: string;
		edit?: (value: string) => void;
		selected?: boolean;
	} = $props();
	const icons = {
		file: 'icon-[lucide--file]',
		folder: 'icon-[lucide--folder]',
		text: 'icon-[lucide--clipboard]',
		skill: 'icon-[lucide--zap]'
	};
	const lines = $derived(text.split('\n').length);
	const label = $derived(
		kind === 'text'
			? `Pasted ${lines} ${lines === 1 ? 'line' : 'lines'}`
			: kind === 'skill'
				? text
				: text
						.replace(/^@|^@?"|"$/g, '')
						.replace(/\/$/, '')
						.split('/')
						.pop() || text
	);
	let dialog: HTMLDialogElement;
	let draft = $state('');
	let open = $state(false);
	function show() {
		draft = text;
		open = true;
		dialog.showModal();
	}
</script>

<button
	type="button"
	class={[
		'inline-flex max-w-full items-center gap-1 rounded-full px-2 align-middle text-xs font-medium',
		selected ? 'item-picked' : 'bg-sunken text-ink hover:bg-hover'
	]}
	title={kind === 'text' ? label : text}
	onclick={show}
>
	<span class={[icons[kind], 'size-3.5 shrink-0 text-muted']}></span><span
		class={['truncate', kind !== 'text' && 'code-dense']}
	>
		{label}
	</span>
</button>
<dialog
	bind:this={dialog}
	aria-label={label}
	onclose={() => (open = false)}
	class="m-auto w-5/6 max-w-2xl card-float p-4 text-ink backdrop:bg-ink/20"
>
	{#if open}
		<h3 class="mb-3 heading wrap-anywhere">{label}</h3>
		{#if edit && kind === 'text'}
			<textarea class="h-80 w-full input code" aria-label="Pasted text" bind:value={draft}
			></textarea>
		{:else}
			<pre class="max-h-80 overflow-auto code wrap-anywhere whitespace-pre-wrap">{text}</pre>
		{/if}
		<div class="mt-4 flex justify-end gap-2">
			<Button onclick={() => dialog.close()}>{edit && kind === 'text' ? 'Cancel' : 'Close'}</Button>
			{#if edit && kind === 'text'}<Button
					variant="primary"
					onclick={() => {
						dialog.close();
						edit?.(draft);
					}}
				>
					Apply
				</Button>{/if}
		</div>
	{/if}
</dialog>
