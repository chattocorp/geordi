<script lang="ts">
	import type { ReleasePackage, ReleasePlan } from '@geordi/protocol';

	import { addedNoteCount } from '#lib/release-notes.ts';
	import ReleaseNote from './ReleaseNote.svelte';
	import { ReleaseEditor } from './release-editor.svelte.ts';
	import Badge from '@geordi/ui/Badge.svelte';
	import Button from '@geordi/ui/Button.svelte';

	type Props = {
		/** What the worktree holds for the repository's next releases, as its release tool reads it. */
		plan: ReleasePlan;
		/** Opens a note's file as a diff. */
		onopen(path: string): void;
		onsave(path: string, original: string, body: string): Promise<void>;
		/** The person agrees to the tool being asked in this repository, by running `command`. */
		onallow(command: string): void;
	};
	let { plan, onopen, onallow, onsave }: Props = $props();

	const editor = new ReleaseEditor();
	const mine = (pkg: ReleasePackage) => pkg.notes.filter((note) => note.added);
	// only what this workspace changes about the next releases: that is what it is about
	const touched = $derived(plan.packages.filter((pkg) => mine(pkg).length > 0));
	const editorVisible = $derived(editor.visibleIn(touched));
	const added = $derived(addedNoteCount(touched));
	const troubled = $derived(plan.packages.filter((pkg) => pkg.problems.length > 0));
	// nothing to show but what will be: said once, in the middle of the pane
	const empty = $derived(!plan.ask && !plan.problem && added === 0 && troubled.length === 0);
</script>

{#snippet release(pkg: ReleasePackage)}
	{@const before = pkg.notes.length - mine(pkg).length}
	<li class="space-y-3 px-3.5 py-3">
		<header class="flex items-center gap-3">
			<div class="min-w-0 flex-1">
				<h3 class="truncate heading" title={pkg.path}>{pkg.name ?? pkg.path}</h3>
				{#if before > 0 && pkg.nextVersion}
					<!-- why the step may be bigger than this workspace's notes alone would make it -->
					<p class="truncate text-xs text-muted">
						with {before}
						{before === 1 ? 'note' : 'notes'} pending already
					</p>
				{/if}
			</div>
			<!-- where its notes take it, once they are released -->
			<p class="flex shrink-0 items-center gap-1.5 code-dense text-muted">
				{pkg.version}
				{#if pkg.nextVersion}
					<span class="icon-[lucide--arrow-right] size-3"></span>
					<span class="font-medium text-ink">{pkg.nextVersion}</span>
				{/if}
			</p>
			{#if pkg.nextVersion}<Badge tone="accent">{pkg.bump}</Badge>{:else}<Badge>no bump</Badge>{/if}
		</header>

		<!-- each note as it will read in the changelog: what kind of change, then what it says -->
		<ul class="space-y-2">
			{#each mine(pkg) as note (note.path)}
				<li class="rounded-card bg-sunken px-4 pt-2.5 pb-3.5">
					<ReleaseNote {note} pkg={pkg.path} {editor} {editorVisible} {onopen} {onsave} />
				</li>
			{/each}
		</ul>
	</li>
{/snippet}

<!--
	What this workspace means for the repository's next releases (FDR-007): the change notes
	it adds, and where they take each package's version. Not what was pending without it.
-->
<!-- set like the changes beside it: a line that says how things stand, then what there is -->
<section class="flex min-h-0 flex-1 flex-col" aria-label="Changeset">
	{#if !empty}
		<header class="flex items-center gap-2 px-3.5 py-2.5 text-sm text-muted">
			<span class="icon-[lucide--package] size-4 shrink-0"></span>
			<span class="min-w-0 flex-1 truncate">
				{#if plan.ask}
					{plan.name} hasn't been asked yet
				{:else if plan.problem}
					{plan.name} couldn't be asked
				{:else}
					{added}
					{added === 1 ? 'changeset' : 'changesets'} for {plan.name}, in
					{touched.length}
					{touched.length === 1 ? 'package' : 'packages'}
				{/if}
			</span>
		</header>
	{/if}
	<div class="scroller py-1.5">
		{#if plan.ask}
			{@const ask = plan.ask}
			<!-- asked once per repository: the tool runs as the person, where the agent can write -->
			<div class="space-y-3 px-3.5 py-2 text-sm">
				<p class="text-muted">
					Allow Geordi to read the {plan.name} release plan for this repository.
				</p>
				<pre class="rounded-control bg-sunken p-3 code-dense whitespace-pre-wrap">{ask}</pre>
				<Button size="sm" onclick={() => onallow(ask)}>Allow in this repository</Button>
			</div>
		{:else if plan.problem}
			<p class="px-3.5 py-2 text-sm text-muted">
				{plan.name} couldn't be asked: {plan.problem}.
			</p>
		{:else if empty}
			<!-- nothing to list: a quiet word in the middle of the pane, like the changes beside it -->
			<div
				class="flex min-h-full flex-col items-center justify-center gap-3 px-6 text-center text-sm"
			>
				<span class="icon-[lucide--package] size-6 text-muted opacity-60"></span>
				<p class="font-medium text-ink">No changesets yet</p>
			</div>
		{:else}
			<ul class="divide-y divide-line/60">
				{#each touched as pkg (pkg.path)}{@render release(pkg)}{/each}
			</ul>
			{#each troubled as pkg (pkg.path)}
				{#each pkg.problems as problem (problem)}
					<p class="px-3.5 py-1 text-xs text-danger">{pkg.name ?? pkg.path}: {problem}</p>
				{/each}
			{/each}
		{/if}
	</div>
</section>
