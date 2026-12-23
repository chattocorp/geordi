<script lang="ts">
	import {
		ARCHIVE,
		CARRY_ON,
		DISMISS,
		type WorkspaceAction,
		type WorkspaceStanding
	} from '@geordi/ui/actions';
	import WorkspaceActions from '@geordi/ui/WorkspaceActions.svelte';
	import Notice from '#lib/ui/Notice.svelte';
	import { problemOf } from '#lib/problem.ts';

	/** A finished pull request (FDR-029). */
	let {
		standing,
		attached,
		continuation,
		archive
	}: {
		continuation?: { busy: boolean; dirty: boolean; run: () => Promise<unknown> };
		standing: WorkspaceStanding;
		/** Whether a worktree is still on its branch. Without one, only the card is left to put away. */
		attached: boolean;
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
			: [attached ? ARCHIVE : DISMISS]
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
			problem = problemOf(error, `Could not ${action.label.toLowerCase()}`);
		} finally {
			busy = undefined;
		}
	}
	export function content() {
		return ribbonContent;
	}
</script>

{#snippet ribbonContent(inline = false)}
	<WorkspaceActions
		{inline}
		fill
		standing={attached ? standing : { ...standing, tone: 'neutral' }}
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
{/snippet}
{@render ribbonContent()}
