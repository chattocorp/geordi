<script lang="ts">
	import { pullTitles } from '@geordi/ui/references';
	const pulls = pullTitles();
	import { decorateReferences } from './reference-icons.ts';
	import { referenceMenu } from './editor-references.svelte.ts';
	const references = referenceMenu();
	import { flushSync, onDestroy } from 'svelte';
	import type { Attachment } from 'svelte/attachments';
	import Button from '@geordi/ui/Button.svelte';
	import OutlineNode from '@geordi/ui/OutlineNode.svelte';
	import RowCount from '@geordi/ui/RowCount.svelte';
	import { navigateOutline, useOutline } from '@geordi/ui/outline';
	import { contextMenu, openMenu, type MenuItem } from '#lib/ui/menu.svelte.ts';
	import Notice from '#lib/ui/Notice.svelte';
	import { OutlineField, type Caret } from './outline-field.ts';
	import { plainTitle, renderDescription, renderTitle } from './outline-text.ts';
	import { problemOf } from '#lib/problem.ts';
	import {
		emptyOutline,
		openItems,
		outlineTree,
		type DropZone,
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
		hideCompleted = $bindable(false),
		save
	}: {
		title: string;
		itemName: string;
		emptyPlaceholder?: string;
		list?: OutlineList;
		/** Leave out checked items and everything below them. */
		hideCompleted?: boolean;
		save?: SaveOutline;
	} = $props();
	const { folds, nodeId } = useOutline();
	const key = (id?: string) => (id ? title.toLowerCase() + ':' + id : title);
	// A command acknowledgement can arrive before the live workspace snapshot.
	let saved = $state.raw<OutlineList>();
	const items = $derived(saved && saved.version > list.version ? saved.items : list.items);
	type Draft = Position & { item?: OutlineEntry; title: OutlineField; notes?: OutlineField };
	let draft = $state.raw<Draft>();
	const all = $derived(outlineTree(items));
	// What is shown. Rows are placed and moved among these, so every move is seen.
	// The item being edited, or the one getting a new child, stays when an agent checks it or its parents.
	const shown = $derived(
		hideCompleted ? openItems(items, draft?.item?.id ?? draft?.parentId) : items
	);
	const { children, byId, after, indent, moveTarget, nearby, isWithin, dropTarget } = $derived(
		outlineTree(shown)
	);
	// Where the item being edited is now. The draft keeps the text it had, to detect conflicts.
	const editing = $derived(draft?.item && (byId.get(draft.item.id) ?? draft.item));
	const canHide = $derived(items.some((item) => item.checked));
	let busy = $state(false);
	// A row that moves takes the focus out of its editor for a moment.
	let moving = false;
	let blurSave: Promise<boolean | undefined> | undefined;
	// A new row has its own key, independent of the sibling it precedes.
	// If that sibling is hidden, precede the next one shown. If it moves away or disappears,
	// append under the same parent.
	const insertion = $derived.by(() => {
		if (!draft || draft.item) return;
		const { parentId, beforeId } = draft;
		const siblings = all.children.get(parentId) ?? [];
		const index = siblings.findIndex((row) => row.id === beforeId);
		const next = index < 0 ? undefined : siblings.slice(index).find((row) => byId.has(row.id));
		return { parentId, beforeId: next?.id };
	});
	/** The item that the row being edited is under. */
	const under = $derived(all.byId.get((editing ?? insertion)?.parentId ?? ''));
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
	/** Focus the first of these rows that is there. */
	function focus(ids: (string | undefined)[]) {
		flushSync();
		for (const id of ids) {
			const row = document.getElementById(nodeId(key(id)));
			if (row) return row.focus();
		}
	}
	let section: HTMLElement;
	// Rows at rest and their editors share these, so that text stays where it is.
	const titleClass = 'rich-text h-8 px-1 text-base leading-8';
	const notesClass = 'rich-text px-1 pb-1.5 text-sm wrap-anywhere';
	function field(kind: 'title' | 'description', text: string, item?: OutlineEntry) {
		const isTitle = kind === 'title';
		return new OutlineField(kind, {
			menu: references,
			text,
			label: isTitle ? (item ? 'Edit ' : 'New ') + itemName : title + ' description',
			placeholder: isTitle ? placeholder : undefined,
			class: isTitle
				? titleClass + ' text-ink overflow-x-auto scrollbar-none *:whitespace-pre outline-none'
				: notesClass + ' text-muted outline-none',
			busy: () => busy,
			onkeydown: editKeys
		});
	}
	const placeholder = $derived(items.length ? 'New ' + itemName : emptyPlaceholder);
	const show =
		(field: OutlineField): Attachment<HTMLElement> =>
		(node) =>
			node.append(field.element);
	function close() {
		const { title, notes } = draft ?? {};
		draft = undefined;
		flushSync();
		title?.destroy();
		notes?.destroy();
	}
	onDestroy(() => {
		draft?.title.destroy();
		draft?.notes?.destroy();
	});
	function start(
		position: Position = {},
		item?: OutlineEntry,
		{ focusNotes, caret = focusNotes ? 'end' : 'all' }: { focusNotes?: boolean; caret?: Caret } = {}
	) {
		if (busy) return;
		close();
		removing = undefined;
		problem = '';
		folds.setOpen(key(position.parentId), true);
		draft = {
			...position,
			item,
			title: field('title', item?.text ?? '', item),
			notes:
				focusNotes || item?.description
					? field('description', item?.description ?? '', item)
					: undefined
		};
		// Focus before the next keydown, even when keys repeat.
		flushSync();
		(focusNotes ? draft.notes : draft.title)?.focus(caret);
	}
	function edit(item: OutlineEntry, options?: { focusNotes?: boolean; caret?: Caret }) {
		start({ parentId: item.parentId }, item, options);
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
		const { item } = draft;
		const { parentId, beforeId } = insertion ?? draft;
		const value = draft.title.text;
		const description = draft.notes?.text ?? '';
		const renamed = value !== item?.text;
		const described = description !== (item?.description ?? '');
		if (!value && description) {
			problem = 'Give this ' + itemName + ' a title.';
			draft.title.focus('end');
			return;
		}
		if (value.length > 1000) {
			problem = 'Keep the title under 1,000 characters. Details fit in the description.';
			draft.title.focus();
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
		// Closing can hide the item. Look around it first.
		const first = item && folds.isOpen(key(item.id)) && children.get(item.id)?.[0];
		const below = first
			? { parentId: first.parentId, beforeId: first.id }
			: editing
				? after(editing)
				: { parentId, beforeId };
		const around = nearby(item?.id ?? parentId);
		close();
		if (next && value) start(below);
		else if (next) focus(around);
		return true;
	}
	function cancel() {
		const around = nearby(draft?.item?.id ?? draft?.parentId);
		close();
		problem = '';
		focus(around);
	}
	async function move(item: OutlineEntry, position?: Position) {
		if (!position || !(await commit({ kind: 'move', id: item.id, ...position }))) return false;
		folds.setOpen(key(position.parentId), true);
		focus([item.id]);
		return true;
	}

	// Drop on a title to nest, or on its top or bottom edge to reorder.
	let dragging = $state<string>();
	let drop = $state<{ id: string; zone: DropZone }>();
	function endDrag() {
		dragging = undefined;
		drop = undefined;
	}
	function dragOver(event: DragEvent & { currentTarget: HTMLDivElement }, item: OutlineEntry) {
		if (!dragging) return;
		drop = undefined;
		if (isWithin(item, dragging)) return;
		event.preventDefault();
		const { top, height } = event.currentTarget.getBoundingClientRect();
		const at = (event.clientY - top) / height;
		drop = { id: item.id, zone: at < 0.25 ? 'before' : at > 0.75 ? 'after' : 'inside' };
	}
	function dropOn(event: DragEvent, item: OutlineEntry) {
		if (!dragging || drop?.id !== item.id) return;
		event.preventDefault();
		const from = byId.get(dragging);
		const target = dropTarget(dragging, item, drop.zone);
		endDrag();
		if (from) void move(from, target);
	}
	// Move the row being edited. Its editors keep their text, caret and history.
	async function moveDraft(position: Position, field: OutlineField) {
		if (!draft) return;
		const { item } = draft;
		moving = true;
		const moved = !item || (await commit({ kind: 'move', id: item.id, ...position }));
		if (moved && draft) {
			const { parentId, beforeId } = position;
			folds.setOpen(key(parentId), true);
			draft = { ...draft, parentId, beforeId };
		}
		flushSync();
		field.focus();
		// Let the row that lost the focus on its way look where it is now.
		await Promise.resolve();
		moving = false;
	}
	// Use the rendered order so folds and the unsaved insertion point count exactly once.
	async function adjacent(step: number, caret: Caret) {
		const rows = Array.from(section.querySelectorAll<HTMLElement>('[data-entry]'));
		const index = rows.findIndex((row) => row.contains(document.activeElement));
		const ahead = step < 0 ? rows.slice(0, index).reverse() : rows.slice(index + 1);
		const ids = ahead.map((row) => row.dataset.entry!);
		if (!ids.length || !(await finish())) return;
		// Finishing can hide the item and the parents it kept.
		const next = ids.find((id) => byId.has(id));
		const item = next && byId.get(next);
		if (item) edit(item, { focusNotes: step < 0 && !!item.description, caret });
		else focus([undefined]);
	}
	function focusDescription(caret: Caret) {
		if (!draft) return;
		if (!draft.notes) {
			draft = { ...draft, notes: field('description', '', draft.item) };
			flushSync();
		}
		draft.notes?.focus(caret);
	}
	function arrow(event: KeyboardEvent, field: OutlineField) {
		if (!draft || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return;
		const { title, notes } = draft;
		const back = event.key === 'ArrowLeft' || event.key === 'ArrowUp';
		if (!items.length && !notes && title.empty && /Up|Down/.test(event.key)) {
			const outline = section.closest<HTMLElement>('.outline-list');
			if (outline) return navigateOutline(outline, event);
		}
		const caret = field.leaves(event.key);
		if (!caret) return;
		event.preventDefault();
		if (back && field === notes) title.focus(caret);
		else if (!back && field === title && notes) notes.focus(caret);
		else void adjacent(back ? -1 : 1, caret);
	}
	function moveKey(event: KeyboardEvent, editing = false) {
		if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
		if (event.key === 'ArrowUp') return 'up';
		if (event.key === 'ArrowDown') return 'down';
		if (!editing && event.key === 'ArrowLeft') return 'out';
		if (!editing && event.key === 'ArrowRight') return 'in';
	}
	function editKeys(event: KeyboardEvent, field: OutlineField) {
		if (!draft || busy || event.isComposing) return;
		const { title, notes } = draft;
		const blank = !draft.item && title.empty && (!notes || notes.empty);
		const reorder = moveKey(event, true);
		if (!reorder && event.key.startsWith('Arrow')) return arrow(event, field);
		if (event.key === 'Escape') {
			event.preventDefault();
			cancel();
		} else if (event.key === 'Enter') {
			if (field === notes && !event.shiftKey && !event.metaKey && !event.ctrlKey) return;
			event.preventDefault();
			if (event.shiftKey && field === title) focusDescription('start');
			else if (blank && draft.parentId && !event.ctrlKey && !event.metaKey)
				start(indent(draft, true));
			else void finish(!event.metaKey && !event.ctrlKey);
		} else if (reorder || event.key === 'Tab') {
			const position = moveTarget(
				editing ?? insertion ?? draft,
				reorder ?? (event.shiftKey ? 'out' : 'in')
			);
			if (!position && !reorder) return;
			event.preventDefault();
			if (position) void moveDraft(position, field);
		} else if (event.key === 'Backspace' && field === title && blank) {
			event.preventDefault();
			cancel();
		}
	}
	async function editAt(event: MouseEvent, item: OutlineEntry) {
		// Links open.
		if (!(event.target instanceof Element) || event.target.closest('a')) return;
		const row = document.getElementById(nodeId(key(item.id)));
		const text = event.target.closest('[data-text]');
		const box = text?.getBoundingClientRect();
		const focusNotes = text?.id === nodeId(key(item.id) + '-description');
		const caret = box && { dx: event.clientX - box.left, dy: event.clientY - box.top };
		row?.focus({ preventScroll: true });
		// A click on a second title can arrive while focusout is still saving the first.
		if (blurSave && (!(await blurSave) || document.activeElement !== row)) return;
		const current = byId.get(item.id);
		if (current) edit(current, { focusNotes, caret });
	}
	async function check(item: OutlineEntry) {
		// Its own state would not show.
		if (all.isImplied(item)) return;
		const around = nearby(item.id);
		if (!(await commit({ kind: 'check', id: item.id, checked: !item.checked }))) return;
		flushSync();
		// The row took the focus with it.
		if (!byId.has(item.id) && document.activeElement === document.body) focus(around);
	}
	async function remove(item: OutlineEntry) {
		const subtree = all.children.has(item.id);
		if (subtree && removing !== item.id) {
			removing = item.id;
			return;
		}
		const around = nearby(item.id);
		if (await commit({ kind: 'remove', id: item.id, subtree })) {
			removing = undefined;
			focus(around);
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
		} else if (event.key === ' ') void check(item);
		else if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) void check(item);
		else if (event.key === 'Enter') start(event.shiftKey ? { parentId: item.id } : after(item));
		else if (event.key === 'Delete') void remove(item);
		else if (event.key === 'F2') edit(item);
		else return;
		event.preventDefault();
	}
	function menu(item: OutlineEntry): MenuItem[] {
		return [
			{ label: 'Edit', keys: ['F2'], onselect: () => edit(item) },
			{
				label: item.description ? 'Edit description' : 'Add description',
				onselect: () => edit(item, { focusNotes: true })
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

{#snippet checkbox(checked = false, implied = false)}
	<span
		class={[
			'size-4 shrink-0',
			checked || implied ? 'icon-[lucide--square-check]' : 'icon-[lucide--square]',
			implied ? 'text-faint' : checked ? 'text-ok' : 'text-muted'
		]}
	></span>
{/snippet}
{#snippet editor()}
	<div
		data-outline-row
		data-entry={draft?.item?.id ?? ''}
		class="relative item flex-col items-stretch gap-0 pr-2 pl-8 focus-within:item-active"
		onfocusout={(e) => {
			const editor = e.currentTarget;
			if (e.relatedTarget instanceof Node && editor.contains(e.relatedTarget)) return;
			queueMicrotask(() => {
				if (
					!moving &&
					editor.isConnected &&
					!editor.contains(document.activeElement) &&
					!blurSave
				) {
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
			{@render checkbox(editing?.checked, under ? all.isCompleted(under) : false)}
			{#if draft}
				<div class="mr-11 min-w-0 flex-1 pr-px" {@attach show(draft.title)}></div>
			{:else}
				<!-- An empty list shows where to type. The editor takes over with the focus. -->
				<input
					class="mr-11 h-8 min-w-0 flex-1 bg-transparent px-1 text-base leading-8 outline-none placeholder:text-faint"
					aria-label={'New ' + itemName}
					data-row-label
					{placeholder}
					onfocus={() => start()}
				/>
			{/if}
		</div>
		{#if draft?.notes}<div class="mr-11 ml-5 pr-px" {@attach show(draft.notes)}></div>{/if}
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
	{@const nested = count > 0 || insertion?.parentId === item.id}
	{@const open = folds.isOpen(rowKey)}
	{@const name = plainTitle(item.text)}
	{@const implied = all.isImplied(item)}
	{@const completed = item.checked || implied}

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
			<!-- The row's own control lies beneath the text, whose links stay links. -->
			<button
				type="button"
				data-row-label
				id={nodeId(rowKey)}
				aria-label={name}
				aria-describedby={item.description ? nodeId(rowKey + '-description') : undefined}
				class="absolute inset-0 cursor-text rounded-control"
				onkeydown={(event) => rowKeys(event, item)}
				onclick={(event) => editAt(event, item)}
			></button>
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
					aria-label={(open ? 'Collapse ' : 'Expand ') + name}
					onclick={() => folds.setOpen(rowKey, !open)}
					class="relative grid size-6 shrink-0 place-items-center rounded-control hover:bg-hover"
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
				aria-checked={completed}
				aria-disabled={implied}
				disabled={implied}
				aria-label={name}
				onclick={() => check(item)}
				class="relative grid size-6 shrink-0 place-items-center rounded-control enabled:hover:bg-hover"
			>
				{@render checkbox(item.checked, implied)}
			</button>
			<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
			<div
				class="relative min-w-0 flex-1 cursor-text"
				draggable={!busy}
				ondragstart={(event) => {
					if (!event.dataTransfer) return;
					dragging = item.id;
					event.dataTransfer.effectAllowed = 'move';
					event.dataTransfer.setData('application/x-geordi-outline', item.id);
				}}
				ondragend={endDrag}
				onclick={(event) => editAt(event, item)}
			>
				<!-- eslint-disable svelte/no-at-html-tags -- markdown-it escapes raw HTML -->
				<!-- The count belongs to the text's area: a click on it edits the title at its end. -->
				<div data-text class="flex">
					<div
						title={name}
						{@attach (node) => {
							void item.text;
							return decorateReferences(node, pulls?.());
						}}
						class={[
							titleClass,
							'truncate pr-0',
							completed ? 'text-faint line-through' : 'text-ink'
						]}
					>
						{@html renderTitle(item.text)}
					</div>
					{#if count && !open}<span class="text-base leading-8"><RowCount {count} /></span>{/if}
				</div>
				{#if item.description}<div
						data-text
						id={nodeId(rowKey + '-description')}
						{@attach (node) => {
							void item.description;
							return decorateReferences(node, pulls?.());
						}}
						class={[notesClass, completed ? 'text-faint' : 'text-muted']}
					>
						{@html renderDescription(item.description)}
					</div>{/if}
				<!-- eslint-enable svelte/no-at-html-tags -->
			</div>
			<div
				class="relative tools opacity-0 group-focus-within/entry:opacity-100 group-hover/entry:opacity-100"
			>
				<Button
					size="sm"
					variant="ghost"
					label={'Add child to ' + name}
					icon="icon-[lucide--plus]"
					onclick={() => start({ parentId: item.id })}
				/>
				<Button
					size="sm"
					variant="ghost"
					label={'Actions for ' + name}
					icon="icon-[lucide--ellipsis]"
					onclick={(e) => openMenu(e.currentTarget, menu(item))}
				/>
			</div>
		</div>
	{/if}
	{#if removing === item.id}
		<div class="flex items-center gap-1 pl-6 text-sm">
			{children.has(item.id) ? 'Remove with children?' : 'Remove with completed children?'}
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
			{#if canHide}
				<Button
					variant="ghost"
					size="sm"
					label={hideCompleted ? 'Show completed' : 'Hide completed'}
					icon={hideCompleted ? 'icon-[lucide--eye-off]' : 'icon-[lucide--eye]'}
					onclick={() => (hideCompleted = !hideCompleted)}
				/>
			{/if}
			<Button
				variant="ghost"
				size="sm"
				label={'Add ' + itemName}
				icon="icon-[lucide--plus]"
				onclick={() => start()}
			/>
		{/snippet}
		{@render branch()}
		{#if items.length && !shown.length && (!insertion || insertion.parentId)}
			<p class="px-2 py-1 font-normal text-muted">All completed</p>
		{/if}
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
