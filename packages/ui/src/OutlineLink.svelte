<script lang="ts">
	import { useOutline } from './outline.ts';
	let {
		target,
		reveal,
		label,
		class: extra
	}: { target: string; reveal: string[]; label: string; class?: string } = $props();
	const outline = useOutline();
</script>

<a
	class="outline-row item w-full gap-1 px-1 text-muted hover:text-ink"
	href={'#' + outline.nodeId(target)}
	title={'Jump to ' + label}
	onclick={(event) => {
		event.preventDefault();
		void outline.jump(target, reveal);
	}}
>
	<span class="mx-1 icon-[lucide--corner-down-right] size-4 shrink-0"></span>
	<span class={['truncate', extra]}>{label}</span>
</a>
