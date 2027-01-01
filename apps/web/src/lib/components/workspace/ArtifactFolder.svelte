<script lang="ts">
	import { untrack } from 'svelte';
	import { nearEnd, PAGE } from '@geordi/ui/near-end';
	import { fileMenu } from '#lib/file-menu.ts';
	import { contextMenu } from '#lib/ui/menu.svelte.ts';
	import ArtifactFolder from './ArtifactFolder.svelte';
	import type { ArtifactTree } from './Artifacts.svelte';

	/** The rows of an open folder in `.context`. It is followed for as long as they are there. */
	let {
		of,
		folder = '',
		depth,
		folds,
		isActive
	}: {
		of: ArtifactTree;
		/** Its path in `.context`; empty for that folder itself. */
		folder?: string;
		depth: number;
		folds: { isOpen(key: string): boolean; setOpen(key: string, open: boolean): void };
		isActive: (tree: string, path: string) => boolean;
	} = $props();

	const PICTURE = /\.(png|jpe?g|webp|gif|svg|avif)$/i;
	const listing = untrack(() => of.watch(folder));
	// nothing stands here while it loads: a line that says so would push the rows about
	const list = $derived(listing.current ?? { folders: [], files: [], cut: false });
	const rows = $derived([
		...list.folders.map((name) => ({ kind: 'folder', name })),
		...list.files.map((name) => ({ kind: 'file', name }))
	]);
	let drawn = $state(PAGE);
	const more = nearEnd(() => (drawn += PAGE));
	const inset = $derived(`${0.25 + depth}rem`);
</script>

{#if rows.length > PAGE}
	<!-- each page a part of its own: what is drawn far from the screen costs nothing -->
	{#each { length: Math.ceil(Math.min(drawn, rows.length) / PAGE) }, page (page)}
		<li class="-mx-2 px-2 render-near">
			<ul class="grouped-rows">{@render entries(rows.slice(page * PAGE, (page + 1) * PAGE))}</ul>
		</li>
	{/each}
{:else}
	{@render entries(rows)}
{/if}
{#if rows.length > drawn}
	{#key drawn}<li aria-hidden="true" class="h-px" {@attach more}></li>{/key}
{:else if list.cut}
	<li style:padding-left={inset} class="py-1.5 pr-2 text-muted">
		<span class="pl-1">Not all files are shown.</span>
	</li>
{/if}

{#snippet entries(some: typeof rows)}
	{#each some as { kind, name } (kind + ':' + name)}
		{@const inside = folder ? `${folder}/${name}` : name}
		{@const path = `.context/${inside}`}
		{#if kind === 'folder'}
			{@const key = `${of.tree}/${inside}`}
			{@const open = folds.isOpen(key)}
			<li>
				<button
					type="button"
					aria-expanded={open}
					onclick={() => folds.setOpen(key, !open)}
					title={path}
					style:padding-left={inset}
					class="item h-8 w-full gap-1 overflow-hidden pr-2 text-left whitespace-nowrap"
					{@attach contextMenu(() => fileMenu(of.files, { path, folder: true }))}
				>
					<span class="grid size-6 shrink-0 place-items-center text-muted">
						<span
							aria-hidden="true"
							class={[
								'disclosure-chevron icon-[lucide--chevron-right] size-4 transition-transform motion-reduce:transition-none',
								open && 'rotate-90'
							]}
						></span>
					</span>
					<span class="min-w-0 flex-1 truncate text-ink">{name}</span>
				</button>
			</li>
			{#if open}
				<ArtifactFolder {of} folder={inside} depth={depth + 1} {folds} {isActive} />
			{/if}
		{:else}
			{@const active = isActive(of.tree, path)}
			{@const show = () => of.files.openSource(path)}
			<li>
				<button
					type="button"
					aria-current={active || undefined}
					onclick={show}
					title={path}
					style:padding-left={inset}
					class={[
						'item h-8 w-full gap-1 overflow-hidden pr-2 text-left whitespace-nowrap',
						active && 'item-active'
					]}
					{@attach contextMenu(() => fileMenu(of.files, { path, open: show }))}
				>
					<span class="grid size-6 shrink-0 place-items-center text-muted">
						<span
							aria-hidden="true"
							class={[
								'size-4',
								PICTURE.test(name) ? 'icon-[lucide--image]' : 'icon-[lucide--file-text]'
							]}
						></span>
					</span>
					<span class="min-w-0 flex-1 truncate text-ink">{name}</span>
				</button>
			</li>
		{/if}
	{/each}
{/snippet}
