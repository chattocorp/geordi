<script lang="ts">
	import Button from './Button.svelte';
	import { conversationLabel, type Pill } from './pills.ts';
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
		file: 'icon-[lucide--file-text]',
		folder: 'icon-[lucide--folder]',
		text: 'icon-[lucide--text-quote]',
		skill: 'icon-[lucide--zap]',
		conversation: 'icon-[lucide--messages-square]'
	};
	const lines = $derived(text.split('\n').length);
	const conversation = $derived(kind === 'conversation' ? conversationLabel(text) : undefined);
	const label = $derived(
		kind === 'conversation'
			? (conversation?.title ?? 'Conversation')
			: kind === 'text'
				? `Pasted ${lines.toLocaleString('en-US')} ${lines === 1 ? 'line' : 'lines'}`
				: kind === 'skill'
					? text
					: text
							.replace(/^@?"|^@|"$/g, '')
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

<!-- Keep the gap between the button and dialog out of pre-wrapped text. -->
<span class="inline-flex max-w-full align-baseline">
	<button
		type="button"
		class={[
			'pill inline-flex max-w-full items-baseline gap-1 rounded-control px-1.5 text-sm',
			selected && 'ring-2 ring-accent'
		]}
		data-kind={kind}
		title={kind === 'conversation' || kind === 'text' ? label : text}
		onclick={show}
	>
		<span class={[icons[kind], 'size-4 shrink-0 self-center']}></span><span
			class={[
				'truncate',
				kind === 'conversation' && 'max-w-48',
				kind !== 'text' && kind !== 'conversation' && 'font-mono'
			]}
		>
			{label}
		</span>
		{#if conversation}<span class="shrink-0 whitespace-nowrap">· {conversation.count}</span>{/if}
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
				<Button onclick={() => dialog.close()}>
					{edit && kind === 'text' ? 'Cancel' : 'Close'}
				</Button>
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
</span>

<style>
	.pill {
		--fill: var(--tint-0);
		color: var(--tint-0-ink);
		background: color-mix(in srgb, var(--fill) 58%, transparent);
	}
	.pill[data-kind='skill'] {
		--fill: var(--tint-2);
		color: var(--tint-2-ink);
	}
	.pill[data-kind='text'] {
		--fill: var(--tint-1);
		color: var(--tint-1-ink);
	}
	.pill[data-kind='conversation'] {
		--fill: var(--tint-4);
		color: var(--tint-4-ink);
	}
	.pill:hover {
		box-shadow: inset 0 0 0 1lh var(--color-hover);
	}
</style>
