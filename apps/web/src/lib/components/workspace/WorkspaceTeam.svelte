<script lang="ts">
	import type { Preset } from '@geordi/protocol';
	import TeamAvatar from '@geordi/ui/TeamAvatar.svelte';
	let { roles, available }: { roles: Preset[]; available: Preset[] } = $props();
	const missing = $derived(roles.filter((role) => !available.includes(role)));
</script>

{#if roles.length}
	<div class="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 pt-3">
		{#if available.length}
			<ul aria-label="Team" class="flex min-w-0 flex-wrap gap-3">
				{#each available as role (role.name)}
					<li
						title={role.description ?? role.label}
						class="flex min-w-0 items-center gap-1.5 text-xs text-muted"
					>
						<TeamAvatar name={role.label} /><span class="truncate">{role.label}</span>
					</li>
				{/each}
			</ul>
		{/if}
		{#if missing.length}
			<p class="text-xs text-muted" role="status">
				{#if available.length}
					Unavailable roles · {missing.map((role) => role.label).join(', ')}
				{:else}
					No provider for the configured roles is available. Choose a model to start with one agent.
				{/if}
			</p>
		{/if}
	</div>
{/if}
