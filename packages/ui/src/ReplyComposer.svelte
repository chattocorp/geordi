<script lang="ts">
	import type { ComponentProps, Snippet } from 'svelte';
	import type { HTMLButtonAttributes } from 'svelte/elements';
	import Composer from './Composer.svelte';
	import ComposerButton from './ComposerButton.svelte';
	import { hint, pressed } from './keys.ts';

	let {
		value = $bindable(''),
		pills = $bindable([]),
		running = false,
		live,
		placeholder,
		recipient,
		primary,
		stopLabel = 'Stop the agent',
		canSteer = true,
		waiting = false,
		empty = false,
		options,
		meter,
		onstop,
		onaltenter,
		sendButton = { type: 'submit', name: 'mode', value: 'steer' },
		queueButton = { type: 'submit', name: 'mode', value: 'queue' },
		...props
	}: Omit<ComponentProps<typeof Composer>, 'footer' | 'placeholder' | 'rows' | 'onkeydown'> & {
		placeholder?: string;
		recipient?: Snippet;
		/** Let the host group the primary action with more ways to send. */
		primary?: Snippet<[Snippet]>;
		stopLabel?: string;
		running?: boolean;
		canSteer?: boolean;
		waiting?: boolean;
		empty?: boolean;
		options?: Snippet;
		meter?: Snippet;
		onstop: () => void;
		onaltenter?: () => void;
		sendButton?: HTMLButtonAttributes;
		queueButton?: HTMLButtonAttributes;
	} = $props();
	const secondaryAction = 'dark:bg-muted/80 dark:text-frame dark:hover:bg-muted';

	/**
	 * Enter says it now (steering the agent if it is working); with Cmd or Ctrl it waits for
	 * the agent to finish. Each is one of the form's submit buttons, pressed for the user.
	 */
	function keys(event: KeyboardEvent) {
		if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
		event.preventDefault();
		if (event.altKey && !event.ctrlKey && !event.metaKey && onaltenter) return onaltenter();
		const form = (event.target as Element).closest('form');
		const mode = running && (!canSteer || pressed(event, 'queue')) ? 'queue' : 'steer';
		const button = form?.querySelector<HTMLButtonElement>(`button[value=${mode}]`);
		if (button) form?.requestSubmit(button);
	}
</script>

{#snippet mainAction()}
	{#if running && !canSteer}
		<ComposerButton
			{...queueButton}
			variant="primary"
			icon="icon-[lucide--list-plus]"
			label="Queue: send this when the agent is done"
		>
			Queue
		</ComposerButton>
	{:else if running}
		<ComposerButton
			{...sendButton}
			variant="primary"
			icon="icon-[lucide--corner-down-right]"
			label="Steer: send to the working agent"
		>
			Steer
		</ComposerButton>
	{:else}
		<ComposerButton {...sendButton} variant="primary" icon="icon-[lucide--arrow-up]" label="Send" />
	{/if}
{/snippet}

<Composer
	{...props}
	bind:value
	bind:pills
	rows={2}
	live={live ?? (running && !waiting)}
	onkeydown={keys}
	placeholder={placeholder ??
		(running
			? canSteer
				? 'Steer the agent, or queue a message'
				: 'Queue a message'
			: empty
				? 'What should the agent do?'
				: 'Reply to the agent')}
>
	{#snippet footer()}
		{@render recipient?.()}
		<!-- In narrow working composers, reserve the row for Stop, Queue, and Steer. -->
		<div
			class={[
				'min-w-0 flex-wrap items-center gap-1',
				running && !waiting ? 'hidden @lg:flex' : 'flex'
			]}
		>
			{#if waiting}
				<span class="text-xs text-muted" role="status">Waiting for daemon</span>
			{:else}{@render options?.()}{/if}
			{@render meter?.()}
		</div>
		<div class="ml-auto flex h-7 items-center gap-2">
			<!-- how to send: said while writing, and where there is room for it -->
			<p
				class={[
					'invisible hidden pr-1 text-xs whitespace-nowrap text-muted group-focus-within/composer:visible',
					recipient ? '@6xl:block' : '@4xl:block'
				]}
			>
				{running
					? !canSteer
						? 'Enter to queue'
						: `Enter to steer, ${hint('queue')} to queue`
					: 'Enter to send, Shift+Enter for a new line'}
			</p>
			{#if running}
				<ComposerButton
					class={secondaryAction}
					icon="icon-[lucide--square]"
					label={stopLabel}
					onclick={onstop}
				/>
				{#if canSteer}
					<ComposerButton
						{...queueButton}
						class={[queueButton.class, secondaryAction]}
						icon="icon-[lucide--list-plus]"
						label="Queue: send this when the agent is done"
					>
						Queue
					</ComposerButton>
				{/if}
			{/if}
			{#if primary}{@render primary(mainAction)}{:else}{@render mainAction()}{/if}
		</div>
	{/snippet}
</Composer>
