<script lang="ts">
	import { tick } from 'svelte';
	import Button from '@geordi/ui/Button.svelte';
	import OutlineNode from '@geordi/ui/OutlineNode.svelte';
	import { useOutline } from '@geordi/ui/outline';
	import { contextMenu, openMenu, type MenuItem } from '#lib/ui/menu.svelte.ts';
	import Notice from '#lib/ui/Notice.svelte';
	import { problemOf } from '#lib/problem.ts';
	import {
		emptyTodos,
		type Todo,
		type TodoChange,
		type TodoList,
		type SaveTodo
	} from '#lib/todo.ts';

	let { todos = emptyTodos, save }: { todos?: TodoList; save?: SaveTodo } = $props();
	const { folds, nodeId } = useOutline();
	const key = (id?: string) => (id ? 'todo:' + id : 'Todo');
	// A command acknowledgement can arrive before the live workspace snapshot.
	let saved = $state.raw<TodoList>();
	const items = $derived(saved && saved.version > todos.version ? saved.items : todos.items);
	const children = $derived(Map.groupBy(items, (item) => item.parentId));
	const byId = $derived(new Map(items.map((item) => [item.id, item])));
	type Position = { parentId?: string; beforeId?: string };
	type Draft = Position & { item?: Todo; text: string; description: string };
	let draft = $state<Draft>();
	let busy = $state(false);
	let problem = $state('');
	let removing = $state<string>();
	async function focus(id?: string) {
		await tick();
		document.getElementById(nodeId(key(id)))?.focus();
	}
	function after(item: Todo): Position {
		const siblings = children.get(item.parentId) ?? [];
		const index = siblings.findIndex((row) => row.id === item.id);
		return { parentId: item.parentId, beforeId: siblings[index + 1]?.id };
	}
	let input = $state<HTMLInputElement>();
	let notes = $state<HTMLTextAreaElement>();
	async function start(
		position: Position = {},
		item?: Todo,
		options: { text?: string; description?: string; focusNotes?: boolean } = {}
	) {
		const { text = item?.text ?? '', description = item?.description ?? '', focusNotes } = options;
		if (busy) return;
		removing = undefined;
		problem = '';
		folds.setOpen(key(position.parentId), true);
		draft = { ...position, item, text, description };
		await tick();
		if (focusNotes) notes?.focus();
		else {
			input?.focus();
			input?.select();
		}
	}
	async function commit(change: TodoChange) {
		if (!save || busy) return false;
		busy = true;
		problem = '';
		try {
			saved = await save(change);
			return true;
		} catch (e) {
			problem = problemOf(e, 'Could not save todo');
			return false;
		} finally {
			busy = false;
		}
	}
	async function finish(next = false) {
		if (!draft || busy) return;
		const { text, item, parentId, beforeId } = draft;
		const value = text.trim();
		const description = draft.description.trim();
		const renamed = value !== item?.text;
		const described = description !== (item?.description ?? '');
		if (!value && description) {
			problem = 'Give this todo a title.';
			input?.focus();
			return;
		}
		if (value && (renamed || described)) {
			const change: TodoChange = item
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
			await tick();
			start(item ? after(item) : { parentId, beforeId });
		} else if (next) await focus(item?.id ?? parentId);
	}
	function cancel() {
		const id = draft?.item?.id ?? draft?.parentId;
		draft = undefined;
		problem = '';
		void focus(id);
	}
	function indent(position: Position, out: boolean): Position | undefined {
		const { parentId, beforeId } = position;
		if (out) {
			const parent = parentId && byId.get(parentId);
			return parent ? after(parent) : undefined;
		}
		const siblings = children.get(parentId) ?? [];
		const index = beforeId ? siblings.findIndex((row) => row.id === beforeId) : siblings.length;
		if (index > 0) return { parentId: siblings[index - 1].id };
	}
	function moveTarget(item: Todo, direction: string) {
		const { id, parentId } = item;
		const siblings = children.get(parentId) ?? [];
		const index = siblings.findIndex((row) => row.id === item.id);
		if (direction === 'up')
			return index > 0 ? { parentId, beforeId: siblings[index - 1].id } : undefined;
		if (direction === 'down')
			return index + 1 < siblings.length ? after(siblings[index + 1]) : undefined;
		return indent({ parentId, beforeId: id }, direction === 'out');
	}
	async function move(item: Todo, position?: Position) {
		if (!position || !(await commit({ kind: 'move', id: item.id, ...position }))) return false;
		folds.setOpen(key(position.parentId), true);
		await focus(item.id);
		return true;
	}

	// Drop on a title to nest, or on its top or bottom edge to reorder.
	let dragging = $state<string>();
	let drop = $state<{ id: string; zone: 'before' | 'after' | 'inside' }>();
	function endDrag() {
		dragging = undefined;
		drop = undefined;
	}
	function dragOver(event: DragEvent & { currentTarget: HTMLDivElement }, item: Todo) {
		if (!dragging) return;
		drop = undefined;
		for (
			let row: Todo | undefined = item;
			row;
			row = row.parentId ? byId.get(row.parentId) : undefined
		)
			if (row.id === dragging) return;
		event.preventDefault();
		const { top, height } = event.currentTarget.getBoundingClientRect();
		const at = (event.clientY - top) / height;
		drop = { id: item.id, zone: at < 0.25 ? 'before' : at > 0.75 ? 'after' : 'inside' };
	}
	function dropOn(event: DragEvent, item: Todo) {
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
	function editKeys(event: KeyboardEvent) {
		if (!draft || busy || event.isComposing) return;
		if (event.key === 'Escape') {
			event.preventDefault();
			cancel();
			return;
		}
		if (event.target === notes && !(event.key === 'Enter' && (event.metaKey || event.ctrlKey)))
			return;
		if (event.key === 'Enter') {
			event.preventDefault();
			if (event.shiftKey) {
				notes?.focus();
				return;
			}
			void finish(!event.metaKey && !event.ctrlKey);
		}
		if (event.key === 'Tab' && draft.item) {
			const { item, text, description } = draft;
			const position = moveTarget(item, event.shiftKey ? 'out' : 'in');
			if (position) {
				event.preventDefault();
				draft = undefined;
				void move(item, position).then((ok) => {
					void start(ok ? position : { parentId: item.parentId }, item, { text, description });
				});
			}
			return;
		}
		if (event.key === 'Tab' && !draft.item) {
			const target = indent(draft, event.shiftKey);
			if (target) {
				event.preventDefault();
				folds.setOpen(key(target.parentId), true);
				draft = { ...target, text: draft.text, description: draft.description };
				void tick().then(() => input?.focus());
			}
		}
		if (event.key === 'Backspace' && !draft.text && !draft.description && !draft.item) {
			event.preventDefault();
			cancel();
		}
	}
	function check(item: Todo) {
		void commit({ kind: 'check', id: item.id, checked: !item.checked });
	}
	async function remove(item: Todo) {
		const subtree = children.has(item.id);
		if (subtree && removing !== item.id) {
			removing = item.id;
			return;
		}
		const next = after(item).beforeId ?? item.parentId;
		if (await commit({ kind: 'remove', id: item.id, subtree })) {
			removing = undefined;
			await focus(next);
		}
	}
	function rowKeys(event: KeyboardEvent, item: Todo) {
		if (event.isComposing) return;
		const dir = event.altKey
			? (
					{ ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'out', ArrowRight: 'in' } as Record<
						string,
						string
					>
				)[event.key]
			: undefined;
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
	function menu(item: Todo): MenuItem[] {
		return [
			{ label: 'Edit', keys: ['F2'], onselect: () => start({ parentId: item.parentId }, item) },
			{ label: 'Add below', keys: ['enter'], onselect: () => start(after(item)) },
			{
				label: 'Add child',
				keys: ['shift', 'enter'],
				onselect: () => start({ parentId: item.id })
			},
			'separator',
			...[
				['Indent', 'in'],
				['Outdent', 'out'],
				['Move up', 'up'],
				['Move down', 'down']
			].map(([label, dir]) => {
				const position = moveTarget(item, dir);
				return { label, disabled: !position, onselect: () => void move(item, position) };
			}),
			'separator',
			{ label: 'Remove', tone: 'danger', onselect: () => void remove(item) }
		];
	}
</script>

{#snippet editor()}
	{#if draft}
		<div
			class="item flex-col items-stretch gap-0 item-active pr-2 pb-1 pl-7"
			onfocusout={(e) => {
				const editor = e.currentTarget;
				if (e.relatedTarget instanceof Node && editor.contains(e.relatedTarget)) return;
				queueMicrotask(() => {
					if (editor.isConnected && !editor.contains(document.activeElement)) void finish();
				});
			}}
		>
			<div class="flex h-8 items-center gap-1">
				<span class="icon-[lucide--square] size-4 shrink-0 text-faint"></span>
				<input
					class="min-w-0 flex-1 bg-transparent px-1 text-base outline-none"
					aria-label={draft.item ? 'Edit todo' : 'New todo'}
					placeholder="New todo"
					maxlength="1000"
					value={draft.text}
					oninput={(e) => {
						if (draft) draft.text = e.currentTarget.value;
					}}
					readonly={busy}
					bind:this={input}
					onkeydown={editKeys}
				/>
			</div>
			<textarea
				rows="1"
				class="ml-6 field-sizing-content resize-none bg-transparent text-sm text-muted outline-none placeholder:text-faint"
				aria-label="Todo description"
				placeholder="Add a description…"
				readonly={busy}
				value={draft.description}
				bind:this={notes}
				oninput={(e) => {
					if (draft) draft.description = e.currentTarget.value;
				}}
				onkeydown={editKeys}></textarea>
		</div>
	{/if}
{/snippet}
{#snippet branch(parentId?: string)}
	{#each children.get(parentId) ?? [] as item (item.id)}
		{@const rowKey = key(item.id)}
		{@const nested = children.has(item.id) || draft?.parentId === item.id}
		{@const open = folds.isOpen(rowKey)}
		{#if draft && !draft.item && draft.parentId === parentId && draft.beforeId === item.id}{@render editor()}{/if}
		{#if draft?.item?.id === item.id}
			{@render editor()}
		{:else}
			{@const zone = drop?.id === item.id ? drop.zone : undefined}
			<div
				role="group"
				class="outline-row group/todo relative item gap-0 pr-1 focus-within:item-active"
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
						event.dataTransfer.setData('application/x-geordi-todo', item.id);
					}}
					ondragend={endDrag}
					title={item.text}
					aria-label={item.text}
					aria-describedby={item.description ? nodeId(rowKey + '-description') : undefined}
					class="order-3 min-w-0 flex-1 px-1 text-left"
					onkeydown={(event) => rowKeys(event, item)}
					onclick={(event) =>
						start({ parentId }, item, {
							focusNotes:
								event.target instanceof HTMLElement &&
								event.target.id === nodeId(rowKey + '-description')
						})}
				>
					<span
						class={[
							'block h-8 truncate leading-8',
							item.checked ? 'text-faint line-through' : 'text-ink'
						]}
					>
						{item.text}
					</span>
					{#if item.description}<span
							id={nodeId(rowKey + '-description')}
							class="block pb-1.5 text-sm wrap-anywhere whitespace-pre-wrap text-muted"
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
					class="order-4 tools opacity-0 group-focus-within/todo:opacity-100 group-hover/todo:opacity-100"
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
		{#if open && nested}<div data-outline-children class="pl-4">{@render branch(item.id)}</div>{/if}
	{/each}
	{#if draft && !draft.item && draft.parentId === parentId && !draft.beforeId}{@render editor()}{/if}
{/snippet}

<section aria-label="Todo">
	<OutlineNode rowKey="Todo" title="Todo" class="h-full font-semibold text-ink" indent="pl-3">
		{#snippet actions()}
			<Button
				variant="ghost"
				size="sm"
				label="Add todo"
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
