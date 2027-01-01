<script module lang="ts">
	import type { Artifacts } from '@geordi/protocol';
	import type { ChangedFiles } from '#lib/changedFiles.ts';

	/** A checkout with files in its `.context`, and what can be done with them. */
	export type ArtifactTree = { tree: string; label: string; list: Artifacts; files: ChangedFiles };
</script>

<script lang="ts">
	import { untrack } from 'svelte';
	import FittedPath from '@geordi/ui/FittedPath.svelte';
	import RowLabel from '@geordi/ui/RowLabel.svelte';
	import { persisted, rowFolds } from '@geordi/ui/persisted';
	import { fileTree, treeRows } from '@geordi/ui/tree';
	import { fileMenu } from '#lib/file-menu.ts';
	import { contextMenu } from '#lib/ui/menu.svelte.ts';

	/** What a team made on the side: the files in `.context` of its checkouts, to look at. */
	let {
		id,
		trees,
		isActive
	}: {
		/** The team, whose open folders this browser remembers. */
		id: string;
		trees: ArtifactTree[];
		/** Whether this file is the one on screen. */
		isActive: (tree: string, path: string) => boolean;
	} = $props();

	const ROOT = '.context/';
	const PICTURE = /\.(png|jpe?g|webp|gif|svg|avif)$/i;
	const saved = persisted<string[]>(
		untrack(() => `geordi:artifact-folds:${id}`),
		[]
	);
	const dirKey = (tree: string, path: string) => `${tree}/${path}`;
	// Checkouts start open, folders folded.
	const folds = rowFolds(saved, (key) => !key.includes('/'));

	const rowsOf = ({ tree, list }: ArtifactTree, depth: number) =>
		treeRows(
			// The list is newest first. Kept in that order, a folder is where its newest file is.
			fileTree(
				list.files.map((file) => ({ ...file, path: file.path.slice(ROOT.length) })),
				null
			),
			{ has: (path) => !folds.isOpen(dirKey(tree, path)) },
			depth
		);

	/** A row can stand for several folders in one. They fold together, so that it stays as it is
	 * when a file appears in one of the outer ones. */
	function toggle(
		tree: string,
		{ path, name, open }: { path: string; name: string; open?: boolean }
	) {
		const parts = path.split('/');
		for (let i = 0; i < name.split('/').length; i++)
			folds.setOpen(dirKey(tree, parts.slice(0, parts.length - i).join('/')), !open);
	}

	const inset = (depth: number) => `${0.25 + depth}rem`;
	const sizes = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });
	function sizeOf(bytes: number) {
		if (bytes < 1000) return `${bytes} bytes`;
		return bytes < 1e6 ? `${sizes.format(bytes / 1e3)} kB` : `${sizes.format(bytes / 1e6)} MB`;
	}
</script>

<div class="scroller py-1.5 text-sm">
	<!-- rows as in the Changes tab's tree, with a file's kind where its letter is there -->
	<ul class="grouped-rows px-2">
		{#each trees as each (each.tree)}
			{@const { tree, label, list, files } = each}
			{@const grouped = trees.length > 1}
			{@const open = !grouped || folds.isOpen(tree)}
			{#if grouped}
				<li data-group-start>
					<div class="group item h-8 pr-2">
						<RowLabel
							title={label}
							hint={label}
							fold={folds.fold(tree, list.files.length)}
							class="h-full pr-1 font-medium reveal:[--fold-chevron-opacity:1]"
						/>
					</div>
				</li>
			{/if}
			{#each open ? rowsOf(each, grouped ? 1 : 0) : [] as row (row.kind + ':' + row.path)}
				{@const path = ROOT + row.path}
				<li>
					{#if row.kind === 'dir'}
						<button
							type="button"
							aria-label={row.name}
							aria-expanded={row.open}
							onclick={() => toggle(tree, row)}
							title={path}
							style:padding-left={inset(row.depth)}
							class="item h-8 w-full gap-1 overflow-hidden pr-2 text-left whitespace-nowrap"
							{@attach contextMenu(() => fileMenu(files, { path, folder: true }))}
						>
							<span class="grid size-6 shrink-0 place-items-center text-muted">
								<span
									aria-hidden="true"
									class={[
										'disclosure-chevron icon-[lucide--chevron-right] size-4 transition-transform motion-reduce:transition-none',
										row.open && 'rotate-90'
									]}
								></span>
							</span>
							<FittedPath path={row.name} />
						</button>
					{:else}
						{@const active = isActive(tree, path)}
						{@const show = () => files.openSource(path)}
						<button
							type="button"
							aria-current={active || undefined}
							onclick={show}
							title={[
								path,
								new Date(row.file.modified).toLocaleString(),
								sizeOf(row.file.size)
							].join('\n')}
							style:padding-left={inset(row.depth)}
							class={[
								'item h-8 w-full gap-1 overflow-hidden pr-2 text-left whitespace-nowrap',
								active && 'item-active'
							]}
							{@attach contextMenu(() => fileMenu(files, { path, open: show }))}
						>
							<span class="grid size-6 shrink-0 place-items-center text-muted">
								<span
									aria-hidden="true"
									class={[
										'size-4',
										PICTURE.test(path) ? 'icon-[lucide--image]' : 'icon-[lucide--file-text]'
									]}
								></span>
							</span>
							<span class="min-w-0 flex-1 truncate text-ink">{row.name}</span>
						</button>
					{/if}
				</li>
			{/each}
			{#if open && list.cut}
				<li class="px-2 py-1.5 text-muted">Not all files are shown.</li>
			{/if}
		{/each}
	</ul>
</div>
