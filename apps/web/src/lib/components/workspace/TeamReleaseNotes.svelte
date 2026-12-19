<script lang="ts">
	import type { ReleasePackage, ReleasePlan } from '@geordi/protocol';
	import Button from '@geordi/ui/Button.svelte';
	import { addedNoteCount } from '#lib/release-notes.ts';
	import Markdown from '../Markdown.svelte';
	import WorkSection from './WorkSection.svelte';

	let {
		plan,
		open = $bindable(false),
		height = $bindable(),
		onopen,
		onallow
	}: {
		/** What the worktree holds for the repository's next releases (FDR-007). */
		plan: ReleasePlan;
		open?: boolean;
		height?: number;
		/** Opens a note's file as a diff. */
		onopen: (path: string) => void;
		/** The person agrees to the tool being asked in this repository. */
		onallow: (command: string) => void;
	} = $props();

	const mine = (pkg: ReleasePackage) => pkg.notes.filter((note) => note.added);
	// Only what this work adds to the next releases, not what was pending without it.
	const touched = $derived(plan.packages.filter((pkg) => mine(pkg).length > 0));
	const added = $derived(addedNoteCount(touched));
	const breaking = $derived(touched.some((pkg) => mine(pkg).some((note) => note.breaking)));
	const problems = $derived(
		touched.flatMap((pkg) => pkg.problems.map((problem) => `${pkg.name ?? pkg.path}: ${problem}`))
	);
	const brief = $derived.by(() => {
		if (plan.ask) return 'Not allowed yet';
		if (plan.problem) return "Couldn't be read";
		const notes = `${added} ${added === 1 ? 'note' : 'notes'}`;
		const [pkg] = touched;
		const parts = [notes, touched.length > 1 ? `${touched.length} packages` : pkg?.nextVersion];
		return [...parts, breaking && 'breaking'].filter(Boolean).join(' · ');
	});
</script>

{#if plan.ask || plan.problem || added > 0}
	<WorkSection title="Release notes" resizable bind:open bind:height>
		{#snippet icon()}<span class="icon-[lucide--package] size-4"></span>{/snippet}
		{#snippet summary()}
			<span
				class="ml-auto truncate"
				class:text-danger={breaking || !!plan.problem || problems.length > 0}
				title={plan.problem ?? undefined}
			>
				{brief}
			</span>
		{/snippet}
		<div class="scroller space-y-3 px-3 py-2 wrap-anywhere">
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
				{#each touched as pkg (pkg.path)}
					<section class="space-y-2" aria-label={pkg.name ?? pkg.path}>
						<!-- where its notes take it, once they are released -->
						<header class="flex items-center gap-2 text-muted">
							<span class="min-w-0 flex-1 truncate font-medium text-ink" title={pkg.path}>
								{pkg.name ?? pkg.path}
							</span>
							<span class="flex shrink-0 items-center gap-1 code-dense">
								{pkg.version}
								{#if pkg.nextVersion}
									<span class="icon-[lucide--arrow-right] size-3"></span>
									<span class="text-ink">{pkg.nextVersion}</span>
								{/if}
							</span>
						</header>
						<ul class="space-y-2">
							{#each mine(pkg) as note (note.path)}
								<li class="space-y-1">
									<!-- its kind, and the file it is: which opens as a diff -->
									<button
										type="button"
										onclick={() => onopen(note.path)}
										title="Open {note.path}"
										class="group flex w-full min-w-0 items-center gap-2 text-left"
									>
										<span class={['dot', note.breaking ? 'bg-danger' : 'bg-accent']}></span>
										<span
											class={[
												'font-medium first-letter:uppercase',
												note.breaking ? 'text-danger' : 'text-ink'
											]}
										>
											{note.type}{#if note.breaking && note.type !== 'breaking'}, breaking{/if}
										</span>
										<span
											class="min-w-0 flex-1 truncate text-right code-dense text-muted group-hover:text-ink"
										>
											{note.path.split('/').at(-1)}
										</span>
									</button>
									<Markdown text={note.body} />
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
	</WorkSection>
{/if}
