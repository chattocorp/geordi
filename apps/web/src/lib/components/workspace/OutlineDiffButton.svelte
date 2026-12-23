<script lang="ts">
	import Button from '@geordi/ui/Button.svelte';
	let { open }: { open: () => void } = $props();
</script>

<Button
	variant="ghost"
	size="sm"
	icon="icon-[lucide--git-compare]"
	label="Open combined diff"
	onclick={(event) => {
		event.preventDefault();
		open();
	}}
/>
