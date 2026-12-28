<script lang="ts">
	import Button from '@geordi/ui/Button.svelte';
	/** `href`: where the diff has an address, to open it in a window of its own. */
	let { open, href }: { open: () => void; href?: string } = $props();
</script>

<Button
	variant="secondary"
	size="xs"
	aria-label="Review changes"
	label="Open combined diff"
	{href}
	onclick={(event) => {
		if (href && (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button))
			return;
		event.preventDefault();
		open();
	}}
>
	Review
</Button>
