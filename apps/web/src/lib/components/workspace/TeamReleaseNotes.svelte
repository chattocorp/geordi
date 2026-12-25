<script module lang="ts">
	export { releaseSummary };
</script>

<script lang="ts">
	import Button from '@geordi/ui/Button.svelte';
	import { addedNotes, type AddedRelease } from '#lib/release-notes.ts';
	import ReleaseNote from './ReleaseNote.svelte';
	import type { ReleaseEditor } from './release-editor.svelte.ts';

	let {
		release,
		editor,
		onsave,
		onopen,
		onallow
	}: {
		release: AddedRelease;
		editor: ReleaseEditor;
		onsave?: (path: string, original: string, body: string) => Promise<unknown>;
		/** Opens a note's file as a diff. */
		onopen?: (path: string) => void;
		/** The person agrees to the tool being asked in this repository. */
		onallow: (command: string) => void;
	} = $props();
	const { plan, packages, problems } = $derived(release);
	const editorVisible = $derived(editor.visibleIn(packages));
</script>

{#snippet releaseSummary({ plan, brief, alarming }: AddedRelease)}
	<span
		class="ml-auto truncate item-meta"
		class:text-danger={alarming}
		title={plan.problem ?? undefined}
	>
		{brief}
	</span>
{/snippet}

<div class="space-y-3 wrap-anywhere">
	{#if plan.ask}
		{@const ask = plan.ask}
		<!-- asked once per repository: the tool runs as the person, where the agent can write -->
		<p class="text-muted">
			Allow Geordi to read the {plan.name} release plan for this repository.
		</p>
		<pre class="rounded-control bg-sunken p-2 code-dense whitespace-pre-wrap">{ask}</pre>
		<Button size="sm" onclick={() => onallow(ask)}>Allow in this repository</Button>
	{:else if plan.problem}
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
					{#each addedNotes(pkg) as note (note.path)}
						<li class="space-y-1">
							<ReleaseNote {note} pkg={pkg.path} {editor} {editorVisible} {onopen} {onsave} />
						</li>
					{/each}
				</ul>
			</section>
		{/each}
		{#each problems as problem (problem)}
			<p class="text-danger">{problem}</p>
		{/each}
	{/if}
</div>
