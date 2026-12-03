<script lang="ts">
	import Button from '@geordi/ui/Button.svelte';
	import { openMenu } from '#lib/ui/menu.svelte.ts';

	let {
		title,
		href,
		direct,
		onmessage,
		ondirect,
		onstop
	}: {
		title: string;
		href: string;
		direct: boolean;
		onmessage?: (event: MouseEvent) => void;
		ondirect: (direct: boolean) => void;
		onstop?: () => void;
	} = $props();
</script>

{#if direct}
	<div class="flex items-center justify-between gap-2 pb-2 text-xs text-muted">
		<span>Replying directly to this agent</span>
		<Button variant="ghost" size="sm" onclick={() => ondirect(false)}>Close direct reply</Button>
	</div>
{:else}
	<div class="flex flex-wrap items-center justify-between gap-2 rounded-card raised px-3 py-2">
		<div class="flex min-w-0 items-center gap-2 text-xs text-muted">
			<span class="icon-[lucide--git-branch] size-4 shrink-0" aria-hidden="true"></span>
			<p class="min-w-0 truncate" {title}>
				Supervised by <span class="font-medium text-ink">{title}</span>
			</p>
		</div>
		<div class="ml-auto flex items-center gap-1">
			<Button
				variant="primary"
				size="sm"
				icon="icon-[lucide--message-square]"
				{href}
				onclick={onmessage}
				data-message-supervisor
			>
				Message supervisor
			</Button>
			<Button
				variant="ghost"
				icon="icon-[lucide--ellipsis]"
				label="Conversation menu"
				aria-haspopup="menu"
				onclick={(event) =>
					openMenu(event.currentTarget, [
						{
							label: 'Message this agent directly…',
							icon: 'icon-[lucide--message-square]',
							onselect: () => ondirect(true)
						},
						...(onstop
							? [{ label: 'Stop agent', icon: 'icon-[lucide--square]', onselect: onstop }]
							: [])
					])}
			/>
		</div>
	</div>
{/if}
