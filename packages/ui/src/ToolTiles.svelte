<script module lang="ts">
	/** One tool call as a tile: its icon, and what it is, said for whoever cannot see it. */
	export type Tile = { key: string; icon: string; label: string; failed?: boolean; live?: boolean };
</script>

<script lang="ts">
	/**
	 * Tool calls as tiles stacked side by side, each its icon: a run of them at a glance
	 * (a failed one in red, one at work with the live edge round it). What `ToolGroup` shows
	 * folded, and the outline's row of tool calls.
	 */
	let { tiles }: { tiles: Tile[] } = $props();
</script>

{#each tiles as tile (tile.key)}
	<span
		role="img"
		aria-label={tile.label}
		data-live={tile.live ? true : undefined}
		class={[
			'tool-tile relative -me-1.5 grid size-6 shrink-0 place-items-center rounded-control bg-pane motion-safe:transition-opacity motion-safe:starting:opacity-0',
			tile.live && 'edge-live',
			tile.failed ? 'text-danger hover:bg-hover' : 'hover:text-ink'
		]}
	>
		<span class={['size-3.5 -translate-x-px', tile.icon]}></span>
	</span>
{/each}

<style>
	.tool-tile {
		--tile-outline: 1.5px;
		box-shadow: inset 0 0 0 var(--tile-outline) color-mix(in srgb, currentColor 25%, transparent);
	}

	.tool-tile[data-live]::before {
		inset: 0;
		padding: var(--tile-outline);
	}
</style>
