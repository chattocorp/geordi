<script lang="ts">
	import Keys from '@geordi/ui/Keys.svelte';
	import { contextMenus, type MenuItem, type MenuTone, type OpenMenu } from './menu.svelte.ts';

	const tones: Record<MenuTone, string> = {
		danger: 'text-danger focus:text-danger',
		accent: 'text-accent-ink focus:text-accent-ink',
		ok: 'text-ok focus:text-ok',
		merged: 'text-merged focus:text-merged'
	};

	let popup: HTMLDivElement;
	const open = $derived(contextMenus.open);
	let submenu = $state<{ menu: OpenMenu; item: Exclude<MenuItem, 'separator'> } | null>(null);
	const branch = $derived(open && submenu?.menu === open ? submenu.item : null);
	const items = $derived(branch?.children ?? open?.items ?? []);
	let restoreFocus: number | undefined;

	const enabled = () => [
		...popup.querySelectorAll<HTMLButtonElement>('[role=menuitem]:not(:disabled)')
	];

	// Show it where it was asked for, moved inwards where it would leave the window.
	$effect(() => {
		if (!open || !items.length) return;
		if (!popup.matches(':popover-open')) popup.showPopover();
		const left = Math.max(8, Math.min(open.x, innerWidth - popup.offsetWidth - 8));
		const top = Math.max(8, Math.min(open.y, innerHeight - popup.offsetHeight - 8));
		popup.style.left = `${left}px`;
		popup.style.top = `${top}px`;
		const buttons = enabled();
		(buttons[restoreFocus ?? 0] ?? buttons[0])?.focus();
		restoreFocus = undefined;
	});

	function select(item: Exclude<MenuItem, 'separator'>) {
		if (item.children && open) {
			submenu = { menu: open, item };
			return;
		}
		popup.hidePopover();
		item.onselect?.();
	}

	function back() {
		restoreFocus = open?.items
			.filter((item) => item !== 'separator' && !item.disabled)
			.indexOf(branch!);
		submenu = null;
	}

	function onkeydown(event: KeyboardEvent) {
		const items = enabled();
		const at = items.indexOf(document.activeElement as HTMLButtonElement);
		if (branch && (event.key === 'ArrowLeft' || event.key === 'Escape')) {
			event.preventDefault();
			back();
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
		items[to]?.focus();
	}
</script>

<!-- The menu goes when the page changes shape under it. -->
<svelte:window onresize={() => open && popup.hidePopover()} />

<!--
	Shows the context menus that `contextMenu` attachments ask for. Render it once, in the
	layout. Arrow keys move, Enter picks, Escape or a click elsewhere closes.
-->
<div
	bind:this={popup}
	popover="auto"
	role="menu"
	tabindex="-1"
	{onkeydown}
	ontoggle={(event) => {
		if (event.newState === 'closed') {
			submenu = null;
			contextMenus.open = null;
		}
	}}
	oncontextmenu={(event) => event.preventDefault()}
	style="inset: auto"
	class="m-0 max-h-dvh min-w-48 overflow-auto card-float p-2 text-ink"
>
	{#if branch}
		<button
			type="button"
			role="menuitem"
			class="menu-item text-muted focus:item-picked focus:outline-none"
			onclick={back}
		>
			<span class="icon-[lucide--arrow-left] size-4 shrink-0"></span>
			{branch.label}
		</button>
		<hr class="my-1 border-line" />
	{/if}
	{#each items as item, index (index)}
		{#if item === 'separator'}
			<hr class="my-1 border-line" />
		{:else}
			<button
				type="button"
				role="menuitem"
				aria-haspopup={item.children ? 'menu' : undefined}
				disabled={item.disabled}
				onclick={() => select(item)}
				onpointermove={(event) => event.currentTarget.focus()}
				class={[
					'menu-item focus:item-picked focus:outline-none disabled:opacity-50',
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
</div>
