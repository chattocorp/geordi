<script lang="ts">
	import { CONFIG_FILE } from '@geordi/protocol';
	import Button from '@geordi/ui/Button.svelte';
	import Dialog from '#lib/ui/Dialog.svelte';
	import PortConflictDialog from './PortConflictDialog.svelte';
	import type { TaskRunner } from './task-runner.svelte.ts';
	let { runner }: { runner: TaskRunner } = $props();
	const { asking, blocked, config } = $derived(runner);
</script>

<Dialog
	bind:open={() => asking !== null, (open) => !open && runner.cancelApproval()}
	label="Run {asking?.jobs.length === 1 ? 'this command' : 'these commands'}?"
	class="max-w-lg"
>
	<div class="space-y-4 p-6">
		<p class="heading">Run {asking?.jobs.length === 1 ? 'this command' : 'these commands'}?</p>
		<ul class="space-y-2">
			{#each asking?.jobs ?? [] as job (job.name)}
				<li class="space-y-1">
					{#if (asking?.jobs.length ?? 0) > 1 || job.name !== 'run' || job.label}
						<p class="label">
							{job.name === 'teardown'
								? 'teardown, when the workspace is archived'
								: (job.label ?? job.name)}
						</p>
					{/if}
					<pre
						class="rounded-control bg-sunken p-3 code-dense break-all whitespace-pre-wrap">{job.command}</pre>
				</li>
			{/each}
		</ul>
		<p class="text-sm text-muted">
			From the repository's <span class="code-dense">{config?.file ?? CONFIG_FILE}</span>, a file
			the agent can change. They run in your own shell, with everything you are allowed to do. You
			are asked once per command and repository.
		</p>
		<div class="dialog-actions">
			<Button variant="soft" onclick={() => runner.cancelApproval()}>Cancel</Button>
			<Button variant="primary" onclick={runner.agree}>Run</Button>
		</div>
	</div>
</Dialog>

<PortConflictDialog
	conflict={blocked?.conflict ?? null}
	cancel={() => runner.cancelConflict()}
	retry={() => {
		const request = blocked;
		runner.cancelConflict();
		request?.retry();
	}}
/>
