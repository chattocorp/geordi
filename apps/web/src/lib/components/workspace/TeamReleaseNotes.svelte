<script module lang="ts">
	export { releaseSummary };
</script>

<script lang="ts">
	import Button from '@geordi/ui/Button.svelte';
	import { touchedNotes, type TouchedRelease } from '#lib/release-notes.ts';
	import ReleaseNote from './ReleaseNote.svelte';
	import ReleaseNoteDraft from './ReleaseNoteDraft.svelte';
	import type { ReleaseEditor } from './release-editor.svelte.ts';

	let {
		release,
		editor,
		onsave,
		onopen,
		onallow
	}: {
		release: TouchedRelease;
		editor: ReleaseEditor;
		onsave?: (path: string, original: string, body: string) => Promise<unknown>;
		/** Opens a note's file as a diff. */
		onopen?: (path: string) => void;
		/** The person agrees to the tool being asked in this repository. */
		onallow: (command: string) => void;
	} = $props();
	const { plan, packages, problems } = $derived(release);
	// The note being edited can leave the plan, reverted or deleted by an agent, or the plan fail.
	// The draft stays until the person is done with it.
	const stranded = $derived(editor.inRow(packages) ? undefined : editor.draft);
	const savable = $derived(
		packages.some((pkg) => touchedNotes(pkg).some((note) => note.path === stranded?.path))
	);
	const strandedProblem = $derived.by(() => {
		if (editor.saving) return;
		if (savable) return stranded?.problem;
		return !plan || plan.ask || plan.problem
			? "This note can't be saved until the release plan can be read."
			: 'This note was changed and is no longer part of this work. Copy your text or cancel.';
	});
</script>

{#snippet releaseSummary({ plan, brief, alarming }: TouchedRelease)}
	<span
		class="ml-auto truncate item-meta"
		class:text-danger={alarming}
		title={plan?.problem ?? brief}
	>
		{brief}
	</span>
{/snippet}

<div class="space-y-3 wrap-anywhere">
	{#if plan?.ask}
		{@const ask = plan.ask}
		<!-- asked once per repository: the tool runs as the person, where the agent can write -->
		<p class="text-muted">
			Allow Geordi to read the {plan.name} release plan for this repository.
		</p>
		<pre class="rounded-control bg-sunken p-2 code-dense whitespace-pre-wrap">{ask}</pre>
		<Button size="sm" onclick={() => onallow(ask)}>Allow in this repository</Button>
	{:else if plan?.problem}
		<p class="text-muted">{plan.name} couldn't be asked: {plan.problem}.</p>
	{:else}
		{#each packages as pkg (pkg.path)}
			<section class="space-y-2" aria-label={pkg.name ?? pkg.path}>
				<!-- where its notes take it, once they are released -->
				<header class="flex items-center gap-2 text-muted">
					<span class="min-w-0 flex-1 truncate font-medium text-ink" title={pkg.path}>
						{pkg.name ?? pkg.path}
					</span>
					<span class="flex shrink-0 items-center gap-1 font-mono item-meta">
						{pkg.version}
						{#if pkg.nextVersion}
							<span class="icon-[lucide--arrow-right] size-3"></span>
							<span class="text-ink">{pkg.nextVersion}</span>
						{/if}
					</span>
				</header>
				<ul class="space-y-2">
					{#each touchedNotes(pkg) as note (note.path)}
						<li class="space-y-1">
							<ReleaseNote {note} pkg={pkg.path} {editor} {onopen} {onsave} />
						</li>
					{/each}
				</ul>
			</section>
		{/each}
		{#each problems as problem (problem)}
			<p class="text-danger">{problem}</p>
		{/each}
	{/if}
	{#if stranded}
		<section class="space-y-1" aria-label="Unsaved note">
			<p class="truncate font-mono item-meta text-muted" title={stranded.path}>
				{stranded.path.split('/').at(-1)}
			</p>
			<ReleaseNoteDraft
				draft={stranded}
				{editor}
				problem={strandedProblem}
				onsave={savable ? onsave : undefined}
			/>
		</section>
	{/if}
</div>
