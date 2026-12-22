<script lang="ts">
	import Keys from '@geordi/ui/Keys.svelte';
	import {
		contextMenus,
		type MenuEntry,
		type MenuItem,
		type MenuTone,
		type OpenMenu
	} from './menu.svelte.ts';

	const tones: Record<MenuTone, string> = {
		danger: 'text-danger focus:text-danger',
		accent: 'text-accent-ink focus:text-accent-ink',
		ok: 'text-ok focus:text-ok',
		merged: 'text-merged focus:text-merged'
	};

	const menuClass = 'm-0 max-h-dvh min-w-48 overflow-auto card-float p-2 text-ink';
	const submenuId = $props.id();

	let popup: HTMLDivElement;
	let subpopup: HTMLDivElement;
	const open = $derived(contextMenus.open);
	let submenu = $state<{ menu: OpenMenu; item: MenuEntry; anchor: HTMLButtonElement } | null>(null);
	const branch = $derived(open && submenu?.menu === open ? submenu : null);
	let hoverTimer: ReturnType<typeof setTimeout> | undefined;
	let focusSubmenu = false;

	const enabled = (menu: HTMLDivElement) => [
		...menu.querySelectorAll<HTMLButtonElement>(':scope > [role=menuitem]:not(:disabled)')
	];
	const fit = (position: number, size: number, viewport: number) =>
		Math.max(8, Math.min(position, viewport - size - 8));
	const cancelHover = () => clearTimeout(hoverTimer);

	// Show it where it was asked for, moved inwards where it would leave the window.
	$effect(() => {
		if (!open) return;
		if (!popup.matches(':popover-open')) popup.showPopover();
		const { width, height } = popup.getBoundingClientRect();
		popup.style.left = `${fit(open.above ? open.x - width : open.x, width, innerWidth)}px`;
		popup.style.top = `${fit(open.above ? open.y - height : open.y, height, innerHeight)}px`;
		enabled(popup)[0]?.focus();
		return cancelHover;
	});

	$effect(() => {
		if (!branch) return;
		if (!subpopup.matches(':popover-open')) subpopup.showPopover();
		const parent = popup.getBoundingClientRect();
		const { width, height } = subpopup.getBoundingClientRect();
		const roomOnRight = innerWidth - parent.right - 8;
		const roomOnLeft = parent.left - 8;
		const left =
			width <= roomOnRight || roomOnRight >= roomOnLeft ? parent.right : parent.left - width;
		subpopup.style.left = `${fit(left, width, innerWidth)}px`;
		subpopup.style.top = `${fit(branch.anchor.getBoundingClientRect().top - 8, height, innerHeight)}px`;
		if (focusSubmenu) enabled(subpopup)[0]?.focus();
		return () => {
			if (subpopup.matches(':popover-open')) subpopup.hidePopover();
		};
	});

	function closeSubmenu(restoreFocus = false) {
		cancelHover();
		if (restoreFocus) branch?.anchor.focus();
		submenu = null;
	}

	function showSubmenu(item: MenuEntry, anchor: HTMLButtonElement, focus: boolean) {
		cancelHover();
		if (!open || !popup.matches(':popover-open')) return;
		if (branch?.item === item) {
			if (focus) enabled(subpopup)[0]?.focus();
			return;
		}
		focusSubmenu = focus;
		submenu = { menu: open, item, anchor };
	}

	function hover(item: MenuEntry, event: PointerEvent & { currentTarget: HTMLButtonElement }) {
		const anchor = event.currentTarget;
		if (event.pointerType === 'touch' || anchor.disabled || branch?.item === item) return;
		closeSubmenu();
		if (item.children) hoverTimer = setTimeout(() => showSubmenu(item, anchor, false), 500);
	}

	function select(item: MenuEntry, event: MouseEvent & { currentTarget: HTMLButtonElement }) {
		if (item.children) {
			event.preventDefault();
			showSubmenu(item, event.currentTarget, true);
			return;
		}
		popup.hidePopover();
		item.onselect?.();
	}

	function onkeydown(event: KeyboardEvent) {
		const inSubmenu = event.composedPath().includes(subpopup);
		const items = enabled(inSubmenu ? subpopup : popup);
		const at = items.indexOf(document.activeElement as HTMLButtonElement);
		if (branch && (event.key === 'Escape' || (inSubmenu && event.key === 'ArrowLeft'))) {
			event.preventDefault();
			closeSubmenu(true);
			return;
		}
		if (event.key === 'ArrowRight' && items[at]?.hasAttribute('aria-haspopup')) {
			event.preventDefault();
			items[at].click();
			return;
		}
		const to = {
			ArrowDown: (at + 1) % items.length,
			ArrowUp: (at - 1 + items.length) % items.length,
			Home: 0,
			End: items.length - 1
		}[event.key];
		if (event.key === 'Tab') popup.hidePopover();
		if (to === undefined) return;
		event.preventDefault();
		if (!inSubmenu) closeSubmenu();
		items[to]?.focus();
	}
</script>

<!-- The menus go when the page changes shape under them. -->
<svelte:window onresize={() => open && popup.hidePopover()} />

<!-- Render it once in the layout. The nested popover shares the main menu's dismissal. -->
<div
	bind:this={popup}
	popover="auto"
	role="menu"
	tabindex="-1"
	{onkeydown}
	onscroll={() => closeSubmenu()}
	ontoggle={(event) => {
		if (event.newState === 'closed' && !popup.matches(':popover-open')) {
			closeSubmenu();
			contextMenus.open = null;
		}
	}}
	oncontextmenu={(event) => event.preventDefault()}
	style="inset: auto"
	class={menuClass}
>
	{@render menuItems(open?.items ?? [], true)}
	<div
		bind:this={subpopup}
		id={submenuId}
		popover="auto"
		role="menu"
		aria-label={branch?.item.label}
		tabindex="-1"
		ontoggle={(event) => {
			if (event.newState === 'closed' && branch && !subpopup.matches(':popover-open'))
				closeSubmenu();
		}}
		style="inset: auto"
		class={menuClass}
	>
		{@render menuItems(branch?.item.children ?? [], false)}
	</div>
</div>

{#snippet menuItems(items: MenuItem[], main: boolean)}
	{#each items as item, index (index)}
		{#if item === 'separator'}
			<hr class="my-1 border-line" />
		{:else if 'note' in item}
			<p class="max-w-72 px-2 py-1 text-sm text-muted">{item.note}</p>
		{:else}
			<!-- Let the browser count a click on the trigger as a click inside the submenu. -->
			<button
				type="button"
				role="menuitem"
				popovertarget={main && item.children ? submenuId : undefined}
				aria-haspopup={item.children ? 'menu' : undefined}
				aria-controls={item.children ? submenuId : undefined}
				aria-expanded={item.children ? branch?.item === item : undefined}
				disabled={item.disabled}
				onclick={(event) => select(item, event)}
				onpointerenter={main ? (event) => hover(item, event) : undefined}
				onpointerleave={main ? cancelHover : undefined}
				onpointermove={(event) => event.currentTarget.focus()}
				class={[
					'menu-item focus:item-picked focus:outline-none disabled:opacity-50 aria-expanded:item-picked',
					item.tone && tones[item.tone]
				]}
			>
				{#if item.icon}<span class={['size-4 shrink-0', item.icon]}></span>{/if}
				{item.label}
				{#if item.children}
					<span class="ml-auto icon-[lucide--chevron-right] size-4 shrink-0"></span>
				{/if}
				{#if item.keys}<span class="ml-auto pl-6"><Keys keys={item.keys} /></span>{/if}
			</button>
		{/if}
	{/each}
{/snippet}
