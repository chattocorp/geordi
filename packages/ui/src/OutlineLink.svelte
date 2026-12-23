<script lang="ts">
	import type { Snippet } from 'svelte';
	import { useOutline } from './outline.ts';
	let {
		target,
		reveal,
		label,
		icon,
		class: extra
	}: { target: string; reveal: string[]; label: string; icon?: Snippet; class?: string } = $props();
	const outline = useOutline();
</script>

<a
	class="item w-full gap-1 px-1 text-muted hover:text-ink"
	href={'#' + outline.nodeId(target)}
	title={'Jump to ' + label}
	onclick={(event) => {
		event.preventDefault();
		void outline.jump(target, reveal);
	}}
>
	<span class="mx-1 icon-[lucide--corner-down-right] size-4 shrink-0"></span>
	{@render icon?.()}
	<span class={['truncate', extra]}>{label}</span>
</a>
