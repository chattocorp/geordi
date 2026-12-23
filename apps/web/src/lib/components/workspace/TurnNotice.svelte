<script lang="ts">
	import type { Snippet } from 'svelte';
	import Button from '@geordi/ui/Button.svelte';
	import { retryOf } from '@geordi/ui/actions';
	import type { SignInStep } from '#lib/codex-login.ts';
	import { problemOf } from '#lib/problem.ts';

	/**
	 * Says above the composer that an agent did not get to the end of its turn, and offers to
	 * have it carry on. One that was cut off from outside only waits for that: nothing is wrong.
	 * One that Codex refused for want of a login first offers to sign in (FDR-030).
	 */
	let {
		name,
		interrupted,
		reason,
		busy = false,
		signIn,
		onsignin,
		oncancelsignin,
		onretry,
		children
	}: {
		name: string;
		interrupted?: boolean;
		/** Why it failed, where the conversation above does not say so. */
		reason?: string;
		busy?: boolean;
		/** Where signing in to Codex stands, if that is what the turn failed for. */
		signIn?: SignInStep | null;
		onsignin?: () => Promise<unknown>;
		oncancelsignin?: (id: string) => Promise<unknown>;
		/** Given what to tell the agent. */
		onretry?: (prompt: string) => void;
		children?: Snippet;
	} = $props();
	const action = $derived(retryOf({ interrupted }));
	const signInIcon = $derived(
		signIn?.hardwareKey ? 'icon-[lucide--key-round]' : 'icon-[lucide--log-in]'
	);

	let starting = $state(false);
	// The login given up: Codex may take a moment to let go of it.
	let canceled = $state<string>();
	// Why the last press did nothing. Over once the login moves on, whoever moved it.
	let requestProblem = $derived<string | undefined>((void signIn?.step, undefined));
	const problem = $derived(
		requestProblem ?? (signIn?.step === 'sign-in' ? signIn.problem : undefined)
	);

	const oneLine = $derived(signIn?.step === 'retry' && !signIn.hardwareKey && !problem);

	async function start() {
		if (!onsignin || starting) return;
		starting = true;
		requestProblem = undefined;
		try {
			await onsignin();
		} catch (error) {
			requestProblem = problemOf(error, 'Could not start signing in to Codex.');
		} finally {
			starting = false;
		}
	}

	async function cancel(id: string) {
		canceled = id;
		requestProblem = undefined;
		try {
			await oncancelsignin?.(id);
		} catch (error) {
			canceled = undefined;
			requestProblem = problemOf(error, 'Could not cancel signing in to Codex.');
		}
	}
</script>

<div class="flex flex-wrap items-center gap-2 py-2 pr-3 pl-4 text-sm">
	<span
		aria-hidden="true"
		class={[
			'size-4 shrink-0',
			signIn && !oneLine && 'mt-0.5 self-start',
			signIn?.step === 'retry'
				? 'icon-[lucide--circle-check] text-ok'
				: signIn?.step === 'waiting'
					? [signInIcon, 'text-muted']
					: interrupted
						? 'icon-[lucide--circle-pause] text-muted'
						: 'icon-[lucide--triangle-alert] text-danger'
		]}
	></span>
	{#if signIn}
		<div role="status" class="min-w-0 flex-1 basis-60 break-words">
			{#if signIn.step === 'sign-in'}
				{#if signIn.hardwareKey}
					<p>{name} needs you to sign in to Codex again</p>
					<p class="text-muted">Use the same account and your hardware key.</p>
				{:else}
					<!-- never “again”: Codex does not say whether there was a login before -->
					<p>{name} needs you to sign in to Codex</p>
					<p class="text-muted">You are not signed in, or your login no longer works.</p>
				{/if}
			{:else if signIn.step === 'waiting'}
				<p>Finish signing in to Codex so that {name} can continue</p>
				<p class="text-muted">
					The page opens in the browser on the machine that runs your agents.
					{#if signIn.hardwareKey}Use the same account and your hardware key.{/if}
				</p>
			{:else}
				<p>Signed in to Codex. Retry to have {name} continue.</p>
				{#if signIn.hardwareKey}
					<p class="text-muted">
						If the browser did not ask for your hardware key, sign out of ChatGPT there, then sign
						in again.
					</p>
				{/if}
			{/if}
			{#if problem}<p class="text-danger">{problem}</p>{/if}
		</div>
	{:else}
		<span class="line-clamp-3 min-w-0 flex-1 basis-60 break-words">
			{name}
			{interrupted
				? 'was interrupted'
				: reason
					? `could not finish: ${reason}`
					: 'could not finish'}
		</span>
	{/if}
	<span class="ml-auto flex items-center gap-2">
		{@render children?.()}
		{#if signIn?.step === 'waiting'}
			{@const { id } = signIn}
			<Button size="sm" busy={canceled === id} onclick={() => cancel(id)}>Cancel</Button>
		{:else}
			{#if signIn?.step === 'retry'}
				<Button size="sm" variant="ghost" busy={starting} disabled={busy} onclick={start}>
					Sign in again
				</Button>
			{/if}
			{#if onretry}
				<Button
					size="sm"
					variant={signIn?.step === 'sign-in' ? 'ghost' : 'secondary'}
					icon={action.icon}
					{busy}
					disabled={starting}
					onclick={() => onretry(action.prompt)}
				>
					{action.label}
				</Button>
			{/if}
			{#if signIn?.step === 'sign-in'}
				<Button size="sm" icon={signInIcon} busy={starting} disabled={busy} onclick={start}>
					{signIn.hardwareKey ? 'Sign in again' : 'Sign in'}
				</Button>
			{/if}
		{/if}
	</span>
</div>
