<script lang="ts">
	import type { PullRequest } from '@geordi/protocol';
	import PullChecks from './PullChecks.svelte';
	import Badge from './Badge.svelte';
	import Button from './Button.svelte';
	import type { Snippet } from 'svelte';

	let {
		pull,
		inline = false,
		description,
		actions
	}: {
		pull: PullRequest;
		/** A work card already shows the title. Keep its actions above the scrolling checks and description. */
		inline?: boolean;
		description?: Snippet<[string]>;
		actions?: Snippet;
	} = $props();

	const states = { open: 'Open', closed: 'Closed', merged: 'Merged', unknown: 'Unknown' };

	const review = $derived(
		pull.review &&
			{
				approved: { icon: 'icon-[lucide--thumbs-up] text-ok', text: 'Approved' },
				changes_requested: {
					icon: 'icon-[lucide--message-square-warning] text-danger',
					text: 'Changes requested'
				},
				pending: { icon: 'icon-[lucide--eye]', text: 'Review pending' }
			}[pull.review]
	);
</script>

<section
	class={['text-sm', inline ? 'space-y-2 p-2' : 'scroller space-y-4 p-4']}
	aria-label="Pull request"
>
	<header class="space-y-2">
		{#if !inline}
			<h2 class="text-base heading wrap-anywhere">
				<svelte:element
					this={pull.url ? 'a' : 'span'}
					href={pull.url}
					target="_blank"
					rel="noreferrer"
					class={pull.url && 'hover:underline'}
				>
					{pull.title}
				</svelte:element>
			</h2>
		{/if}
		<div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
			<Badge tone={pull.state === 'open' && !pull.draft ? 'accent' : 'neutral'}>
				{pull.draft && pull.state === 'open' ? 'Draft' : states[pull.state]}
			</Badge>
			{#if review}
				<span class="flex items-center gap-1.5">
					<span class={['size-3.5', review.icon]}></span>{review.text}
				</span>
			{/if}
			{#if pull.base}
				<span class="flex min-w-0 items-center gap-1.5">
					<span>into</span>
					<span class="truncate code-dense" title={pull.base}>{pull.base}</span>
				</span>
			{/if}
			{#if inline && pull.url}
				<Button
					variant="ghost"
					size="sm"
					icon="icon-[lucide--external-link]"
					label="Open on upstream forge"
					href={pull.url}
					target="_blank"
					rel="noreferrer"
					class="ml-auto"
				/>
			{/if}
		</div>
	</header>
	{@render actions?.()}
	{#if inline}
		{#if pull.checks || pull.body?.trim()}
			<div class="max-h-48 space-y-3 overflow-auto">
				{@render details()}
			</div>
		{/if}
	{:else}
		{@render details()}
	{/if}
</section>

{#snippet details()}
	{#if pull.checks}
		{#key pull.number}<PullChecks checks={pull.checks} />{/key}
	{/if}
	{#if pull.body?.trim()}
		<div class="wrap-anywhere">
			{#if description}{@render description(pull.body)}{:else}<p class="whitespace-pre-wrap">
					{pull.body}
				</p>{/if}
		</div>
	{/if}
{/snippet}
