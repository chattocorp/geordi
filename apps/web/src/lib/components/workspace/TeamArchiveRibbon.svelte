<script lang="ts">
	import type { WorkspaceAction } from '@geordi/ui/actions';
	import WorkspaceActions from '@geordi/ui/WorkspaceActions.svelte';
	import Notice from '#lib/ui/Notice.svelte';
	import { problemOf } from '#lib/problem.ts';
	import { finishedActions, type FinishedWork } from './finished-actions.ts';
	let props: FinishedWork = $props();
	const groups = $derived(finishedActions(props));
	/** The row it is on: the pull request's own, or its checkout's. */
	type Row = keyof typeof groups;
	let busy = $state<WorkspaceAction['id']>();
	let source = $state<Row>('tree');
	let problem = $state<string>();

	export function steps(row: Row) {
		return busy
			? []
			: groups[row].actions
					.filter((a) => !a.unavailable)
					.map((a) => ({ ...a, run: () => run(a, row) }));
	}
	async function run(action: WorkspaceAction, row: Row) {
		if (busy || action.unavailable) return;
		source = row;
		busy = action.id;
		problem = undefined;
		try {
			await groups[row].run(action);
		} catch (error) {
			problem = problemOf(error, `Could not ${action.label.toLowerCase()}`);
		} finally {
			busy = undefined;
		}
	}
	export function content(row: Row) {
		return groups[row].actions.length ? { tree: treeRibbon, pull: pullRibbon }[row] : undefined;
	}
</script>

{#snippet pullRibbon()}{@render ribbon('pull')}{/snippet}
{#snippet treeRibbon()}{@render ribbon('tree')}{/snippet}
{#snippet ribbon(row: Row)}
	{@const { standing, actions } = groups[row]}
	<WorkspaceActions
		inline
		{standing}
		{actions}
		pending={busy && source === row ? [busy] : []}
		disabled={!!busy}
		onaction={(a) => run(a, row)}
	/>
	{#if problem && source === row}
		<Notice>
			{problem}<button class="quiet-action" onclick={() => (problem = undefined)}>Dismiss</button>
		</Notice>
	{/if}
{/snippet}
