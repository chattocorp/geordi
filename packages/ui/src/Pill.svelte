<script lang="ts">
	import TeamAvatar from './TeamAvatar.svelte';
	import { readLink, referenceLook, type ReadPullTitles } from './references.ts';
	import MessageCopy from './MessageCopy.svelte';
	import Button from './Button.svelte';
	import { conversationLabel, requestPreview, type Pill } from './pills.ts';
	let {
		kind,
		text,
		edit,
		pulls,
		selected = false
	}: {
		kind: Pill['kind'];
		text: string;
		edit?: (value: string) => void;
		pulls?: ReadPullTitles;
		selected?: boolean;
	} = $props();
	const icons = {
		reference: 'icon-[lucide--link]',
		file: 'icon-[lucide--file-text]',
		folder: 'icon-[lucide--folder]',
		text: 'icon-[lucide--text-quote]',
		skill: 'icon-[lucide--zap]',
		conversation: 'icon-[lucide--messages-square]'
	};
	const reference = $derived(kind === 'reference' ? readLink(text) : undefined);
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
	let dialog = $state<HTMLDialogElement>()!;
	let draft = $state('');
	let open = $state(false);
	function show(event: MouseEvent) {
		if (conversation && requestPreview(event.currentTarget!, { ...conversation, text })) return;
		draft = text;
		open = true;
		dialog.showModal();
	}
</script>

<!-- Keep the gap between the button and dialog out of pre-wrapped text. -->
{#if reference}
	{@const look = referenceLook(reference.text, reference.href, reference.title, pulls?.())}
	<a
		href={reference.href}
		class={['reference-pill', look.tone, selected && 'ring-2 ring-accent']}
		title={look.title}
		target={reference.href.startsWith('/') ? undefined : '_blank'}
		rel="noreferrer"
	>
		{#if look.icon}<span class={['reference-icon', look.icon]} aria-hidden="true"
			></span>{:else}<span class="reference-icon">
				<TeamAvatar name={reference.text.slice(1)} inline />
			</span>{/if}{reference.text}
	</a>
{:else if kind === 'recipient'}
	<button
		type="button"
		class={['reference-pill tone-accent', selected && 'ring-2 ring-accent']}
		data-kind={kind}
		aria-label={'Remove ' + text}
		title={'Remove ' + text}
		onclick={() => edit?.('')}
	>
		<span class="reference-icon"><TeamAvatar name={text.slice(1)} inline /></span>{text}<span
			aria-hidden="true"
			class="ml-1 icon-[lucide--x] size-3 align-middle"
		></span>
	</button>
{:else}
	<span class="inline-flex max-w-full align-baseline">
		<button
			type="button"
			class={[
				'pill inline-flex max-w-full items-baseline gap-1 rounded-control px-1.5 text-sm',
				selected ? 'ring-2 ring-accent' : 'ring-1 ring-current/30 ring-inset'
			]}
			data-kind={kind}
			title={kind === 'conversation' || kind === 'text' ? label : text}
			onclick={show}
		>
			<span class={[icons[kind], 'pill-icon size-4 shrink-0 self-center']}></span><span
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
			class={[
				'm-auto card-float whitespace-normal text-ink backdrop:bg-ink/20',
				conversation
					? 'max-h-5/6 w-full max-w-3xl overflow-hidden p-0 text-left font-sans text-base font-normal wrap-anywhere open:flex open:flex-col'
					: 'w-5/6 max-w-2xl p-4'
			]}
		>
			{#if open && conversation}
				<header class="flex items-center gap-3 px-5 py-4">
					<span class="icon-[lucide--messages-square] size-5 shrink-0 text-muted"></span>
					<h3 class="min-w-0 truncate heading" title={label}>{label}</h3>
					<span class="shrink-0 text-sm text-muted">{conversation.count}</span>
					<div class="ml-auto tools">
						<MessageCopy {text} label="Copy conversation" />
						<Button
							variant="ghost"
							size="sm"
							icon="icon-[lucide--x]"
							label="Close"
							onclick={() => dialog.close()}
						/>
					</div>
				</header>
				<div
					class="mx-2 mb-2 flex min-h-0 flex-col gap-6 overflow-y-auto overscroll-contain rounded-card bg-bg p-5 select-text"
				>
					{#await import('./ConversationPreview.svelte')}
						<p class="text-muted">Loading conversation…</p>
					{:then preview}
						<preview.default {text} count={conversation.count} />
					{:catch}
						<pre class="code whitespace-pre-wrap">{text}</pre>
					{/await}
				</div>
			{:else if open}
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
{/if}

<style>
	.pill {
		--fill: var(--tint-0);
		--hue: var(--tint-0-ink);
		/* The icon carries the hue. The label moves towards ink, to stand out from the fill. */
		color: color-mix(in oklab, var(--hue) 45%, var(--ink));
		background: var(--fill);
	}
	.pill-icon {
		color: var(--hue);
	}
	.pill[data-kind='skill'] {
		--fill: var(--tint-2);
		--hue: var(--tint-2-ink);
	}
	.pill[data-kind='text'] {
		--fill: var(--tint-1);
		--hue: var(--tint-1-ink);
	}
	.pill[data-kind='conversation'] {
		--fill: var(--tint-4);
		--hue: var(--tint-4-ink);
	}
	.pill:hover {
		background-image: linear-gradient(var(--color-hover), var(--color-hover));
	}
</style>
