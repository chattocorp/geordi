<script lang="ts">
	/**
	 * Marks a changed file as viewed, or not (FDR-023). Always there; until it is marked it
	 * stays faint, and comes forward as the pointer comes near (`group` on what it sits in).
	 */
	let {
		path,
		viewed,
		disabled = false,
		onchange
	}: {
		/** The file's path: its name says which file it marks. */
		path: string;
		viewed: boolean;
		/** What would be marked is not on screen yet (its diff is loading again). */
		disabled?: boolean;
		onchange: (viewed: boolean) => void;
	} = $props();
</script>

<button
	type="button"
	role="checkbox"
	aria-checked={viewed}
	aria-label="Viewed: {path}"
	title={viewed ? 'Viewed: mark as not viewed' : 'Mark as viewed'}
	{disabled}
	onclick={(event) => {
		// (it may sit in what opens on a click: a section's heading)
		event.preventDefault();
		event.stopPropagation();
		onchange(!viewed);
	}}
	class={[
		'grid size-6 shrink-0 place-items-center rounded-control hover:bg-hover hover:text-ink disabled:pointer-events-none',
		viewed ? 'text-muted' : 'text-faint group-hover:text-muted'
	]}
>
	<span class={['size-4', viewed ? 'icon-[lucide--square-check-big]' : 'icon-[lucide--square]']}
	></span>
</button>
