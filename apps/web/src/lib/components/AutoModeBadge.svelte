<script lang="ts">
	import Badge from '@geordi/ui/Badge.svelte';

	let { label }: { label?: string } = $props();
</script>

<Badge tone="accent" title={label}>
	<span
		role={label ? 'img' : undefined}
		aria-label={label}
		aria-hidden={!label}
		class="grid h-5 place-items-center"
	>
		<span class="icon-[heroicons--play-solid] size-3.5"></span>
	</span>
</Badge>
