<script module lang="ts">
	import type { Artifacts } from '@geordi/protocol';
	import type { ChangedFiles } from '#lib/changedFiles.ts';

	/** A checkout with something in its `.context`, and what can be done with the files. */
	export type ArtifactTree = {
		tree: string;
		label: string;
		/** How much lies at the top. */
		count: number;
		/** Follows a folder in `.context`, by its path there. Call during component setup. */
		watch: (folder: string) => { readonly current?: Artifacts };
		files: ChangedFiles;
	};
</script>

<script lang="ts">
	import { untrack } from 'svelte';
	import RowLabel from '@geordi/ui/RowLabel.svelte';
	import { persisted, rowFolds } from '@geordi/ui/persisted';
	import ArtifactFolder from './ArtifactFolder.svelte';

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

	const saved = persisted<string[]>(
		untrack(() => `geordi:artifact-folds:${id}`),
		[]
	);
	// Checkouts start open, by their ID. Folders start folded, by the checkout's ID and their path.
	const folds = rowFolds(saved, (key) => !key.includes('/'));
	const grouped = $derived(trees.length > 1);
</script>

<div class="scroller py-1.5 text-sm">
	<!-- rows as in the Changes tab's tree, with a file's kind where its letter is there -->
	<ul class="grouped-rows px-2">
		{#each trees as of (of.tree)}
			{#if grouped}
				<li data-group-start>
					<div class="group item h-8 pr-2">
						<RowLabel
							title={of.label}
							hint={of.label}
							fold={folds.fold(of.tree, of.count)}
							class="h-full pr-1 font-medium reveal:[--fold-chevron-opacity:1]"
						/>
					</div>
				</li>
			{/if}
			{#if !grouped || folds.isOpen(of.tree)}
				<ArtifactFolder {of} depth={grouped ? 1 : 0} {folds} {isActive} />
			{/if}
		{/each}
	</ul>
</div>
