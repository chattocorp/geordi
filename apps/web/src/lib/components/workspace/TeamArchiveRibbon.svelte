<script lang="ts">
	import {
		ARCHIVE,
		CARRY_ON,
		type WorkspaceAction,
		type WorkspaceStanding
	} from '@geordi/ui/actions';
	import WorkspaceActions from '@geordi/ui/WorkspaceActions.svelte';
	import Notice from '#lib/ui/Notice.svelte';
	import { problemOf } from '#lib/problem.ts';

	/** A finished pull request (FDR-029). */
	let {
		standing = null,
		continuation,
		archive
	}: {
		continuation?: { busy: boolean; dirty: boolean; run: () => Promise<unknown> };
		standing?: WorkspaceStanding | null;
		archive: () => Promise<unknown>;
	} = $props();

	const actions = $derived<WorkspaceAction[]>(
		continuation
			? [
					{
						...CARRY_ON,
						aside: !continuation.dirty,
						unavailable: continuation.busy
							? 'Continue once all agents in this checkout are idle'
							: undefined
					},
					ARCHIVE
				]
			: [ARCHIVE]
	);
	let busy = $state<WorkspaceAction['id']>();
	let problem = $state<string>();

	export function steps() {
		return busy
			? []
			: actions.filter((a) => !a.unavailable).map((a) => ({ ...a, run: () => run(a) }));
	}
	async function run(action: WorkspaceAction) {
		if (busy || action.unavailable) return;
		busy = action.id;
		problem = undefined;
		try {
			if (action.id === 'continue') await continuation?.run();
			else await archive();
		} catch (error) {
			problem = problemOf(
				error,
				action.id === 'continue' ? 'Could not continue' : 'Could not archive'
			);
		} finally {
			busy = undefined;
		}
	}
</script>

<WorkspaceActions
	fill
	{standing}
	{actions}
	pending={busy ? [busy] : []}
	disabled={!!busy}
	onaction={run}
/>
{#if problem}
	<Notice>
		{problem}
		<button class="quiet-action" onclick={() => (problem = undefined)}>Dismiss</button>
	</Notice>
{/if}
