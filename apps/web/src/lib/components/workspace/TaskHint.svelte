<script lang="ts">
	import { CONFIG_FILE } from '@geordi/protocol';
	import Button from '@geordi/ui/Button.svelte';
	import { problemOf } from '#lib/problem.ts';

	let { ask }: { ask: (text: string) => Promise<void> } = $props();

	let sending = $state(false);
	let problem = $state<string>();

	async function setup() {
		sending = true;
		problem = undefined;
		try {
			await ask(
				`Set up Geordi tasks for this project in ${CONFIG_FILE}. Use the project's existing commands for common tasks like running tests or starting a dev server. Preserve any existing settings and validate the configuration.`
			);
		} catch (error) {
			problem = problemOf(error, 'Could not send the request');
		} finally {
			sending = false;
		}
	}
</script>

<div class="max-h-full max-w-sm overflow-y-auto px-4 pb-2 text-center text-pretty">
	<p class="font-medium text-ink">No tasks configured</p>
	<p class="mt-1">
		Add tasks to <code class="code">{CONFIG_FILE}</code> to run tests or start a dev server here.
	</p>
	<Button class="mt-3 text-ink" busy={sending} onclick={setup}>Ask agent to set up tasks</Button>
	{#if problem}
		<p class="mt-2 text-danger" role="alert">{problem}</p>
	{/if}
</div>
