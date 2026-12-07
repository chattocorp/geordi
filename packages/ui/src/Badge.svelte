<script lang="ts">
	import type { Snippet } from 'svelte';

	type Props = {
		/** `accent` is for things that are live or need attention; everything else is `neutral`. */
		tone?: 'neutral' | 'accent';
		/** Shows a status dot before the text. */
		dot?: boolean;
		/** Makes it a link. */
		href?: string;
		title?: string;
		children: Snippet;
	};
	let { tone = 'neutral', dot = false, href, title, children }: Props = $props();
</script>

<svelte:element
	this={href ? 'a' : 'span'}
	{href}
	{title}
	class={[
		'inline-flex shrink-0 items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium',
		tone === 'accent' ? 'tone-accent' : 'bg-sunken text-muted',
		href && (tone === 'accent' ? 'hover:bg-current/20' : 'hover:text-ink')
	]}
>
	{#if dot}<span class={['dot', tone === 'accent' ? 'bg-accent' : 'bg-faint']}></span>{/if}
	{@render children()}
</svelte:element>
