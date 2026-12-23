<script lang="ts">
	import type { WorkspaceAction } from '@geordi/ui/actions';
	import WorkspaceActions from '@geordi/ui/WorkspaceActions.svelte';
	import Notice from '#lib/ui/Notice.svelte';
	import { problemOf } from '#lib/problem.ts';
	import { finishedActions, type FinishedWork } from './finished-actions.ts';
	let props: FinishedWork = $props();
	const groups = $derived(finishedActions(props));
	type Scope = keyof typeof groups;
	let busy = $state<WorkspaceAction['id']>();
	let source = $state<Scope>('work');
	let problem = $state<string>();

	export function steps() {
		return busy
			? []
			: groups.work.actions
					.filter((a) => !a.unavailable)
					.map((a) => ({ ...a, run: () => run(a, 'work') }));
	}
	async function run(action: WorkspaceAction, scope: Scope) {
		if (busy || action.unavailable) return;
		source = scope;
		busy = action.id;
		problem = undefined;
		try {
			await groups[scope].run(action);
		} catch (error) {
			problem = problemOf(error, `Could not ${action.label.toLowerCase()}`);
		} finally {
			busy = undefined;
		}
	}
	export function content(scope: Scope = 'work') {
		return groups[scope].actions.length
			? { work: workRibbon, tree: treeRibbon, dismiss: dismissRibbon }[scope]
			: undefined;
	}
</script>

{#snippet workRibbon()}{@render ribbon('work')}{/snippet}
{#snippet dismissRibbon()}{@render ribbon('dismiss')}{/snippet}
{#snippet treeRibbon()}{@render ribbon('tree')}{/snippet}
{#snippet ribbon(scope: Scope)}
	{@const { standing, actions } = groups[scope]}
	<WorkspaceActions
		inline={scope !== 'work'}
		fill
		{standing}
		{actions}
		pending={busy && source === scope ? [busy] : []}
		disabled={!!busy}
		onaction={(a) => run(a, scope)}
	/>
	{#if problem && source === scope}
		<Notice>
			{problem}<button class="quiet-action" onclick={() => (problem = undefined)}>Dismiss</button>
		</Notice>
	{/if}
{/snippet}
