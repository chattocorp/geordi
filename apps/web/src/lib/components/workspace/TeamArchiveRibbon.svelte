<script lang="ts">
	import { ARCHIVE, type WorkspaceStanding } from '@geordi/ui/actions';
	import WorkspaceActions from '@geordi/ui/WorkspaceActions.svelte';
	import Notice from '#lib/ui/Notice.svelte';
	import { problemOf } from '#lib/problem.ts';

	/** A card with nothing left to do but put it away (FDR-029): a finished pull request, or
	 * a worktree nobody works in. */
	let {
		standing = null,
		archive
	}: { standing?: WorkspaceStanding | null; archive: () => Promise<unknown> } = $props();

	let busy = $state(false);
	let problem = $state<string>();

	async function run() {
		if (busy) return;
		busy = true;
		problem = undefined;
		try {
			await archive();
		} catch (error) {
			problem = problemOf(error, 'Could not archive');
		} finally {
			busy = false;
		}
	}
</script>

<WorkspaceActions
	fill
	{standing}
	actions={[ARCHIVE]}
	pending={busy ? ['archive'] : []}
	disabled={busy}
	onaction={run}
/>
{#if problem}
	<Notice>
		{problem}
		<button class="quiet-action" onclick={() => (problem = undefined)}>Dismiss</button>
	</Notice>
{/if}
