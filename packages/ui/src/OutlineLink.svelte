<script lang="ts">
	import OutlineItem from './OutlineItem.svelte';
	import { useOutline } from './outline.ts';
	let {
		path,
		label,
		class: extra
	}: {
		/** The row it goes to, after the rows that one is under. */
		path: string[];
		label: string;
		class?: string;
	} = $props();
	const outline = useOutline();
</script>

<OutlineItem
	{label}
	class={extra}
	href={'#' + outline.nodeId(path.at(-1)!)}
	title={'Jump to ' + label}
	onclick={(event) => {
		event.preventDefault();
		void outline.jump(path);
	}}
>
	{#snippet icon()}<span class="icon-[lucide--corner-down-right] size-4"></span>{/snippet}
</OutlineItem>
