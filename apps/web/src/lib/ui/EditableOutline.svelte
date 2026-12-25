<script lang="ts">
	import { flushSync } from 'svelte';
	import Button from '@geordi/ui/Button.svelte';
	import OutlineNode from '@geordi/ui/OutlineNode.svelte';
	import RowCount from '@geordi/ui/RowCount.svelte';
	import { navigateOutline, useOutline } from '@geordi/ui/outline';
	import { contextMenu, openMenu, type MenuItem } from '#lib/ui/menu.svelte.ts';
	import Notice from '#lib/ui/Notice.svelte';
	import { problemOf } from '#lib/problem.ts';
	import {
		emptyOutline,
		outlineTree,
		type Position,
		type OutlineEntry,
		type OutlineChange,
		type OutlineList,
		type SaveOutline
	} from '#lib/editable-outline.ts';

	let {
		title,
		itemName,
		emptyPlaceholder = 'Enter an item here',
		list = emptyOutline,
		save
	}: {
		title: string;
		itemName: string;
		emptyPlaceholder?: string;
		list?: OutlineList;
		save?: SaveOutline;
	} = $props();
	const { folds, nodeId } = useOutline();
	const key = (id?: string) => (id ? title.toLowerCase() + ':' + id : title);
	// A command acknowledgement can arrive before the live workspace snapshot.
	let saved = $state.raw<OutlineList>();
	const items = $derived(saved && saved.version > list.version ? saved.items : list.items);
	const { children, byId, after, indent, moveTarget } = $derived(outlineTree(items));
	type Draft = Position & { item?: OutlineEntry; text: string; description: string };
	let draft = $state<Draft>();
	let busy = $state(false);
	let blurSave: Promise<boolean | undefined> | undefined;
	// A new row has its own key, independent of the sibling it precedes.
	// If that sibling moves away or disappears, append under the same parent.
	const insertion = $derived.by(() => {
		if (!draft || draft.item) return;
		const { parentId, beforeId } = draft;
		const sibling = beforeId ? byId.get(beforeId) : undefined;
		return { parentId, beforeId: sibling?.parentId === parentId ? sibling?.id : undefined };
	});
	function rows(parentId?: string): (OutlineEntry | null)[] {
		const siblings = children.get(parentId) ?? [];
		if (!items.length && !draft) return [null];
		if (!insertion || insertion.parentId !== parentId) return siblings;
		const index = insertion.beforeId
			? siblings.findIndex((row) => row.id === insertion.beforeId)
			: siblings.length;
		return [...siblings.slice(0, index), null, ...siblings.slice(index)];
	}
	let problem = $state('');
	let removing = $state<string>();
	function focus(id?: string) {
		flushSync();
		document.getElementById(nodeId(key(id)))?.focus();
	}
	let section: HTMLElement;
	let showNotes = $state(false);
	let input = $state<HTMLInputElement>();
	let notes = $state<HTMLTextAreaElement>();
	function start(
		position: Position = {},
		item?: OutlineEntry,
		options: { text?: string; description?: string; focusNotes?: boolean; caret?: number } = {}
	) {
		const {
			text = item?.text ?? '',
			description = item?.description ?? '',
			focusNotes,
			caret
		} = options;
		if (busy) return;
		removing = undefined;
		problem = '';
		folds.setOpen(key(position.parentId), true);
		showNotes = !!focusNotes || !!description;
		draft = { ...position, item, text, description };
		flushSync();
		// Restore the caret before the next keydown, even when keys repeat.
		const field = focusNotes ? notes : input;
		// Focus scrolls to the caret, so place it first. A long title then stays where it was.
		if (caret !== undefined) field?.setSelectionRange(caret, caret);
		field?.focus();
		if (caret === undefined && !focusNotes) field?.select();
	}
	async function commit(change: OutlineChange) {
		if (!save || busy) return false;
		busy = true;
		problem = '';
		try {
			saved = await save(change);
			return true;
		} catch (e) {
			problem = problemOf(e, 'Could not save ' + itemName);
			return false;
		} finally {
			busy = false;
		}
	}
	async function finish(next = false) {
		if (!draft || busy) return;
		const { text, item } = draft;
		const { parentId, beforeId } = insertion ?? draft;
		const value = text.trim();
		const description = draft.description.trim();
		const renamed = value !== item?.text;
		const described = description !== (item?.description ?? '');
		if (!value && description) {
			problem = 'Give this ' + itemName + ' a title.';
			input?.focus();
			return;
		}
		if (value && (renamed || described)) {
			const change: OutlineChange = item
				? {
						kind: 'edit',
						id: item.id,
						...(renamed && { text: value, previous: item.text }),
						...(described && { description, previousDescription: item.description ?? '' })
					}
				: { kind: 'add', text: value, parentId, beforeId, ...(description && { description }) };
			if (!(await commit(change))) return;
		}
		draft = undefined;
		if (next && value) {
			flushSync();
			const first = item && folds.isOpen(key(item.id)) && children.get(item.id)?.[0];
			if (first) start({ parentId: first.parentId, beforeId: first.id });
			else start(item ? after(item) : { parentId, beforeId });
		} else if (next) focus(item?.id ?? parentId);
		return true;
	}
	function cancel() {
		const id = draft?.item?.id ?? draft?.parentId;
		draft = undefined;
		problem = '';
		focus(id);
	}
	async function move(item: OutlineEntry, position?: Position) {
		if (!position || !(await commit({ kind: 'move', id: item.id, ...position }))) return false;
		folds.setOpen(key(position.parentId), true);
		focus(item.id);
		return true;
	}

	// Drop on a title to nest, or on its top or bottom edge to reorder.
	let dragging = $state<string>();
	let drop = $state<{ id: string; zone: 'before' | 'after' | 'inside' }>();
	function endDrag() {
		dragging = undefined;
		drop = undefined;
	}
	function dragOver(event: DragEvent & { currentTarget: HTMLDivElement }, item: OutlineEntry) {
		if (!dragging) return;
		drop = undefined;
		for (
			let row: OutlineEntry | undefined = item;
			row;
			row = row.parentId ? byId.get(row.parentId) : undefined
		)
			if (row.id === dragging) return;
		event.preventDefault();
		const { top, height } = event.currentTarget.getBoundingClientRect();
		const at = (event.clientY - top) / height;
		drop = { id: item.id, zone: at < 0.25 ? 'before' : at > 0.75 ? 'after' : 'inside' };
	}
	function dropOn(event: DragEvent, item: OutlineEntry) {
		if (!dragging || drop?.id !== item.id) return;
		event.preventDefault();
		const from = byId.get(dragging);
		const target =
			drop.zone === 'inside'
				? { parentId: item.id }
				: drop.zone === 'after'
					? after(item)
					: { parentId: item.parentId, beforeId: item.id };
		endDrag();
		if (from && target.beforeId !== from.id) void move(from, target);
	}
	// Use the rendered order so folds and the unsaved insertion point count exactly once.
	async function adjacent(step: number, column: number, horizontal: boolean) {
		const rows = Array.from(section.querySelectorAll<HTMLElement>('[data-entry]'));
		const index = rows.findIndex((row) => row.contains(input ?? null));
		const id = rows[index + step]?.dataset.entry;
		if (!id || !(await finish())) return;
		const item = byId.get(id);
		if (!item) return;
		const focusNotes = step < 0 && !!item.description;
		const text = focusNotes ? item.description! : item.text;
		const offset = focusNotes ? text.lastIndexOf('\n') + 1 : 0;
		const caret = horizontal ? (step < 0 ? text.length : 0) : offset + column;
		start({ parentId: item.parentId }, item, { focusNotes, caret });
		if (focusNotes && notes && wraps(notes)) notes.setSelectionRange(text.length, text.length);
	}
	function focusDescription(column: number) {
		showNotes = true;
		flushSync();
		notes?.focus();
		const caret = Math.min(column, notes?.value.split('\n')[0].length ?? 0);
		notes?.setSelectionRange(caret, caret);
	}
	function wraps(field: HTMLTextAreaElement) {
		const lineHeight = parseFloat(getComputedStyle(field).lineHeight);
		return field.clientHeight > field.value.split('\n').length * lineHeight + 1;
	}
	function arrow(event: KeyboardEvent, field: HTMLInputElement | HTMLTextAreaElement) {
		const at = field.selectionStart ?? 0;
		if (
			event.shiftKey ||
			event.ctrlKey ||
			event.altKey ||
			event.metaKey ||
			at !== field.selectionEnd
		)
			return;
		const left = event.key === 'ArrowLeft';
		const right = event.key === 'ArrowRight';
		const up = event.key === 'ArrowUp';
		if (!items.length && !showNotes && !field.value && (up || event.key === 'ArrowDown')) {
			const outline = section.closest<HTMLElement>('.outline-list');
			if (outline) return navigateOutline(outline, event);
		}
		if ((left && at) || (right && at < field.value.length)) return;
		const before = field.value.slice(0, at);
		const column = at - before.lastIndexOf('\n') - 1;
		if (field === notes && !left && !right) {
			// Soft wraps have no character offset. Let the browser move through them
			// until it reaches the very start or end of the description.
			if (wraps(field) && (up ? at > 0 : at < field.value.length)) return;
			if (up ? before.includes('\n') : field.value.slice(at).includes('\n')) return;
		}
		event.preventDefault();
		if ((left || up) && field === notes) {
			input?.focus();
			const caret = left ? (input?.value.length ?? 0) : column;
			input?.setSelectionRange(caret, caret);
		} else if ((right || event.key === 'ArrowDown') && field === input && showNotes) {
			focusDescription(right ? 0 : column);
		} else void adjacent(left || up ? -1 : 1, column, left || right);
	}
	function moveKey(event: KeyboardEvent, editing = false) {
		if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
		if (event.key === 'ArrowUp') return 'up';
		if (event.key === 'ArrowDown') return 'down';
		if (!editing && event.key === 'ArrowLeft') return 'out';
		if (!editing && event.key === 'ArrowRight') return 'in';
	}
	function editKeys(
		event: KeyboardEvent & { currentTarget: HTMLInputElement | HTMLTextAreaElement }
	) {
		if (!draft || busy || event.isComposing) return;
		const field = event.currentTarget;
		const reorder = moveKey(event, true);
		if (!reorder && event.key.startsWith('Arrow')) return arrow(event, field);
		if (event.key === 'Escape') {
			event.preventDefault();
			cancel();
			return;
		}
		if (event.key === 'Enter') {
			if (field === notes && !event.shiftKey && !event.metaKey && !event.ctrlKey) return;
			event.preventDefault();
			if (event.shiftKey && field === input) focusDescription(0);
			else if (
				!draft.item &&
				!draft.text.trim() &&
				!draft.description.trim() &&
				draft.parentId &&
				!event.ctrlKey &&
				!event.metaKey
			)
				start(indent(draft, true));
			else void finish(!event.metaKey && !event.ctrlKey);
			return;
		}
		if (reorder || event.key === 'Tab') {
			const { item, text, description } = draft;
			const position = moveTarget(
				item ?? insertion ?? draft,
				reorder ?? (event.shiftKey ? 'out' : 'in')
			);
			if (!position && !reorder) return;
			event.preventDefault();
			if (!position) return;
			const options = {
				text,
				description,
				focusNotes: field === notes,
				caret: field.selectionStart ?? 0
			};
			if (!item) start(position, undefined, options);
			else {
				draft = undefined;
				void move(item, position).then((ok) =>
					start(
						ok ? position : { parentId: item.parentId },
						ok ? { ...item, parentId: position.parentId } : item,
						options
					)
				);
			}
			return;
		}
		if (
			event.key === 'Backspace' &&
			field === input &&
			!draft.text &&
			!draft.description &&
			!draft.item
		) {
			event.preventDefault();
			cancel();
		}
	}
	async function editAt(event: MouseEvent, item: OutlineEntry) {
		const button = event.currentTarget;
		const target = event.target;
		const focusNotes =
			target instanceof HTMLElement && target.id === nodeId(key(item.id) + '-description');
		const point = event.detail && document.caretPositionFromPoint?.(event.clientX, event.clientY);
		const caret =
			point &&
			target instanceof HTMLElement &&
			target.contains(point.offsetNode) &&
			point.offsetNode.nodeType === Node.TEXT_NODE
				? // Beside a short title, the nearest text can be the count of a folded row.
					point.offsetNode.parentElement?.closest('[data-row-count]')
					? item.text.length
					: point.offset
				: undefined;
		// A click on a second title can arrive while focusout is still saving the first.
		if (blurSave && (!(await blurSave) || document.activeElement !== button)) return;
		const current = byId.get(item.id);
		if (current) start({ parentId: current.parentId }, current, { focusNotes, caret });
	}
	function check(item: OutlineEntry) {
		void commit({ kind: 'check', id: item.id, checked: !item.checked });
	}
	async function remove(item: OutlineEntry) {
		const subtree = children.has(item.id);
		if (subtree && removing !== item.id) {
			removing = item.id;
			return;
		}
		const next = after(item).beforeId ?? item.parentId;
		if (await commit({ kind: 'remove', id: item.id, subtree })) {
			removing = undefined;
			focus(next);
		}
	}
	function rowKeys(event: KeyboardEvent, item: OutlineEntry) {
		if (event.isComposing) return;
		const dir = moveKey(event);
		if (dir) void move(item, moveTarget(item, dir));
		else if (event.key === 'Tab') {
			const position = moveTarget(item, event.shiftKey ? 'out' : 'in');
			if (!position) return;
			void move(item, position);
		} else if (event.key === ' ') check(item);
		else if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) check(item);
		else if (event.key === 'Enter') start(event.shiftKey ? { parentId: item.id } : after(item));
		else if (event.key === 'Delete') void remove(item);
		else if (event.key === 'F2') start({ parentId: item.parentId }, item);
		else return;
		event.preventDefault();
	}
	function menu(item: OutlineEntry): MenuItem[] {
		return [
			{ label: 'Edit', keys: ['F2'], onselect: () => start({ parentId: item.parentId }, item) },
			{
				label: item.description ? 'Edit description' : 'Add description',
				onselect: () => start({ parentId: item.parentId }, item, { focusNotes: true })
			},
			{ label: 'Add below', keys: ['enter'], onselect: () => start(after(item)) },
			{
				label: 'Add child',
				keys: ['shift', 'enter'],
				onselect: () => start({ parentId: item.id })
			},
			'separator',
			...[
				{ label: 'Indent', dir: 'in', keys: ['Tab'] },
				{ label: 'Outdent', dir: 'out', keys: ['shift', 'Tab'] },
				{ label: 'Move up', dir: 'up', keys: ['alt', '↑'] },
				{ label: 'Move down', dir: 'down', keys: ['alt', '↓'] }
			].map(({ label, dir, keys }) => {
				const position = moveTarget(item, dir);
				return { label, keys, disabled: !position, onselect: () => void move(item, position) };
			}),
			'separator',
			{ label: 'Remove', tone: 'danger', onselect: () => void remove(item) }
		];
	}
</script>

{#snippet editor()}
	<div
		data-outline-row
		data-entry={draft?.item?.id ?? ''}
		class="relative item flex-col items-stretch gap-0 pr-2 pl-8 focus-within:item-active"
		onfocusout={(e) => {
			const editor = e.currentTarget;
			if (e.relatedTarget instanceof Node && editor.contains(e.relatedTarget)) return;
			queueMicrotask(() => {
				if (editor.isConnected && !editor.contains(document.activeElement) && !blurSave) {
					blurSave = finish().finally(() => {
						blurSave = undefined;
					});
				}
			});
		}}
	>
		{#if draft?.item && children.has(draft.item.id)}
			<span
				aria-hidden="true"
				class="absolute top-2 left-2 icon-[lucide--chevron-right] size-4 text-faint"
				class:rotate-90={folds.isOpen(key(draft.item.id))}
			></span>
		{/if}
		<div class="flex h-8 items-center gap-1">
			<span
				class={[
					'size-4 shrink-0',
					draft?.item?.checked
						? 'icon-[lucide--square-check] text-ok'
						: 'icon-[lucide--square] text-muted'
				]}
			></span>
			<input
				class="mr-11 h-8 min-w-0 flex-1 bg-transparent px-1 text-base leading-8 outline-none placeholder:text-faint"
				aria-label={(draft?.item ? 'Edit ' : 'New ') + itemName}
				data-row-label
				placeholder={items.length ? 'New ' + itemName : emptyPlaceholder}
				onfocus={() => {
					if (!draft) {
						showNotes = false;
						draft = { text: '', description: '' };
					}
				}}
				maxlength="1000"
				value={draft?.text ?? ''}
				oninput={(e) => {
					if (draft) draft.text = e.currentTarget.value;
				}}
				readonly={busy}
				bind:this={input}
				onkeydown={editKeys}
			/>
		</div>
		{#if draft && showNotes}<textarea
				rows="1"
				class="mr-12 mb-1.5 ml-6 field-sizing-content resize-none bg-transparent pr-px text-sm wrap-anywhere text-muted outline-none"
				aria-label={title + ' description'}
				readonly={busy}
				value={draft.description}
				bind:this={notes}
				oninput={(e) => {
					if (draft) draft.description = e.currentTarget.value;
				}}
				onkeydown={editKeys}></textarea>{/if}
	</div>
{/snippet}
{#snippet branch(parentId?: string)}
	{#each rows(parentId) as item (item?.id ?? null)}
		{#if item}
			{@render row(item)}
		{:else}
			{@render editor()}
		{/if}
	{/each}
{/snippet}
{#snippet row(item: OutlineEntry)}
	{@const rowKey = key(item.id)}
	{@const count = children.get(item.id)?.length ?? 0}
	{@const nested = count > 0 || draft?.parentId === item.id}
	{@const open = folds.isOpen(rowKey)}

	{#if draft?.item?.id === item.id}
		{@render editor()}
	{:else}
		{@const zone = drop?.id === item.id ? drop.zone : undefined}
		<div
			role="group"
			data-entry={item.id}
			class="outline-row group/entry relative item gap-0 px-1 focus-within:item-active"
			class:described={!!item.description}
			class:item-picked={zone === 'inside'}
			class:opacity-60={dragging === item.id}
			ondragover={(e) => dragOver(e, item)}
			ondragleave={({ currentTarget, relatedTarget }) => {
				if (!(relatedTarget instanceof Node && currentTarget.contains(relatedTarget)))
					drop = undefined;
			}}
			ondrop={(e) => dropOn(e, item)}
			{@attach contextMenu(() => menu(item))}
		>
			<button
				type="button"
				data-row-label
				id={nodeId(rowKey)}
				draggable={!busy}
				ondragstart={(event) => {
					if (!event.dataTransfer) return;
					dragging = item.id;
					event.dataTransfer.effectAllowed = 'move';
					event.dataTransfer.setData('application/x-geordi-outline', item.id);
				}}
				ondragend={endDrag}
				title={item.text}
				aria-label={item.text}
				aria-describedby={item.description ? nodeId(rowKey + '-description') : undefined}
				class="order-3 min-w-0 flex-1 cursor-text px-1 text-left"
				onkeydown={(event) => rowKeys(event, item)}
				onclick={(event) => editAt(event, item)}
			>
				<span class="flex">
					<span
						class={[
							'h-8 truncate leading-8',
							item.checked ? 'text-faint line-through' : 'text-ink'
						]}
					>
						{item.text}
					</span>
					{#if count && !open}<span class="leading-8"><RowCount {count} /></span>{/if}
				</span>
				{#if item.description}<span
						id={nodeId(rowKey + '-description')}
						class={[
							'block pb-1.5 text-sm wrap-anywhere whitespace-pre-wrap',
							item.checked ? 'text-faint' : 'text-muted'
						]}
					>
						{item.description}
					</span>{/if}
			</button>
			{#if zone === 'before' || zone === 'after'}<span
					aria-hidden="true"
					class={[
						'pointer-events-none absolute start-0 end-0 z-10 h-0.5 rounded-full bg-accent',
						zone === 'before' ? '-top-px' : '-bottom-px'
					]}
				></span>{/if}
			{#if nested}
				<button
					type="button"
					aria-expanded={open}
					aria-label={(open ? 'Collapse ' : 'Expand ') + item.text}
					onclick={() => folds.setOpen(rowKey, !open)}
					class="grid size-6 shrink-0 place-items-center rounded-control hover:bg-hover"
				>
					<span
						class="disclosure-chevron icon-[lucide--chevron-right] size-4"
						class:rotate-90={open}
					></span>
				</button>
			{:else}<span class="size-6 shrink-0"></span>{/if}
			<button
				type="button"
				role="checkbox"
				aria-checked={item.checked}
				aria-label={item.text}
				onclick={() => check(item)}
				class="grid size-6 shrink-0 place-items-center rounded-control hover:bg-hover"
			>
				<span
					class={[
						'size-4',
						item.checked
							? 'icon-[lucide--square-check] text-ok'
							: 'icon-[lucide--square] text-muted'
					]}
				></span>
			</button>
			<div
				class="order-4 tools opacity-0 group-focus-within/entry:opacity-100 group-hover/entry:opacity-100"
			>
				<Button
					size="sm"
					variant="ghost"
					label={'Add child to ' + item.text}
					icon="icon-[lucide--plus]"
					onclick={() => start({ parentId: item.id })}
				/>
				<Button
					size="sm"
					variant="ghost"
					label={'Actions for ' + item.text}
					icon="icon-[lucide--ellipsis]"
					onclick={(e) => openMenu(e.currentTarget, menu(item))}
				/>
			</div>
		</div>
	{/if}
	{#if removing === item.id}
		<div class="flex items-center gap-1 pl-6 text-sm">
			Remove with children?
			<Button size="sm" onclick={() => (removing = undefined)}>Cancel</Button>
			<Button size="sm" class="text-danger" onclick={() => remove(item)}>Remove</Button>
		</div>
	{/if}
	{#if open && nested}<div data-outline-children class="outline-indent">
			{@render branch(item.id)}
		</div>{/if}
{/snippet}

<section bind:this={section} aria-label={title}>
	<OutlineNode
		rowKey={title}
		{title}
		count={children.get(undefined)?.length ?? 0}
		class="h-full font-semibold text-ink"
	>
		{#snippet actions()}
			<Button
				variant="ghost"
				size="sm"
				label={'Add ' + itemName}
				icon="icon-[lucide--plus]"
				onclick={() => start()}
			/>
		{/snippet}
		{@render branch()}
		{#if problem}<Notice>{problem}</Notice>{/if}
	</OutlineNode>
</section>

<style>
	:global(.outline-list) .outline-row.described {
		height: auto;
		align-items: flex-start;
	}
	.described > :is(button:not([data-row-label]), .tools) {
		margin-top: var(--spacing);
	}
</style>
