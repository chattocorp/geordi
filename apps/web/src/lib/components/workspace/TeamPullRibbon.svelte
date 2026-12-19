<script lang="ts">
	import { untrack, type Snippet } from 'svelte';
	import type { WorkspaceAction } from '@geordi/ui/actions';
	import WorkspaceActions from '@geordi/ui/WorkspaceActions.svelte';
	import Notice from '#lib/ui/Notice.svelte';
	import type { watchPullActions } from './review.svelte.ts';
	import type { Pull, Tree } from './team-work.ts';

	let {
		pull,
		openCommits,
		tree,
		watch,
		visible,
		children
	}: {
		pull?: Pull;
		openCommits: (tree: Tree) => void;
		tree?: Tree;
		watch: typeof watchPullActions;
		visible: boolean;
		children: Snippet<[ribbon?: Snippet]>;
	} = $props();

	const checkout = $derived(
		visible && tree && (pull || tree.files || tree.uncommitted || tree.unpushed)
			? tree.id
			: undefined
	);
	const controls = untrack(() => watch(() => checkout));
	const ribbon = $derived.by(() => {
		const state = controls.current;
		if (
			!tree ||
			!state ||
			state.id !== checkout ||
			state.branch !== tree.branch ||
			state.number !== (pull?.number ?? null) ||
			state.revision !== (pull ? pull.revision : null)
		)
			return;
		return state;
	});

	const commits = $derived(
		!pull &&
			tree?.unpushed &&
			!tree.uncommitted &&
			ribbon?.standing?.tone !== 'danger' &&
			!ribbon?.standing?.hint
			? tree.unpushed
			: 0
	);
	const outgoing = $derived(
		commits
			? {
					label: `${commits} unpushed commit${commits === 1 ? '' : 's'}`,
					icon: 'icon-[lucide--git-commit-horizontal]',
					tone: 'accent' as const
				}
			: null
	);

	function act(action: WorkspaceAction) {
		if (
			!ribbon ||
			ribbon.disabled ||
			!ribbon.actions.includes(action) ||
			ribbon.pending.includes(action.id) ||
			action.unavailable
		)
			return;
		void controls.run(ribbon.id, action);
	}
</script>

{#snippet actions()}
	{#if ribbon || outgoing}
		<WorkspaceActions
			fill
			standing={outgoing ?? ribbon?.standing ?? null}
			onstanding={outgoing ? () => tree && openCommits(tree) : undefined}
			actions={ribbon?.actions ?? []}
			pending={ribbon?.pending}
			disabled={ribbon?.disabled}
			unreachable={ribbon?.unreachable}
			onaction={act}
		/>
		{#if ribbon?.problem}
			<Notice>
				{ribbon.problem}
				<button class="quiet-action" onclick={() => ribbon && controls.dismiss(ribbon.id)}>
					Dismiss
				</button>
			</Notice>
		{/if}
	{/if}
{/snippet}

{@render children(
	outgoing || (ribbon && (ribbon.standing || ribbon.actions.length || ribbon.problem))
		? actions
		: undefined
)}
