<script lang="ts">
	import type { Snippet } from 'svelte';
	import PictureIcon from './PictureIcon.svelte';
	import RowCount from './RowCount.svelte';

	/**
	 * The label of a row in a list: a cell for its sign, then its title. A row with rows folded
	 * under it (a repository in the sidebar, a group of tasks, a section of changes) folds them
	 * from here. Hover over the sign to see its chevron. With no sign, the chevron is always
	 * visible. When folded, the title shows how many rows it holds, if any. The cell is as wide as
	 * the cells of the rows under it, so that their signs line up. A label that only folds
	 * (no link of its own) is a group's heading: muted beside the rows under it, its count fainter.
	 * A long title is cut short, or wraps (`wrap`): what is beside it then stays level with its
	 * first line.
	 */
	let {
		id,
		title,
		description,
		icon,
		beforeTitle,
		picture,
		pictureBesideTitle = false,
		href,
		current = false,
		hint,
		fold,
		children,
		wrap = false,
		class: extraClass
	}: {
		id?: string;
		title: string;
		/** What a link or folding button says beyond its name, for assistive technology. */
		description?: string;
		icon?: Snippet;
		/** What appears between the sign and title. */
		beforeTitle?: Snippet;
		/** A picture to show as its sign, where it has no `icon`: where it can't be shown, none. */
		picture?: string;
		/** Keep the chevron in its own cell and show the picture next to the title. */
		pictureBesideTitle?: boolean;
		href?: string;
		current?: boolean;
		hint?: string;
		/** `unread`: something folded away is unread, which the count then shows. */
		fold?: { folded: boolean; count?: number; unread?: boolean; toggle(): void };
		/** What follows the title (and the count): what it still says when folded. */
		children?: Snippet;
		/** Whether a long title wraps, as a line of the outline does; else it is cut short. */
		wrap?: boolean;
		class?: string;
	} = $props();

	const descriptionId = $props.id();

	/** A heading's sign takes its colour; a row's sign is muted beside its title. */
	const heading = $derived(!!fold && !href);
	const labelClass = $derived([
		'flex min-w-0 flex-1 gap-1 px-1',
		wrap ? 'items-start' : 'items-center',
		heading && 'text-muted hover:text-ink',
		extraClass
	]);
	let pictureFailed = $state(false);
	// another picture may well be shown
	$effect.pre(() => {
		void picture;
		pictureFailed = false;
	});
	/** What it has for a sign, if anything; else the chevron is its sign. */
	const signed = $derived(!!icon || (!!picture && !pictureFailed && !pictureBesideTitle));
	const toggleLabel = $derived(`${fold?.folded ? 'Expand' : 'Collapse'} ${title}`);
</script>

{#snippet label()}
	{#if icon || (picture && !pictureBesideTitle) || fold}
		<span class={['sign grid size-6 shrink-0 place-items-center', !heading && 'text-muted']}>
			{#if signed}
				<span class={['col-start-1 row-start-1 grid place-items-center', fold && 'fold-icon']}>
					{#if icon}{@render icon()}{:else if picture}<PictureIcon
							src={picture}
							bind:failed={pictureFailed}
						/>{/if}
				</span>
			{/if}
			{#if fold}
				<span
					aria-hidden="true"
					class={[
						'disclosure-chevron pointer-events-none col-start-1 row-start-1 icon-[lucide--chevron-right] size-4 transition-transform motion-reduce:transition-none',
						!fold.folded && 'rotate-90',
						signed && 'fold-chevron'
					]}
				></span>
			{/if}
		</span>
	{/if}
	{#if pictureBesideTitle && picture && !pictureFailed}
		<span class="mr-1"><PictureIcon src={picture} small bind:failed={pictureFailed} /></span>
	{/if}
	{@render beforeTitle?.()}
	<span class={['min-w-0', wrap ? 'break-words' : 'truncate']}>{title}</span>
	{#if fold?.folded && fold.count}
		<RowCount count={fold.count} unread={fold.unread} />
	{/if}
	{@render children?.()}
{/snippet}

{#if href}
	<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- callers pass resolved URLs -->
	<a
		data-row-label
		{id}
		{href}
		class={labelClass}
		draggable="false"
		aria-describedby={description ? descriptionId : undefined}
		aria-current={current ? 'page' : undefined}
		title={hint}
	>
		{@render label()}
	</a>
	{#if fold}
		<!-- the link goes to it; its sign, become a chevron, folds what is under it -->
		<button
			type="button"
			class={[
				'absolute left-1 size-6 rounded-control',
				wrap ? 'top-1' : 'top-1/2 -translate-y-1/2'
			]}
			aria-label={toggleLabel}
			aria-expanded={!fold.folded}
			title={toggleLabel}
			onclick={fold.toggle}
		></button>
	{/if}
{:else if fold}
	<!-- named by what it says (its title, and what still shows when folded, such as a task at
	     work); whether it is open, `aria-expanded` says -->
	<button
		data-row-label
		{id}
		type="button"
		class={labelClass}
		aria-describedby={description ? descriptionId : undefined}
		aria-expanded={!fold.folded}
		title={hint}
		onclick={fold.toggle}
	>
		{@render label()}
	</button>
{:else}
	<span {id} class={labelClass} aria-current={current ? true : undefined}>{@render label()}</span>
{/if}
{#if description && (href || fold)}<span id={descriptionId} hidden>{description}</span>{/if}

<style>
	.fold-icon {
		opacity: calc(1 - var(--fold-chevron-opacity, 0));
	}
	.fold-chevron {
		opacity: var(--fold-chevron-opacity, 0);
	}
	@media (hover: hover) {
		.sign:hover,
		a:has(+ button:hover) .sign {
			--fold-chevron-opacity: 1;
		}
	}
	:is(button:focus-visible, a:has(+ button:focus-visible)) .sign {
		--fold-chevron-opacity: 1;
	}
</style>
