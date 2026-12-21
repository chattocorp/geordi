<script lang="ts">
	import { conversationCopy } from './conversation-copy.svelte.ts';
	import { copyText, type ConversationSource } from '#lib/copy-conversation.ts';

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
	const action = conversationCopy(() =>
		source ? copyText({ ...source(), speaker: agentName[agent], running }) : undefined
	);
	const feedback = $derived(action.feedback);
</script>

<span class="grid size-3.5 shrink-0 place-items-center" {@attach action.menu}>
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
