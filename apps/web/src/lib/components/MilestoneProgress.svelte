<script lang="ts">
	import type { RepositoryMilestone } from '@geordi/upstream';

	/**
	 * How far a milestone is: a bar of what is closed, and how many of how many. Nothing
	 * where the forge does not count its issues and pull requests.
	 */
	let { milestone }: { milestone: Pick<RepositoryMilestone, 'open' | 'closed'> } = $props();

	const total = $derived((milestone.open ?? 0) + (milestone.closed ?? 0));
	const done = $derived(milestone.closed ?? 0);
	const percent = $derived(total ? Math.round((done / total) * 100) : 0);
</script>

{#if milestone.open !== undefined && milestone.closed !== undefined}
	<div class="space-y-1.5">
		<div
			class="h-1.5 overflow-hidden rounded-full bg-sunken"
			role="progressbar"
			aria-valuemin={0}
			aria-valuemax={total}
			aria-valuenow={done}
			aria-label="Done"
		>
			<div class="h-full rounded-full bg-ok" style:width="{percent}%"></div>
		</div>
		<p class="text-sm text-muted tabular-nums">
			{total ? `${done} of ${total} done · ${percent}%` : 'Nothing in it yet'}
		</p>
	</div>
{/if}
