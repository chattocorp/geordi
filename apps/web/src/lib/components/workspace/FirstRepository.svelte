<script module lang="ts">
	export const installAgent = 'Install Claude Code, Codex, or OpenCode to start a workspace.';
</script>

<script lang="ts">
	import Button from '@geordi/ui/Button.svelte';

	let { add, missingAgent }: { add: () => void; missingAgent: boolean } = $props();
</script>

<section class="mx-auto max-w-md py-8 text-center">
	<h2 class="title">Start with a repository</h2>
	<p class="mt-3 text-pretty text-muted">
		Choose a local Git repository. Each workspace gets its own branch and working folder, so you can
		work on several tasks at once without switching branches in your checkout.
	</p>
	<div class="mt-6">
		<Button variant="primary" icon="icon-[lucide--folder-plus]" onclick={add}>
			Add repository…
		</Button>
	</div>
	{#if missingAgent}
		<p role="status" class="mt-4 text-sm text-balance text-muted">{installAgent}</p>
	{/if}
</section>
