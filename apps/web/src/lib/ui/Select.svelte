<script lang="ts" module>
	export type SelectOption<T extends string = string> = {
		value: T;
		label: string;
		/** A line under the label: what is behind it. */
		detail?: string;
		description?: string;
		/** Other words to find it by, not shown. */
		keywords?: string;
		/** The heading it is listed under, with the options before it that have the same. */
		group?: string;
	};
</script>

<script lang="ts" generics="T extends string">
	import { tick, type Snippet } from 'svelte';
	import { fuzzyFilter, fuzzySegments } from '#lib/fuzzy.ts';
	import { composerText } from '@geordi/ui/Composer.svelte';

	type Option = SelectOption<T>;
	type Props = {
		/** What is being chosen; read out, not shown. */
		label: string;
		title?: string;
		hint?: string;
		/** A keyboard shortcut that opens and focuses this picker, given its button. */
		shortcut?: (event: KeyboardEvent, button: HTMLElement) => boolean;
		value?: T;
		options: Option[];
		/** What the button says, instead of the chosen option's label. */
		trigger?: Snippet;
		/** Something before an option's label: an icon, an avatar. */
		icon?: Snippet<[Option]>;
		/** Something after an option's label, in the list: how it stands. */
		aside?: Snippet<[Option]>;
		/**
		 * Options for something typed that matches nothing in the list, if that may be chosen
		 * too. Once chosen, one has to be among `options`.
		 */
		create?: (typed: string) => Option[];
		/** Whether the list is open; set it to open the list, to search it. */
		open?: boolean;
	};
	let {
		label,
		hint,
		title,
		value = $bindable(),
		options,
		trigger,
		icon,
		aside,
		create,
		shortcut,
		open = $bindable(false)
	}: Props = $props();

	/** In a composer, a choice made goes back to the text; elsewhere, to this button. */
	const backToText = composerText();

	const id = $props.id();
	let button: HTMLButtonElement;
	let popup: HTMLDivElement;
	let search: HTMLInputElement;

	let query = $state('');
	/** The option the keyboard is on: an index into `matches`. */
	let active = $state(0);
	/** Where the popup goes: under the button, or above it when there is no room below. */
	let place = $state('');

	const selected = $derived(options.find((option) => option.value === value) ?? options[0]);
	const matches = $derived.by(() => {
		const found = fuzzyFilter(
			query,
			options,
			(option) => option.label,
			(option) => option.keywords
		);
		if (found.length > 0 || !create || !query.trim()) return found;
		return create(query.trim()).map((item) => ({ item, indices: [] }));
	});

	/** Roughly the popup's size at its largest, to decide where it fits. */
	const ROOM = { width: 320, height: 420 };

	function onbeforetoggle(event: ToggleEvent) {
		if (event.newState !== 'open') return;
		const from = button.getBoundingClientRect();
		const below = innerHeight - from.bottom;
		const left = Math.max(8, Math.min(from.left, innerWidth - ROOM.width - 8));
		const above = below < ROOM.height && from.top > below;
		place =
			`left: ${left}px; max-height: ${(above ? from.top : below) - 14}px; max-width: ${innerWidth - 16}px; ` +
			(above ? `bottom: ${innerHeight - from.top + 6}px` : `top: ${from.bottom + 6}px`);
		query = '';
		active = Math.max(0, options.indexOf(selected));
	}

	async function ontoggle(event: ToggleEvent) {
		open = event.newState === 'open';
		if (!open) return;
		search.focus();
		await tick();
		reveal();
	}

	function show() {
		popup.showPopover();
		search.focus();
	}

	// opened from outside
	$effect(() => {
		if (open && !popup.matches(':popover-open')) show();
	});

	const reveal = () =>
		document.getElementById(`${id}-${active}`)?.scrollIntoView({ block: 'nearest' });

	function choose(option: Option) {
		value = option.value;
		popup.hidePopover();
		if (backToText) backToText();
		else button.focus();
	}

	async function onkeydown(event: KeyboardEvent) {
		if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
			event.preventDefault();
			const step = event.key === 'ArrowDown' ? 1 : -1;
			active = (active + step + matches.length) % Math.max(1, matches.length);
			await tick();
			reveal();
		} else if (event.key === 'Enter') {
			// never the form's business
			event.preventDefault();
			const match = matches[active];
			if (match) choose(match.item);
		} else if (event.key === 'Tab') {
			// focus moves on: the list must not stay open over what it moves to
			popup.hidePopover();
		}
	}
</script>

<!-- The popup is placed once, when it opens: let go of it when the page changes shape. -->
<svelte:window
	onresize={() => open && popup.hidePopover()}
	onkeydown={(event) => {
		if (!shortcut?.(event, button)) return;
		event.preventDefault();
		if (!event.repeat) show();
	}}
/>

<!--
	A choice among many: quiet text that opens a list to search. Type a few letters of what
	you want ("g6l" finds "GPT-6-Luna"); arrow keys and Enter pick.
-->
<button
	bind:this={button}
	{title}
	type="button"
	popovertarget="{id}-popup"
	aria-haspopup="listbox"
	aria-expanded={open}
	aria-label="{label}: {selected?.label}"
	class={['item inline-flex h-8 min-w-0 gap-1.5 rounded-control px-2', open && 'item-picked']}
>
	{#if trigger}
		{@render trigger()}
	{:else if selected}
		{@render icon?.(selected)}
		<span class="truncate text-ink">{selected.label}</span>
	{/if}
	<span class="icon-[lucide--chevron-down] size-3.5 shrink-0"></span>
</button>

<div
	bind:this={popup}
	id="{id}-popup"
	popover="auto"
	{onbeforetoggle}
	{ontoggle}
	style="inset: auto; {place}"
	class={[
		'm-0 flex-col card-float px-2 py-1 text-ink open:flex',
		hint || options.some((option) => option.description) ? 'w-80' : 'w-72'
	]}
>
	<label class="flex items-center gap-2 border-b border-line px-1 pt-1 pb-2 text-muted">
		<span class="icon-[lucide--search] size-3.5 shrink-0"></span>
		<input
			bind:this={search}
			bind:value={query}
			oninput={() => (active = 0)}
			{onkeydown}
			role="combobox"
			aria-label={label}
			aria-expanded={open}
			aria-controls="{id}-list"
			aria-describedby={hint ? id + '-hint' : undefined}
			aria-activedescendant={matches[active] ? `${id}-${active}` : undefined}
			aria-autocomplete="list"
			autocomplete="off"
			spellcheck="false"
			placeholder="Search"
			class="w-full min-w-0 bg-transparent text-sm text-ink placeholder:text-faint focus-visible:outline-none"
		/>
	</label>
	{#if hint}<p id="{id}-hint" class="px-2 pt-2 pb-1 text-xs text-pretty text-muted">{hint}</p>{/if}
	<div id="{id}-list" role="listbox" aria-label={label} class="scroller max-h-72 py-1">
		{#each matches as { item, indices }, index (item.value)}
			<!-- headings while the list is in its order: a search orders it by match -->
			{#if item.group && !query.trim() && item.group !== matches[index - 1]?.item.group}
				<p class="px-2 pt-2 pb-1 label" role="presentation">{item.group}</p>
			{/if}
			<button
				type="button"
				role="option"
				id="{id}-{index}"
				tabindex="-1"
				aria-selected={item === selected}
				aria-describedby={item.description ? id + '-' + index + '-description' : undefined}
				onclick={() => choose(item)}
				onpointermove={() => (active = index)}
				class={[
					'menu-item',
					index === active && 'item-picked',
					(item.detail || item.description) && 'items-start'
				]}
			>
				<!-- as tall as the label's line, which it stays beside when there is more below -->
				{#if icon}<span class="flex h-lh shrink-0 items-center">{@render icon(item)}</span>{/if}
				<span class="min-w-0 flex-1">
					<span class="block truncate">
						{#each fuzzySegments(item.label, indices) as segment, at (at)}
							{#if segment.hit}<mark class="bg-transparent font-semibold text-accent-ink">
									{segment.text}
								</mark>{:else}{segment.text}{/if}
						{/each}
					</span>
					{#if item.detail}
						<span class="block truncate text-xs font-normal text-muted">{item.detail}</span>
					{/if}
					{#if item.description}
						<span
							id="{id}-{index}-description"
							aria-hidden="true"
							class="mt-0.5 block text-xs font-normal text-pretty wrap-anywhere whitespace-normal text-muted"
						>
							{item.description}
						</span>
					{/if}
				</span>
				{#if item === selected}
					<span class="flex h-lh shrink-0 items-center">
						<span class="icon-[lucide--check] size-3.5"></span>
					</span>
				{/if}
				<!-- last, so that what is aside lines up, whichever is chosen -->
				{@render aside?.(item)}
			</button>
		{:else}
			<p class="px-2 py-1.5 text-sm text-muted">Nothing like that</p>
		{/each}
	</div>
</div>
