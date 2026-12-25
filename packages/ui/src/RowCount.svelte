<script lang="ts">
	/** How many rows are folded under a row, after its title. */
	let { count, unread = false }: { count: number; unread?: boolean } = $props();
</script>

<span
	aria-hidden="true"
	data-row-count
	class={[
		'shrink-0 pl-1 tabular-nums',
		unread ? 'font-semibold text-ink' : 'font-normal text-faint'
	]}
>
	{count}
</span>
