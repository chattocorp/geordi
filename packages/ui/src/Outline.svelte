<script lang="ts">
	import { tick, untrack, type Snippet } from 'svelte';
	import type { Attachment } from 'svelte/attachments';
	import { persisted, rowFolds } from './persisted.svelte.ts';
	import { provideOutline, type Folds } from './outline.ts';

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

	provideOutline({
		get folds() {
			return folds ?? local;
		},
		nodeId,
		active: (key) => destination.current === key,
		async jump(key, reveal) {
			for (const ancestor of reveal) (folds ?? local).setOpen(ancestor, true);
			await tick();
			const target = document.getElementById(nodeId(key));
			target?.focus({ preventScroll: true });
			target?.scrollIntoView({ block: 'center' });
			destination.current = key;
		}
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

<div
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
	.outline-list :global(.outline-row .disclosure-chevron) {
		color: var(--color-faint);
	}
</style>
