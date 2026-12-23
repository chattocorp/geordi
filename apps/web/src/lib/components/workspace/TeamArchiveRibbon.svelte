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
		dismiss,
		archiveTree,
		archive
	}: {
		continuation?: { busy: boolean; dirty: boolean; run: () => Promise<unknown> };
		standing: WorkspaceStanding;
		/** Whether a worktree is still on its branch. Without one, only the card is left to put away. */
		attached: boolean;
		archive: () => Promise<unknown>;
		dismiss?: () => Promise<unknown>;
		archiveTree?: () => Promise<unknown>;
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
	type Scope = 'work' | 'tree' | 'dismiss';
	const treeActions = $derived(actions.filter((a) => a.id !== 'archive' || archiveTree));
	let busy = $state<WorkspaceAction['id']>();
	let source = $state<Scope>('work');
	let problem = $state<string>();

	export function steps() {
		return busy
			? []
			: actions.filter((a) => !a.unavailable).map((a) => ({ ...a, run: () => run(a) }));
	}
	async function run(action: WorkspaceAction, scope: Scope = 'work') {
		if (busy || action.unavailable) return;
		source = scope;
		busy = action.id;
		problem = undefined;
		try {
			if (action.id === 'continue') await continuation?.run();
			else if (scope === 'dismiss') await dismiss?.();
			else if (scope === 'tree') await archiveTree?.();
			else await archive();
		} catch (error) {
			problem = problemOf(error, `Could not ${action.label.toLowerCase()}`);
		} finally {
			busy = undefined;
		}
	}
	export function content(scope: Scope = 'work') {
		if (scope === 'dismiss') return dismiss ? dismissRibbon : undefined;
		if (scope === 'tree') return treeActions.length ? treeRibbon : undefined;
		return ribbonContent;
	}
</script>

{#snippet dismissRibbon()}
	{@render ribbonContent(true, 'dismiss')}
{/snippet}
{#snippet treeRibbon()}
	{@render ribbonContent(true, 'tree')}
{/snippet}
{#snippet ribbonContent(inline = false, scope: Scope = 'work')}
	<WorkspaceActions
		{inline}
		fill
		standing={attached && scope !== 'dismiss' ? standing : { ...standing, tone: 'neutral' }}
		actions={scope === 'dismiss' ? [DISMISS] : scope === 'tree' ? treeActions : actions}
		pending={busy && source === scope ? [busy] : []}
		disabled={!!busy}
		onaction={(a) => run(a, scope)}
	/>
	{#if problem && source === scope}
		<Notice>
			{problem}
			<button class="quiet-action" onclick={() => (problem = undefined)}>Dismiss</button>
		</Notice>
	{/if}
{/snippet}
