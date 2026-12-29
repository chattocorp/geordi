<script lang="ts">
	import Button from '@geordi/ui/Button.svelte';
	import { watchScrollEdges } from '#lib/ui/scroll-edges.ts';
	import Dialog from '#lib/ui/Dialog.svelte';
	import type { ArchiveQuestion } from './archive.svelte.ts';

	let { asking }: { asking: ArchiveQuestion | null } = $props();
	const heading = $derived(
		asking?.scope
			? `Archive across ${asking.scope.length} repositories?`
			: `Archive “${asking?.title ?? ''}”?`
	);
</script>

<Dialog
	bind:open={() => asking !== null, (open) => !open && !asking?.busy && asking?.answer(false)}
	label={heading}
	class="max-w-lg open:flex open:flex-col"
>
	<div class="flex min-h-0 flex-col gap-4 p-6">
		<p class="heading wrap-anywhere">{heading}</p>
		<div
			class="min-h-0 space-y-3 overflow-y-auto scroll-fade text-sm wrap-anywhere"
			{@attach watchScrollEdges}
		>
			{#if asking?.concerns.length}
				<ul class="list-disc space-y-1 pl-5 marker:text-muted">
					{#each asking?.concerns ?? [] as concern (concern)}
						<li>{concern}</li>
					{/each}
				</ul>
			{/if}
			{#if asking?.scope}
				<p>Geordi will archive these workspaces together and remove worktrees no longer in use.</p>
				{#each asking.scope as repo (repo.name)}
					<section class="space-y-1">
						<h3 class="label">{repo.name}</h3>
						<ul>
							{#each repo.members as member (member.id)}
								<li>
									{member.title}{#if member.shared}<span class="text-muted">
											&nbsp;· Shared worktree
										</span>{/if}
								</li>
							{/each}
						</ul>
					</section>
				{/each}
			{/if}
		</div>
		<p class="text-sm text-muted">Your conversations and branches with unmerged work are kept.</p>
		<div class="dialog-actions">
			<Button variant="soft" disabled={asking?.busy} onclick={() => asking?.answer(false)}>
				Cancel
			</Button>
			<Button variant="primary" busy={asking?.busy} onclick={() => asking?.answer(true)}>
				{asking?.stopAgents ? 'Stop and archive' : 'Archive'}
			</Button>
		</div>
	</div>
</Dialog>
