<script lang="ts">
	import { ARCHIVE, MERGED } from '@geordi/ui/actions';
	import WorkspaceActions from '@geordi/ui/WorkspaceActions.svelte';
	import Notice from '#lib/ui/Notice.svelte';
	import { problemOf } from '#lib/problem.ts';

	/** A merged pull request's card: what is left to do is put it away (FDR-029). */
	let { archive }: { archive: () => Promise<unknown> } = $props();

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
	standing={MERGED}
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
