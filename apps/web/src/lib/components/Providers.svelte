<script lang="ts">
	import { AGENTS, type Agent, type AgentExecutables, type Harness } from '@geordi/protocol';
	import AgentAvatar from '@geordi/ui/AgentAvatar.svelte';
	import Button from '@geordi/ui/Button.svelte';
	import Segmented from '@geordi/ui/Segmented.svelte';
	import { agentName } from '#lib/format.ts';
	import { problemOf } from '#lib/problem.ts';
	import Notice from '#lib/ui/Notice.svelte';

	let {
		harnesses,
		active,
		executables,
		onsavexecutables,
		identifyClaude,
		onidentify
	}: {
		harnesses: Harness[] | null | undefined;
		active: Agent[];
		executables?: AgentExecutables;
		onsavexecutables?: (change: AgentExecutables) => Promise<void>;
		/** Whether Claude Code is told that Geordi started it; unknown while loading. */
		identifyClaude?: boolean;
		onidentify?: (on: boolean) => void;
	} = $props();

	let edits = $state<AgentExecutables>({});
	let saving = $state(false);
	let saved = $state(false);
	let problem = $state('');
	const change = $derived.by(() => {
		const change: AgentExecutables = {};
		for (const agent of AGENTS) {
			const path = edits[agent]?.trim();
			if (path !== undefined && path !== (executables?.[agent] ?? '')) change[agent] = path;
		}
		return change;
	});
	const dirty = $derived(Object.keys(change).length > 0);

	async function save(event: SubmitEvent) {
		event.preventDefault();
		if (!onsavexecutables || saving || !dirty) return;
		saving = true;
		problem = '';
		try {
			await onsavexecutables(change);
			edits = {};
			saved = true;
		} catch (error) {
			problem = problemOf(error, 'Could not save executable paths.');
		} finally {
			saving = false;
		}
	}
</script>

<h2 class="heading">Providers</h2>
<p class="pb-4 text-sm text-muted">
	{#if harnesses === null}
		Daemon offline. Provider status is unknown.
	{:else if harnesses === undefined}
		Checking provider status…
	{:else}
		Programs on the machine that runs your agents.
	{/if}
</p>
<ul class="card p-2">
	{#each AGENTS as agent (agent)}
		{@const available = harnesses?.some((offer) => offer.agent === agent)}
		{@const turns = active.filter((kind) => kind === agent).length}
		<li class="flex flex-wrap items-center gap-3 px-2 py-2">
			<span aria-hidden="true"><AgentAvatar {agent} /></span>
			<div class="flex-1">
				<p class="text-sm font-medium">{agentName[agent]}</p>
				<p class="text-xs text-muted">
					{!harnesses ? 'Unknown' : available ? 'Available' : 'Executable not found'}
				</p>
			</div>
			{#if harnesses && (available || turns)}
				<span class={['text-sm', turns ? 'text-accent-ink' : 'text-muted']}>
					{turns ? `${turns} active ${turns === 1 ? 'turn' : 'turns'}` : 'Idle'}
				</span>
			{/if}
		</li>
	{/each}
</ul>
{#if executables && onsavexecutables}
	<form class="space-y-3 pt-6" onsubmit={save}>
		<div>
			<h3 class="heading">Executable paths</h3>
			<p class="text-sm text-muted">
				Use absolute paths to a CLI or wrapper script on the daemon’s machine. Leave a field empty
				for automatic detection. Changes apply to new sessions.
			</p>
		</div>
		{#each AGENTS as agent (agent)}
			<label class="block text-sm">
				{agentName[agent]} executable
				<input
					class="mt-1 w-full input"
					value={edits[agent] ?? executables[agent] ?? ''}
					oninput={(event) => {
						edits[agent] = event.currentTarget.value;
						saved = false;
						problem = '';
					}}
					disabled={saving}
					maxlength={4096}
					placeholder="Automatic"
					spellcheck={false}
					autocomplete="off"
				/>
			</label>
		{/each}
		{#if problem}<Notice>{problem}</Notice>{/if}
		<div class="flex items-center justify-end gap-3">
			<span class="text-sm text-muted" role="status">{saved ? 'Saved' : ''}</span>
			<Button type="submit" disabled={saving || !dirty}>
				{saving ? 'Saving…' : 'Save executable paths'}
			</Button>
		</div>
	</form>
{/if}
{#if identifyClaude !== undefined && onidentify}
	<div class="flex items-center justify-between gap-4 pt-6">
		<div>
			<p class="text-sm font-medium">Identify Geordi to Claude Code</p>
			<p class="text-sm text-muted">
				Experimental. Claude Code sessions identify Geordi as their client.
			</p>
		</div>
		<Segmented
			label="Identify Geordi to Claude Code"
			bind:value={() => (identifyClaude ? 'on' : 'off'), (value) => onidentify(value === 'on')}
			options={[
				{ value: 'on', label: 'On' },
				{ value: 'off', label: 'Off' }
			]}
		/>
	</div>
{/if}
