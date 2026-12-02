<script lang="ts">
	import Button from './Button.svelte';

	/**
	 * What the agent suggests saying next, over an empty reply box where its placeholder
	 * would be: clicked, it is sent as it is; its pen puts it in the box, to be edited first.
	 * The box beneath stays usable: only the words and the pen take the pointer.
	 */
	let {
		text,
		onsend,
		onedit,
		class: extra
	}: { text: string; onsend: () => void; onedit: () => void; class?: string } = $props();
</script>

<div
	role="group"
	aria-label="Suggested reply"
	class={[
		'pointer-events-none relative z-1 col-start-1 row-start-1 max-h-40 min-w-0 self-start overflow-y-auto overscroll-contain text-muted',
		extra
	]}
>
	<span
		role="button"
		tabindex="0"
		title="Send suggested reply"
		class="pointer-events-auto wrap-anywhere whitespace-pre-wrap hover:text-ink"
		onclick={onsend}
		onkeydown={(event) => {
			if (event.key === 'Enter' || event.key === ' ') {
				event.preventDefault();
				onsend();
			}
		}}
	>
		{text}
	</span><span class="whitespace-nowrap">
		&NoBreak;<span class="relative inline-block w-6 align-baseline" style="height: 1cap">
			<Button
				variant="ghost"
				icon="icon-[lucide--pencil]"
				label="Edit suggested reply"
				size="sm"
				class="pointer-events-auto absolute top-1/2 left-0 -translate-y-1/2 hover:bg-transparent!"
				onclick={onedit}
			/>
		</span>
	</span>
</div>
