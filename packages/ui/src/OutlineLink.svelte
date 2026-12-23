<script lang="ts">
	import OutlineItem from './OutlineItem.svelte';
	import { useOutline } from './outline.ts';
	let {
		target,
		reveal,
		label,
		class: extra
	}: { target: string; reveal: string[]; label: string; class?: string } = $props();
	const outline = useOutline();
</script>

<OutlineItem
	{label}
	class={extra}
	href={'#' + outline.nodeId(target)}
	title={'Jump to ' + label}
	onclick={(event) => {
		event.preventDefault();
		void outline.jump(target, reveal);
	}}
>
	{#snippet icon()}<span class="icon-[lucide--corner-down-right] size-4"></span>{/snippet}
</OutlineItem>
