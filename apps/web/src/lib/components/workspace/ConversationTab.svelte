<script lang="ts">
	import { onDestroy } from 'svelte';
	import { copyText, type ConversationSource } from '#lib/copy-conversation.ts';
	import { contextMenu } from '#lib/ui/menu.svelte.ts';
	import type { Agent } from '@geordi/protocol';
	import AgentAvatar from '@geordi/ui/AgentAvatar.svelte';
	import { agentName } from '#lib/format.ts';
	import Spinner from '@geordi/ui/Spinner.svelte';

	let {
		agent,
		source,
		title = 'Conversation',
		subagent,
		waiting = false,
		running
	}: {
		agent: Agent;
		source?: () => Omit<ConversationSource, 'speaker' | 'running'>;
		subagent?: 'native' | 'delegated';
		waiting?: boolean;
		title?: string;
		running: boolean;
	} = $props();
	let feedback = $state<'Copied' | 'Copy failed' | ''>('');
	let reset: ReturnType<typeof setTimeout>;
	onDestroy(() => clearTimeout(reset));
	async function copy(markdown: string) {
		clearTimeout(reset);
		try {
			await navigator.clipboard.writeText(markdown);
			feedback = 'Copied';
		} catch {
			feedback = 'Copy failed';
		}
		reset = setTimeout(() => (feedback = ''), 1800);
	}
	// The shared tab owns the button and its padding. Include both and keyboard invocation.
	function menu(node: HTMLElement) {
		const tab = node.closest<HTMLElement>('[role=tab]')?.parentElement;
		if (!tab) return;
		return contextMenu(() => {
			if (!source) return [];
			const markdown = copyText({ ...source(), speaker: agentName[agent], running });
			return [
				{
					label: 'Copy conversation',
					icon: 'icon-[lucide--copy]',
					disabled: !markdown,
					onselect: () => {
						if (markdown) void copy(markdown);
					}
				}
			];
		})(tab);
	}
</script>

<span class="grid size-3.5 shrink-0 place-items-center" {@attach menu}>
	{#if feedback}
		<span
			class={[
				'size-3.5',
				feedback === 'Copied'
					? 'icon-[lucide--check] text-ok'
					: 'icon-[lucide--alert-circle] text-danger'
			]}
			title={feedback}
		></span>
		<span class="sr-only" role="status">{feedback}</span>
	{:else if subagent}
		<span
			class={[
				'size-3.5',
				subagent === 'delegated' ? 'icon-[lucide--bot]' : 'icon-[lucide--git-branch]'
			]}
			role="img"
			aria-label={subagent === 'delegated' ? 'Delegated workspace' : 'Subagent'}
		></span>
	{:else if waiting}
		<span
			class="icon-[lucide--clock] size-3.5 text-muted"
			role="img"
			aria-label="Waiting for daemon"
		></span>
	{:else if running}
		<Spinner label={`${agentName[agent]} working`} />
	{:else}
		<AgentAvatar {agent} bare />
	{/if}
</span>
<span class="max-w-48 truncate" title={feedback || title}>{title}</span>

{#if subagent && waiting}
	<span class="icon-[lucide--clock] size-3.5 text-muted" role="img" aria-label="Waiting for daemon"
	></span>
{:else if subagent && running}
	<Spinner label="Working" />
{/if}
