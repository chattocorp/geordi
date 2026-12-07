<script lang="ts">
	import type { Snippet } from 'svelte';
	import PictureIcon from './PictureIcon.svelte';

	/**
	 * The label of a row in a list: a cell for its sign, then its title. A row with rows folded
	 * under it (a repository in the sidebar, a group of tasks, a section of changes) folds them
	 * from here. Hover over the sign to see its chevron. With no sign, the chevron is always
	 * visible. When folded, the title shows how many rows it holds. The cell is as wide as
	 * the cells of the rows under it, so that their signs line up. A label that only folds
	 * (no link of its own) is a group's heading: muted beside the rows under it, its count fainter.
	 * A long title is cut short, or wraps (`wrap`): what is beside it then stays level with its
	 * first line.
	 */
	let {
		title,
		icon,
		beforeTitle,
		below,
		belowIcon,
		picture,
		href,
		current = false,
		hint,
		fold,
		children,
		wrap = false,
		class: extraClass
	}: {
		title: string;
		icon?: Snippet;
		/** What appears between the sign and title. */
		beforeTitle?: Snippet;
		/** A second line under the title, lined up with it (a workspace's pull request, say). */
		below?: Snippet;
		/** The second line's sign, under the row's own: an Iconify class. */
		belowIcon?: string;
		/** A picture to show as its sign, where it has no `icon`: where it can't be shown, none. */
		picture?: string;
		href?: string;
		current?: boolean;
		hint?: string;
		/** `unread`: something folded away is unread, which the count then shows. */
		fold?: { folded: boolean; count: number; unread?: boolean; toggle(): void };
		/** What follows the title (and the count): what it still says when folded. */
		children?: Snippet;
		/** Whether a long title wraps, as a line of the outline does; else it is cut short. */
		wrap?: boolean;
		class?: string;
	} = $props();

	/** A heading's sign takes its colour; a row's sign is muted beside its title. */
	const heading = $derived(!!fold && !href);
	const labelClass = $derived([
		'flex min-w-0 flex-1 gap-1 px-1',
		below && 'py-0.5',
		wrap || below ? 'items-start' : 'items-center',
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
	const signed = $derived(!!icon || (!!picture && !pictureFailed));
	const toggleLabel = $derived(`${fold?.folded ? 'Expand' : 'Collapse'} ${title}`);
</script>

{#snippet label()}
	{#snippet sign()}
		{#if icon || picture || fold}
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
							'pointer-events-none col-start-1 row-start-1 icon-[lucide--chevron-right] size-4 transition-transform motion-reduce:transition-none',
							!fold.folded && 'rotate-90',
							signed && 'fold-chevron'
						]}
					></span>
				{/if}
			</span>
		{/if}
	{/snippet}
	{#snippet titled()}
		{@render beforeTitle?.()}
		<span class={['min-w-0', wrap ? 'break-words' : 'truncate']}>{title}</span>
		{#if fold?.folded}
			<span
				aria-hidden="true"
				class={[
					'shrink-0 pl-1 tabular-nums',
					fold.unread ? 'font-semibold text-ink' : 'font-normal text-faint'
				]}
			>
				{fold.count}
			</span>
		{/if}
		{@render children?.()}
	{/snippet}
	{#if below}
		<!-- two lines, each with its sign: the title, and under it the second line, which
		     reaches under what is beside the label too (a row's standing), to the row's end -->
		<span class="flex min-w-0 flex-1 flex-col">
			<span class="flex min-w-0 items-center gap-1">{@render sign()}{@render titled()}</span>
			<span class="-mr-8 flex min-w-0 items-center gap-1">
				{#if belowIcon}
					<span class="grid size-6 shrink-0 place-items-center text-faint" aria-hidden="true">
						<span class={[belowIcon, 'size-4']}></span>
					</span>
				{/if}
				{@render below()}
			</span>
		</span>
	{:else}
		{@render sign()}{@render titled()}
	{/if}
{/snippet}

{#if href}
	<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- callers pass resolved URLs -->
	<a
		{href}
		class={labelClass}
		draggable="false"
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
		type="button"
		class={labelClass}
		aria-expanded={!fold.folded}
		title={hint}
		onclick={fold.toggle}
	>
		{@render label()}
	</button>
{:else}
	<span class={labelClass} aria-current={current ? true : undefined}>{@render label()}</span>
{/if}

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
