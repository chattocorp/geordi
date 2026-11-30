<script lang="ts">
	import Button from '@geordi/ui/Button.svelte';

	/**
	 * A row of the outline that is an item without a workspace (FDR-019): its text is what is
	 * read and edited, in place, like a line in any outliner. It is a folder, and its sign
	 * says so. What is under it folds from that sign, which turns into a chevron on hover. An archived workspace's item (`href`) is a done line that
	 * leads to its conversation, and is not edited here.
	 */

	let {
		id,
		text,
		href,
		fold,
		highlighted = false,
		dragging = false,
		onsave,
		onzoom,
		onkeydown
	}: {
		id: string;
		text: string;
		href?: string;
		/** What is folded under it: folded, how many there are is said after its text. */
		fold?: { folded: boolean; count: number; toggle(): void };
		highlighted?: boolean;
		dragging?: boolean;
		/** Called with its text when the line is left, where it changed. */
		onsave?: (text: string) => void;
		/** Zooms into it: its magnifying glass, which shows while the row is pointed at. */
		onzoom?: () => void;
		onkeydown?: (event: KeyboardEvent & { currentTarget: HTMLTextAreaElement }) => void;
	} = $props();
</script>

<div
	class={[
		'group relative item gap-1 px-1 text-base',
		dragging && 'opacity-60',
		highlighted && 'bg-hover text-ink',
		href && 'text-faint'
	]}
>
	<!-- a long line wraps: what is beside it stays level with its first line -->
	<!-- with what is under it, the sign folds it: a chevron while the row is hovered -->
	{#snippet sign()}
		<span
			aria-hidden="true"
			class={[
				'col-start-1 row-start-1 size-4 text-faint',
				href ? 'icon-[lucide--circle-check]' : 'icon-[lucide--folder]',
				fold && 'reveal:opacity-0'
			]}
		></span>
	{/snippet}
	{#if fold}
		{@const label = `${fold.folded ? 'Expand' : 'Collapse'} ${text || 'item'}`}
		<button
			type="button"
			class="mt-1 grid size-6 shrink-0 place-items-center self-start rounded-control text-muted hover:text-ink"
			aria-label={label}
			aria-expanded={!fold.folded}
			title={label}
			draggable="false"
			onclick={fold.toggle}
		>
			{@render sign()}
			<span
				aria-hidden="true"
				class={[
					'col-start-1 row-start-1 icon-[lucide--chevron-right] size-4 opacity-0 transition-transform motion-reduce:transition-none reveal:opacity-100',
					!fold.folded && 'rotate-90'
				]}
			></span>
		</button>
	{:else}
		<span class="mt-1 grid size-6 shrink-0 place-items-center self-start">{@render sign()}</span>
	{/if}
	{#if href}
		<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- callers pass a resolved URL -->
		<a {href} class="min-w-0 truncate py-1 line-through" draggable="false">{text}</a>
	{:else}
		<!-- one line of text, cut short where it is too long -->
		<textarea
			rows="1"
			class="field-sizing-content min-w-0 resize-none truncate bg-transparent py-1 outline-none placeholder:text-faint"
			value={text}
			placeholder="Write something"
			aria-label={text || 'New folder'}
			data-item-input={id}
			draggable="false"
			oninput={(event) => {
				// a line has no breaks: pasted ones become spaces
				const input = event.currentTarget;
				if (input.value.includes('\n')) input.value = input.value.replace(/\s*\n\s*/g, ' ');
			}}
			onblur={(event) => {
				// a line cut short was scrolled along while typing: back to its start
				event.currentTarget.scrollLeft = 0;
				if (event.currentTarget.value !== text) onsave?.(event.currentTarget.value);
			}}
			{onkeydown}></textarea>
	{/if}
	{#if fold?.folded}
		<!-- how many are folded away under it, right after its text -->
		<span aria-hidden="true" class="shrink-0 self-start py-1 pl-1 text-faint tabular-nums">
			{fold.count}
		</span>
	{/if}
	{#if onzoom && !href}
		<Button
			variant="ghost"
			size="sm"
			icon="icon-[lucide--zoom-in]"
			class="invisible mt-1 ml-auto self-start reveal:visible"
			label={`Zoom into ${text || 'this folder'}`}
			draggable="false"
			onclick={onzoom}
		/>
	{/if}
</div>
