<script module lang="ts">
	import type { WorkspaceStanding, WorkspaceAction } from '@geordi/ui/actions';
	import type { Snippet } from 'svelte';

	/** What a row of the Outline says of itself to the actions in it. */
	export type RibbonView = { folded: boolean; stable?: boolean; onopenchecks?: () => void };
	export type Ribbon = {
		render: Snippet<[RibbonView]>;
		standing?: WorkspaceStanding | null;
		primary?: WorkspaceAction['id'];
		keepVisible?: boolean;
	};
</script>

<script lang="ts">
	import { untrack } from 'svelte';
	import { problemOf } from '#lib/problem.ts';
	import { ARCHIVE } from '@geordi/ui/actions';
	import WorkspaceActions from '@geordi/ui/WorkspaceActions.svelte';
	import Notice from '#lib/ui/Notice.svelte';
	import type { watchPullActions } from './review.svelte.ts';
	import type { Pull, Tree } from './team-work.ts';

	let {
		archive,
		pull,
		tree,
		watch,
		visible
	}: {
		archive?: () => Promise<unknown>;
		pull?: Pull;
		tree?: Tree;
		watch?: typeof watchPullActions;
		visible: boolean;
	} = $props();

	// A clean checkout can still be behind its base.
	const checkout = $derived(visible ? tree?.id : undefined);
	const controls = untrack(() => watch?.(() => checkout));
	const ribbon = $derived.by(() => {
		const state = controls?.current;
		// Retry belongs to the failed session above the composer.
		if (state?.actions.some((action) => action.id === 'retry')) return;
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

	let archiving = $state(false);
	let archiveProblem = $state<string>();
	const available = $derived(ribbon?.actions ?? []);
	const actions = $derived(archive ? [...available, ARCHIVE] : available);
	export function steps() {
		// Closing the palette can stop the live view before its command runs.
		// Keep the exact branch and PR revision the person picked.
		const shown = ribbon;
		return !archiving && !ribbon?.disabled
			? actions
					.filter((a) => !a.unavailable && !ribbon?.pending.includes(a.id))
					.map((a) => ({
						...a,
						run: () => (shown && a.id !== 'archive' ? controls?.run(shown.id, a, shown) : act(a))
					}))
			: [];
	}
	async function act(action: WorkspaceAction) {
		if (archiving) return;
		if (action.id === 'archive' && archive) {
			archiving = true;
			archiveProblem = undefined;
			try {
				await archive();
			} catch (error) {
				archiveProblem = problemOf(error, 'Could not archive');
			} finally {
				archiving = false;
			}
			return;
		}
		if (
			!ribbon ||
			ribbon.disabled ||
			!ribbon.actions.includes(action) ||
			ribbon.pending.includes(action.id) ||
			action.unavailable
		)
			return;
		void controls?.run(ribbon.id, action);
	}
	export function content() {
		return archive ||
			outgoing ||
			(ribbon && (ribbon.standing || ribbon.actions.length || ribbon.problem))
			? {
					render: ribbonContent,
					standing: outgoing ?? ribbon?.standing,
					primary: actions.find((a) => !a.aside)?.id,
					keepVisible: !!(
						archiveProblem ||
						ribbon?.problem ||
						ribbon?.unreachable ||
						ribbon?.pending.length
					)
				}
			: undefined;
	}
</script>

{#snippet ribbonContent({ folded, stable, onopenchecks }: RibbonView)}
	{#if ribbon || outgoing || archive}
		<WorkspaceActions
			inline
			{folded}
			{stable}
			{onopenchecks}
			standing={outgoing ?? ribbon?.standing ?? null}
			{actions}
			pending={archiving ? ['archive'] : ribbon?.pending}
			disabled={archiving || ribbon?.disabled}
			unreachable={ribbon?.unreachable}
			onaction={act}
		/>
		{#if archiveProblem || ribbon?.problem}
			<Notice>
				{archiveProblem ?? ribbon?.problem}
				<button
					class="quiet-action"
					onclick={() => {
						archiveProblem = undefined;
						if (ribbon) controls?.dismiss(ribbon.id);
					}}
				>
					Dismiss
				</button>
			</Notice>
		{/if}
	{/if}
{/snippet}
