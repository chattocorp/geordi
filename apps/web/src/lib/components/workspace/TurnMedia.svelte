<script module lang="ts">
	/** A picture or a sound to show: where it is (`src`), and what it is called. */
	export type Shown = { key: string; src: string; alt: string; sound: boolean };
</script>

<script lang="ts">
	import { onDestroy } from 'svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import ImageViewer from '#lib/ui/ImageViewer.svelte';

	/**
	 * Pictures and sounds at the end of a row of the outline (what an agent showed in a
	 * turn, what a person sent with a message): a thumbnail of each picture, which opens it
	 * whole, and a button for each sound, which plays it. A few at most; one that cannot be
	 * had is left out.
	 */
	let { media }: { media: Shown[] } = $props();

	/** How many are shown; the rest are counted. */
	const SHOWN = 4;

	const failed = new SvelteSet<string>();
	const shown = $derived(media.filter((item) => !failed.has(item.key)));
	let viewing = $state<{ src: string; alt: string } | null>(null);

	/** The sound playing, if one of these is. */
	let playing = $state<string | null>(null);
	let audio: HTMLAudioElement | undefined;
	function play(item: Shown) {
		audio?.pause();
		if (playing === item.key) return void (playing = null);
		audio = new Audio(item.src);
		audio.onended = () => (playing = null);
		audio.onerror = () => {
			failed.add(item.key);
			playing = null;
		};
		playing = item.key;
		void audio.play().catch(() => (playing = null));
	}
	onDestroy(() => audio?.pause());
</script>

{#if shown.length}
	<span class="flex shrink-0 items-center gap-1 self-start pt-1">
		{#each shown.slice(0, SHOWN) as item (item.key)}
			{@const src = item.src}
			{#if item.sound}
				<button
					type="button"
					class="grid size-6 place-items-center rounded-control bg-sunken text-muted hover:text-ink"
					aria-label={`${playing === item.key ? 'Stop' : 'Play'} ${item.alt || item.key}`}
					title={item.alt || item.key}
					onclick={() => play(item)}
				>
					<span
						class={[
							playing === item.key ? 'icon-[lucide--square]' : 'icon-[lucide--play]',
							'size-3.5'
						]}
					></span>
				</button>
			{:else}
				<button
					type="button"
					class="h-6 overflow-hidden rounded-control bg-sunken"
					aria-label={`Show ${item.alt || item.key}`}
					title={item.alt || item.key}
					onclick={() => (viewing = { src, alt: item.alt })}
				>
					<img
						{src}
						alt={item.alt}
						loading="lazy"
						class="h-6 w-auto max-w-12 object-cover"
						onerror={() => failed.add(item.key)}
					/>
				</button>
			{/if}
		{/each}
		{#if shown.length > SHOWN}
			<span class="pl-0.5 text-sm text-faint tabular-nums">+{shown.length - SHOWN}</span>
		{/if}
	</span>
{/if}

{#if viewing}<ImageViewer {...viewing} onclose={() => (viewing = null)} />{/if}
