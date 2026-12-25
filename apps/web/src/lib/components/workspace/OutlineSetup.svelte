<script module lang="ts">
	import Button from '@geordi/ui/Button.svelte';
	import type TeamRun from './TeamRun.svelte';

	type Runner = TeamRun['runner'];
	type Setup = NonNullable<Runner['setupState']>;

	/** What each state of a checkout's setup says, and what the person can do about it. */
	const SETUP: Record<
		Setup,
		{
			label: string;
			/** None while it runs: a spinner shows that. */
			icon?: string;
			tone?: string;
			action?: string;
			/** Whether there is a terminal to look at. */
			output?: boolean;
			/** The colour of the button on a folded worktree, for what waits for the person. */
			waiting?: string;
		}
	> = {
		running: { label: 'Setting up', output: true },
		failed: {
			label: 'Setup failed',
			icon: 'icon-[lucide--circle-alert]',
			tone: 'text-danger',
			action: 'Retry',
			output: true,
			waiting: 'text-danger'
		},
		review: {
			label: 'Setup not run',
			icon: 'icon-[lucide--package-check]',
			action: 'Review',
			waiting: 'text-accent-ink'
		},
		skipped: {
			label: 'Setup not run',
			icon: 'icon-[lucide--package-check]',
			action: 'Set up'
		}
	};

	export { setupButton };
</script>

<script lang="ts">
	import OutlineItem from '@geordi/ui/OutlineItem.svelte';
	import Spinner from '@geordi/ui/Spinner.svelte';

	let { runner, setup }: { runner: Runner; setup: Setup } = $props();
	const state = $derived(SETUP[setup]);
</script>

<!-- For a folded worktree: it still says that setup waits for the person. Short of room, which
     it is sooner when the row is `crowded`, the icon stays. -->
{#snippet setupButton(runner: Runner, setup: Setup, crowded: boolean)}
	{@const { icon, action, waiting } = SETUP[setup]}
	{#if waiting}
		{@const label = action + ' setup'}
		<Button
			size="xs"
			variant="soft"
			{icon}
			title={label}
			aria-label={label}
			class={['mr-1 px-2.5', waiting]}
			onclick={runner.setUp}
		>
			<span class={['hidden', crowded ? '@md/outline:inline' : '@2xs/outline:inline']}>
				{label}
			</span>
		</Button>
	{/if}
{/snippet}

<OutlineItem label={state.label}>
	{#snippet icon()}
		{#if state.icon}<span class={['size-4', state.icon, state.tone]}></span>
		{:else}<Spinner label="Running" />{/if}
	{/snippet}
	{#snippet actions()}
		<span class="tools pr-1">
			{#if state.output}
				<Button size="xs" variant="ghost" onclick={() => runner.show('setup')}>Output</Button>
			{/if}
			{#if state.action}
				<Button size="xs" class="px-2.5" onclick={runner.setUp}>{state.action}</Button>
			{/if}
		</span>
	{/snippet}
</OutlineItem>
