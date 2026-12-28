<script lang="ts">
	import WorkspaceActions from '@geordi/ui/WorkspaceActions.svelte';
	import type { WorkspaceAction } from '@geordi/ui/actions';
	import Notice from '#lib/ui/Notice.svelte';
	import type { RibbonView } from './TeamPullRibbon.svelte';
	import { problemOf } from '#lib/problem.ts';

	let { tree, restore }: { tree: string; restore?: (id: string) => Promise<unknown> } = $props();
	const action: WorkspaceAction = {
		id: 'restore-worktree',
		label: 'Restore',
		icon: 'icon-[lucide--rotate-ccw]'
	};
	let busy = $state(false);
	let problem = $state('');
	export function steps() {
		return busy || !restore ? [] : [{ ...action, run }];
	}
	async function run() {
		if (busy || !restore) return;
		busy = true;
		problem = '';
		try {
			await restore(tree);
		} catch (cause) {
			problem = problemOf(cause, 'Could not restore the worktree');
		} finally {
			busy = false;
		}
	}
	const standing = {
		label: 'Worktree missing',
		tone: 'danger',
		icon: 'icon-[lucide--triangle-alert]'
	} as const;
	export function content() {
		return { render: ribbonContent, standing };
	}
</script>

{#snippet ribbonContent({ folded, stable }: RibbonView)}
	{#if restore}
		<WorkspaceActions
			inline
			{folded}
			{stable}
			{standing}
			actions={[action]}
			pending={busy ? [action.id] : []}
			disabled={busy}
			onaction={run}
		/>
		{#if problem}<Notice>{problem}</Notice>{/if}
	{/if}
{/snippet}
