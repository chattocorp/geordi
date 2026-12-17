<script lang="ts" generics="T extends string">
	import { composerText } from './Composer.svelte';

	type Props = {
		/** What is being chosen, for those who can't see it. */
		label: string;
		value: T;
		options: { value: T; label: string; icon?: string }[];
		/** Show only the options' icons, their labels as tooltips: for choices in a bar. */
		icons?: boolean;
		/**
		 * As tall as a `Button` of the same size beside it: with `icons`, as a ghost icon
		 * button, so that it sits in the same bars.
		 */
		size?: 'md' | 'sm';
	};
	let { label, value = $bindable(), options, icons = false, size = 'md' }: Props = $props();
	const backToText = composerText();

	const shape = $derived(
		icons
			? size === 'sm'
				? 'size-6 justify-center'
				: 'size-8 justify-center'
			: size === 'sm'
				? 'h-7 gap-1 px-2.5 text-xs'
				: 'h-9 gap-1.5 px-3 text-sm'
	);
	const glyph = $derived(size === 'sm' ? 'size-3.5' : 'size-4');
</script>

<!-- One of a few, all in view: for two to four choices. More than that wants a `Select`. -->
<div
	role="radiogroup"
	aria-label={label}
	class="inline-flex shrink-0 items-center rounded-control bg-sunken"
>
	{#each options as option (option.value)}
		<button
			type="button"
			role="radio"
			aria-checked={option.value === value}
			aria-label={icons ? option.label : undefined}
			title={icons ? option.label : undefined}
			onclick={() => {
				value = option.value;
				backToText?.();
			}}
			class={[
				'inline-flex items-center font-medium whitespace-nowrap first:rounded-s-control last:rounded-e-control',
				shape,
				option.value === value ? 'bg-hover text-ink' : 'text-muted hover:text-ink'
			]}
		>
			{#if option.icon}<span class={[option.icon, glyph]}></span>{/if}
			{#if !icons}{option.label}{/if}
		</button>
	{/each}
</div>
