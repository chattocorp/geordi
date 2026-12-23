<script lang="ts">
	import WorkspaceActions from '@geordi/ui/WorkspaceActions.svelte';
	import type { WorkspaceAction } from '@geordi/ui/actions';
	import Notice from '#lib/ui/Notice.svelte';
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
	export function content() {
		return ribbonContent;
	}
</script>

{#snippet ribbonContent(inline = false)}
	{#if restore}<div class={inline ? 'contents' : 'p-1'}>
			<WorkspaceActions
				{inline}
				fill
				standing={{
					label: 'Worktree missing',
					tone: 'danger',
					icon: 'icon-[lucide--triangle-alert]'
				}}
				actions={[action]}
				pending={busy ? [action.id] : []}
				disabled={busy}
				onaction={run}
			/>
			{#if problem}<Notice>{problem}</Notice>{/if}
		</div>{/if}
{/snippet}
{@render ribbonContent()}
