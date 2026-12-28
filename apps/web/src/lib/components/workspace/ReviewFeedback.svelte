<script lang="ts">
	import Button from '@geordi/ui/Button.svelte';
	let {
		count,
		chatShown,
		composerBox,
		focus
	}: {
		count: number;
		chatShown: boolean;
		composerBox: HTMLDivElement;
		focus: () => void;
	} = $props();

	let open = $state(false);

	// Keep the same editor, selection and pending image uploads when chat is hidden.
	function borrowComposer(host: HTMLDivElement) {
		const box = composerBox;
		const home = box.parentNode!;
		host.append(box);
		focus();
		return () => {
			home.append(box);
		};
	}
</script>

<div class="flex shrink-0 items-center justify-between gap-2 px-4 py-2 text-xs text-muted">
	<span role="status" class="flex items-center gap-2">
		<span class="icon-[lucide--message-square-text] size-4 shrink-0"></span>
		{count}
		{count === 1 ? 'draft comment' : 'draft comments'}
	</span>
	{#if open && !chatShown}
		<Button
			size="sm"
			variant="ghost"
			icon="icon-[lucide--chevron-down]"
			onclick={() => (open = false)}
		>
			Hide composer
		</Button>
	{:else}
		<Button
			size="sm"
			icon="icon-[lucide--arrow-up-right]"
			onclick={() => (chatShown ? focus() : (open = true))}
		>
			Send feedback
		</Button>
	{/if}
</div>
{#if open && !chatShown}
	<div class="max-h-1/2 shrink-0 overflow-auto pt-2" {@attach borrowComposer}></div>
{/if}
