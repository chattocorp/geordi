<script lang="ts">
	import { inOutline } from './outline.ts';
	import Button from './Button.svelte';
	import Segmented from './Segmented.svelte';
	import Loading from './Loading.svelte';
	import DiffStat from './DiffStat.svelte';
	import FittedPath from './FittedPath.svelte';
	import RowLabel from './RowLabel.svelte';
	import ViewedToggle from './ViewedToggle.svelte';
	import type { Attachment } from 'svelte/attachments';
	import type { Snippet } from 'svelte';
	import { fileTree, treeRows, type TreeRow } from './tree.ts';
	import { bySection, type Section } from './sections.ts';
	import type { Changes, FileChange, RepoSection } from '@geordi/protocol';

	type View = 'list' | 'tree';
	type Folds = { sections: string[]; dirs: string[] };

	type Props = {
		/**
		 * How the workspace's files and its pull request stand, kept up to date by the forge
		 * (see `getWorkspace`). `null` until first loaded.
		 */
		git: {
			changes: Changes | Pick<Changes, 'files' | 'comparisonTarget'> | null;
			unavailable: string | null;
		} | null;
		/** Chooses which set of changes this pane shows. */
		scope?: Snippet;
		/**
		 * Whether it sits under a section's heading, not in a sheet of its own: its rows reach
		 * the edges, so that their signs and names line up with the heading's.
		 */
		flush?: boolean;
		/** The branch of a worktree that was removed outside Geordi, if that is what happened. */
		gone?: string | null;
		/** The file whose diff is visible in the selected scope. */
		activePath?: string;
		onopen(path: string): void;
		onopencombined?: () => void;
		combinedHref?: string;
		/** The files as one list, in Git's order, or arranged in their directories. */
		view?: View;
		/**
		 * The branch the changes are compared with, if it is to be more than its name: a choice,
		 * looking like the name does (a button padded as a tool is, its sign first).
		 */
		target?: Snippet<[string]>;
		/** The repository's sections (from its `.geordi.yml`): the files are grouped by them. */
		sections?: RepoSection[];
		/** Where a picture in the worktree is shown from (a section's icon), by its path. */
		picture?: (path: string) => string;
		/**
		 * What is folded shut: sections by their path (`''` for Other), directories of the tree
		 * by theirs. Everything is open to begin with.
		 */
		folds?: Folds;
		/**
		 * Whether a file, as it is now, was marked as viewed (FDR-023). Given with `onviewed`,
		 * each file can be marked; a viewed one reads as put aside.
		 */
		viewed?: (file: FileChange) => boolean;
		onviewed?: (file: FileChange, viewed: boolean) => void;
	};
	const outline = inOutline();
	let {
		git,
		scope,
		flush = false,
		gone = null,
		activePath,
		onopen,
		onopencombined,
		combinedHref,
		view = $bindable('list'),
		target,
		sections = [],
		picture,
		folds = $bindable({ sections: [], dirs: [] }),
		viewed,
		onviewed
	}: Props = $props();

	const files = $derived(git?.changes?.files ?? []);
	/** Whether there are files to list, and so a choice of how to show them. */
	const listed = $derived(!gone && !git?.unavailable && files.length > 0);
	type File = (typeof files)[number];
	const folded = $derived(new Set(folds.dirs));
	/** Folds `key` of `kind` shut, or opens it. */
	const toggle = (kind: keyof Folds, key: string) =>
		(folds = {
			...folds,
			[kind]: folds[kind].includes(key)
				? folds[kind].filter((other) => other !== key)
				: [...folds[kind], key]
		});

	/** The lines added and removed in these files, together; a binary file has none to count. */
	const linesOf = (entries: File[]) => ({
		added: entries.reduce((sum, file) => sum + (file.added ?? 0), 0),
		removed: entries.reduce((sum, file) => sum + (file.removed ?? 0), 0)
	});

	/** The files by the repository's sections; shown so only where there are two. */
	const groups = $derived(bySection(files, sections));
	/**
	 * Every line there is to draw, in order: a section's heading, then (unless it is folded)
	 * its files as a list or a tree. A tree within a section starts a level in, under the
	 * section's title.
	 */
	type Row =
		| { kind: 'section'; key: string; group: Section<File>; open: boolean }
		| { kind: 'entry'; key: string; file: File }
		| (TreeRow<File> & { key: string });
	const rowsOf = (entries: File[], level = 0): Row[] =>
		view === 'tree'
			? treeRows(fileTree(entries), folded, level).map((row) => ({
					...row,
					key: `${row.kind}:${row.path}`
				}))
			: entries.map((file) => ({ kind: 'entry', key: `entry:${file.path}`, file }));
	const rows = $derived(
		groups.length > 1
			? groups.flatMap((group): Row[] => {
					const open = !folds.sections.includes(group.path ?? '');
					return [
						{ kind: 'section', key: `section:${group.path ?? ''}`, group, open },
						...(open ? rowsOf(group.files, 1) : [])
					];
				})
			: rowsOf(files)
	);

	/**
	 * A branch may change thousands of files: rows are drawn some hundred at a time, more as
	 * the end of what is drawn comes near. (Not a virtualized list: one broke as the page
	 * rendered another workspace in the background.)
	 */
	const PAGE = 200;
	let drawn = $state(PAGE);
	// shown another way, it starts again from the top
	$effect.pre(() => {
		void view;
		drawn = PAGE;
	});
	const more: Attachment<HTMLElement> = (node) => {
		const observer = new IntersectionObserver(
			(entries) => {
				if (entries.some((entry) => entry.isIntersecting)) drawn += PAGE;
			},
			{ root: node.closest('.scroller'), rootMargin: '600px' }
		);
		observer.observe(node);
		return () => observer.disconnect();
	};
	const views: { value: View; label: string; icon: string }[] = [
		{ value: 'list', label: 'As a list', icon: 'icon-[lucide--list]' },
		{ value: 'tree', label: 'As a tree', icon: 'icon-[lucide--list-tree]' }
	];

	/** How far a row is indented, `depth` levels into the tree (as a task group's tasks are). */
	const inset = (depth: number) => `${0.25 + depth}rem`;
	const dirOf = (path: string) => path.slice(0, path.lastIndexOf('/') + 1);

	/** Git's letter for what became of a file, and what that means in words. */
	function flag(file: File): { letter: string; tone: string; means: string } {
		switch (file.status) {
			case 'added':
				return { letter: 'A', tone: 'text-ok', means: 'Added' };
			case 'deleted':
				return { letter: 'D', tone: 'text-danger', means: 'Deleted' };
			case 'renamed': {
				// the same name in another place is a move; Git calls both a rename
				const from = file.from ?? '';
				const moved = from.slice(dirOf(from).length) === file.path.slice(dirOf(file.path).length);
				return {
					letter: 'R',
					tone: 'text-muted',
					means: `${moved ? 'Moved' : 'Renamed'} from ${from}`
				};
			}
			default:
				return { letter: 'M', tone: 'text-muted', means: 'Modified' };
		}
	}
</script>

<section class={outline ? undefined : 'flex min-h-0 flex-1 flex-col text-sm'} aria-label="Changes">
	{#if !outline && (listed || scope)}
		<!-- the branch's sign and name line up with the files' letters and names below -->
		<div class={['flex shrink-0 items-center gap-2', flush ? 'min-h-8 pr-1' : 'px-2 pt-1.5']}>
			<div class="flex min-w-0 flex-1 items-center">
				{@render scope?.()}
				{#if listed && git?.changes?.comparisonTarget}
					{@const name = git.changes.comparisonTarget}
					{#if target}
						{@render target(name)}
					{:else}
						<span
							class="inline-flex h-8 min-w-0 items-center gap-1 px-1 text-muted"
							title="Compared with {name}"
						>
							<span class="grid size-6 shrink-0 place-items-center">
								<span class="icon-[lucide--git-compare] size-4"></span>
							</span>
							<span class="truncate text-ink">{name}</span>
						</span>
					{/if}
				{/if}
			</div>
			{#if listed}
				<div class="tools">
					{#if onopencombined}
						<Button
							variant="ghost"
							size={flush ? 'sm' : 'md'}
							icon="icon-[lucide--files]"
							label="Open combined diff"
							href={combinedHref}
							onclick={(event) => {
								if (combinedHref) {
									if (
										event.metaKey ||
										event.ctrlKey ||
										event.shiftKey ||
										event.altKey ||
										event.button
									)
										return;
									event.preventDefault();
								}
								onopencombined?.();
							}}
						/>
					{/if}
					<Segmented
						size={flush ? 'sm' : 'md'}
						label="Show the changes"
						icons
						bind:value={view}
						options={views}
					/>
				</div>
			{/if}
		</div>
	{/if}
	<div class={outline ? undefined : ['scroller', flush ? 'overflow-x-hidden' : 'py-1.5']}>
		{#if gone}
			<!-- what happened, calmly; the way out is in the workspace's title bar -->
			<div class="space-y-1.5 px-3.5 py-2 text-muted">
				<p class="font-medium text-ink">The worktree was removed outside Geordi.</p>
				<p>
					Restoring it, or simply your next message, brings back everything committed on
					{gone}. Changes that weren't committed are gone.
				</p>
			</div>
		{:else if !git || (!git.changes && !git.unavailable)}
			<Loading label="Loading the changes…" />
		{:else if git.unavailable}
			<p class="px-3.5 py-2 text-muted">{git.unavailable}</p>
		{:else if files.length === 0}
			<!-- nothing to list: a quiet word in the middle of the pane, not a line in its corner -->
			<div class="flex min-h-full flex-col items-center justify-center gap-3 px-6 text-center">
				<span class="icon-[lucide--file-diff] size-6 text-muted opacity-60"></span>
				<p class="font-medium text-ink">No changes yet</p>
			</div>
		{:else}
			<!-- rows you can pick (`item`), a hair apart, as in the Tasks tab: each starts with a
			     cell for its sign, the chevron of what folds or the letter of a file -->
			<ul class={outline ? undefined : ['grouped-rows', !flush && 'px-2']}>
				{#each rows.slice(0, drawn) as row (row.key)}
					<li
						data-outline-children={(outline && groups.length > 1 && row.kind !== 'section') ||
							undefined}
						data-group-start={row.kind === 'section' || undefined}
					>
						{#if row.kind === 'section'}
							<div class="group item h-8 pr-2" class:outline-row={outline}>
								<RowLabel
									title={row.group.title}
									picture={row.group.icon && picture?.(row.group.icon)}
									pictureBesideTitle={outline}
									hint={row.group.path ?? undefined}
									fold={{
										folded: !row.open,
										count: row.group.files.length,
										toggle: () => toggle('sections', row.group.path ?? '')
									}}
									class="h-full pr-1 font-medium reveal:[--fold-chevron-opacity:1]"
								/>
								<!-- folded, it says how much changed in it, where its files say theirs -->
								{#if !row.open}
									<DiffStat class="item-meta" {...linesOf(row.group.files)} />
								{/if}
							</div>
						{:else if row.kind === 'dir'}
							<button
								type="button"
								aria-label={row.name}
								aria-expanded={row.open}
								onclick={() => toggle('dirs', row.path)}
								title={row.path}
								style:padding-left={inset(row.depth)}
								class:outline-row={outline}
								class="item h-8 w-full gap-1 overflow-hidden pr-2 text-left whitespace-nowrap"
							>
								{@render chevron(!!row.open)}
								<FittedPath path={row.name} />
							</button>
						{:else if row.kind === 'file'}
							{@render file(row.file, row.depth)}
						{:else}
							{@render file(row.file)}
						{/if}
					</li>
				{/each}
			</ul>
		{/if}
		{#if listed && rows.length > drawn}
			{#key drawn}<div class="h-px" {@attach more}></div>{/key}
		{/if}
	</div>
</section>

<!-- a file's row: in the list with its path, in the tree with its name at its depth -->
{#snippet file(entry: File, depth?: number)}
	{@const { letter, tone, means } = flag(entry)}
	<!-- In Outline, match RowLabel's picture and title columns after the chevron. -->
	{@const underSection = outline && groups.length > 1 && depth === undefined}
	{@const deleted = entry.status === 'deleted'}
	{@const seen = !!viewed?.(entry)}
	{@const active = entry.path === activePath}
	<div
		class={[
			'group item h-8 w-full pr-1',
			outline && 'outline-row',
			underSection && 'outline-indent',
			active && 'item-active'
		]}
		style:padding-left={underSection ? undefined : inset(depth ?? 0)}
	>
		<button
			type="button"
			aria-current={active || undefined}
			onclick={() => onopen(entry.path)}
			title="{means}: {entry.path}"
			class={[
				underSection && 'pl-1',
				'flex h-full min-w-0 flex-1 items-center gap-1 overflow-hidden text-left whitespace-nowrap',
				seen ? 'text-faint' : 'text-ink'
			]}
		>
			<span
				class={[
					'grid h-6 shrink-0 place-items-center font-semibold',
					underSection ? 'mx-1 w-4' : 'w-6',
					seen ? 'text-faint' : tone
				]}
				aria-label={means}
			>
				{letter}
			</span>
			{#if depth === undefined}
				<!-- the name is what is looked for: where room runs out, the directories give way
				     first (`fitPath`); the full path is in the row's tooltip -->
				<FittedPath path={entry.path} faint={seen} class={{ 'line-through': deleted }} />
			{:else}
				<span class={['min-w-0 flex-1 truncate', deleted && 'line-through']}>
					{entry.path.slice(entry.path.lastIndexOf('/') + 1)}
				</span>
			{/if}
			<DiffStat class="item-meta" faint={seen} added={entry.added} removed={entry.removed} />
		</button>
		{#if onviewed && entry.version}
			<ViewedToggle path={entry.path} viewed={seen} onchange={(on) => onviewed(entry, on)} />
		{/if}
	</div>
{/snippet}

<!-- what folds shows whether it is open, in the cell a file's letter takes -->
{#snippet chevron(open: boolean)}
	<span class="grid size-6 shrink-0 place-items-center text-muted">
		<span
			aria-hidden="true"
			class={[
				'disclosure-chevron icon-[lucide--chevron-right] size-4 transition-transform motion-reduce:transition-none',
				open && 'rotate-90'
			]}
		></span>
	</span>
{/snippet}
