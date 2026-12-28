<script lang="ts">
	import { tick, untrack, type Snippet } from 'svelte';
	import type { Attachment } from 'svelte/attachments';
	import { persisted, rowFolds } from './persisted.svelte.ts';
	import { navigateOutline, provideOutline, type Folds } from './outline.ts';

	let {
		folds,
		storageKey,
		class: extra,
		watch,
		children
	}: {
		folds?: Folds;
		storageKey?: string;
		class?: string;
		watch?: Attachment<HTMLElement>;
		children: Snippet;
	} = $props();
	let list: HTMLElement;
	function shortcuts(event: KeyboardEvent) {
		if (
			event.defaultPrevented ||
			event.isComposing ||
			event.altKey ||
			event.ctrlKey ||
			event.metaKey ||
			!(event.target instanceof HTMLElement) ||
			event.target.closest('input, textarea, select, [contenteditable]')
		)
			return;
		if (event.key.startsWith('Arrow') && !event.shiftKey) navigateOutline(list, event);
	}
	const key = untrack(() => storageKey);
	const target = $state({ current: '' });
	const destination = key ? persisted(key + ':target', '') : target;
	const offset = key ? persisted(key + ':scroll', 0) : { current: 0 };
	const saved = $state({ current: [] as string[] });
	const local = rowFolds(saved);
	const outlineId = $props.id();
	function nodeId(key: string) {
		return outlineId + '-' + encodeURIComponent(key);
	}

	/** What is hidden can't be scrolled or focused: a sidebar has no size until it slides in. */
	function shown() {
		if (list.clientHeight) return;
		return new Promise<void>((resolve) => {
			const resize = new ResizeObserver(() => {
				if (!list.clientHeight) return;
				resize.disconnect();
				resolve();
			});
			resize.observe(list);
		});
	}
	let stopRestoring = () => {};
	/** The latest request to go somewhere, and whether it is still on its way. */
	let latest: { path: string[]; going: boolean } | undefined;

	/**
	 * Goes to the row at the end of a path, unfolding it and what it is under. A row that is
	 * not there (yet), such as the checks of a pull request without any, leaves the one it
	 * would be under.
	 */
	export async function jump(path: string[]) {
		for (const row of path) (folds ?? local).setOpen(row, true);
		stopRestoring();
		const request = (latest = { path, going: true as boolean });
		await tick();
		await shown();
		if (latest !== request) return;
		request.going = false;
		const key = path.findLast((row) => document.getElementById(nodeId(row)));
		if (!key) return;
		const target = document.getElementById(nodeId(key))!;
		target.focus({ preventScroll: true });
		target.scrollIntoView({ block: 'center' });
		destination.current = key;
	}

	/** Whether the person is still where the jump to this path led: they went nowhere else since.
	 * A row that is gone took the focus with it. */
	export function following(path: string[]) {
		if (!latest || latest.path.join('\n') !== path.join('\n')) return false;
		if (latest.going) return true;
		if (!destination.current) return false;
		const focused = document.activeElement;
		return !focused || focused === document.body || focused.id === nodeId(destination.current);
	}

	provideOutline({
		get folds() {
			return folds ?? local;
		},
		nodeId,
		active: (key) => destination.current === key,
		jump
	});
	// Lists grow as their data arrives. Restore until the offset fits or the reader takes over.
	function rememberPosition(node: HTMLElement) {
		if (!key) return;
		let restoring = true;
		let top = 0;
		const resize = new ResizeObserver(() => {
			if (!restoring || !node.clientHeight) return;
			top = offset.current;
			node.scrollTop = top;
			if (node.scrollTop >= top) stop();
		});
		function stop() {
			resize.disconnect();
			restoring = false;
			top = node.scrollTop;
		}
		function scroll() {
			if (!restoring) top = node.scrollTop;
		}
		function save() {
			if (!restoring && top !== offset.current) offset.current = top;
		}
		stopRestoring = stop;
		resize.observe(node);
		for (const section of node.children) resize.observe(section);
		const inputs = ['wheel', 'touchstart', 'pointerdown', 'keydown'];
		for (const event of inputs) node.addEventListener(event, stop);
		node.addEventListener('scroll', scroll);
		node.addEventListener('scrollend', save);
		return () => {
			save();
			resize.disconnect();
			for (const event of inputs) node.removeEventListener(event, stop);
			node.removeEventListener('scroll', scroll);
			node.removeEventListener('scrollend', save);
		};
	}
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
	bind:this={list}
	onkeydown={shortcuts}
	class={['outline-list scroller', extra]}
	{@attach watch}
	{@attach rememberPosition}
	onfocusin={() => {
		if (destination.current) destination.current = '';
	}}
>
	{@render children()}
</div>

<style>
	/* Only rows that opt into the outline layout take their type size from the list. */
	.outline-list :global(.outline-row) {
		height: calc(var(--spacing) * 8);
		font-size: inherit;
	}
	.outline-list :global(.outline-row:has(> [data-outline-detail])) {
		height: auto;
	}
	.outline-list :global(.outline-row .disclosure-chevron) {
		color: var(--color-faint);
	}

	/* Keep action pills flat on the row, including links and grouped buttons. */
	.outline-list :global(:is(button, a).rounded-full) {
		box-shadow: none;
	}

	/* Focus the whole row when its label has focus. Tabbed actions keep their own ring. */
	.outline-list :global(.outline-row:is(:focus-visible, :has(> :first-child:focus-visible))) {
		outline: 1px solid var(--color-muted);
		outline-offset: -1px;
	}
	.outline-list :global(.outline-row > :first-child:focus-visible) {
		outline: none;
	}
</style>
