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

	/** Whether setup waits for the person, before anything else on the worktree. */
	export const setupWaits = (setup?: Setup) => !!setup && !!SETUP[setup].waiting;

	export { setupButton };
</script>

<script lang="ts">
	import OutlineItem from '@geordi/ui/OutlineItem.svelte';
	import Spinner from '@geordi/ui/Spinner.svelte';

	let { runner, setup }: { runner: Runner; setup: Setup } = $props();
	const state = $derived(SETUP[setup]);
</script>

<!-- For a folded worktree: it still says that setup waits for the person. With `show`, it
     only leads to where the setup is. -->
{#snippet setupButton(runner: Runner, setup: Setup, show?: () => void)}
	{@const { icon, action, waiting } = SETUP[setup]}
	{@const label = show ? 'Show setup' : action + ' setup'}
	<Button
		size="xs"
		variant="soft"
		{icon}
		title={label}
		aria-label={label}
		class={['px-0 @max-md/outline:w-6 @md/outline:px-2.5', waiting]}
		onclick={show ?? runner.setUp}
	>
		<span class="hidden @md/outline:inline">{label}</span>
	</Button>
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
