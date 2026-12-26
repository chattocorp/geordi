<script module lang="ts">
	import type { Snippet, ComponentProps } from 'svelte';
	import type ReplyComposer from '@geordi/ui/ReplyComposer.svelte';
	export type SessionControls = Pick<
		ComponentProps<typeof ReplyComposer>,
		'options' | 'meter' | 'completions' | 'completionsLabel' | 'waiting'
	> & { problem?: string };
</script>

<script lang="ts">
	import type { Workspace } from '#lib/server/workspaces.ts';
	import type { Navigation, WorkspaceUpdate } from '#lib/server/views.ts';
	import { configureWorkspace } from '../../../routes/workspaces.remote';
	import { follow } from '#lib/live.svelte.ts';
	import type { AgentCommand } from '@geordi/protocol';
	import type { Limits } from '#lib/server/limits.ts';
	import HarnessPicker, { resolveChoice, type HarnessChoice } from './HarnessPicker.svelte';
	import ContextMeter from './ContextMeter.svelte';

	let {
		workspace,
		children
	}: {
		workspace: Workspace & Pick<WorkspaceUpdate, 'background' | 'sessionModel' | 'pendingDelivery'>;
		children: Snippet<[SessionControls]>;
	} = $props();
	const offered = follow<Navigation>('navigation');
	const harnesses = $derived(
		offered.current?.harnesses?.filter(
			(h) =>
				h.agent === workspace.agent ||
				(workspace.status === 'idle' && !workspace.background?.length)
		)
	);
	let configurationProblem = $state('');
	const choice = $derived.by((): HarnessChoice => {
		const { model } = workspace.settings;
		const listed = harnesses
			?.find((h) => h.agent === workspace.agent)
			?.models.some((known) => known.id === model);
		return {
			agent: workspace.agent,
			settings: { [workspace.agent]: { ...workspace.settings, named: !!model && !listed } }
		};
	});
	const configure = async (next: HarnessChoice) => {
		if (!harnesses?.length) return;
		const { model, permissionMode } = next.settings[next.agent] ?? {};
		const { effort } = resolveChoice(harnesses, next, workspace.sessionModel);
		configurationProblem = '';
		try {
			await configureWorkspace({
				workspaceId: workspace.id,
				from: workspace.agent,
				agent: next.agent,
				model,
				effort,
				permissionMode
			});
		} catch {
			configurationProblem =
				'Could not change the model. Check the daemon connection and wait for background tasks to finish.';
		}
	};

	// the model that answers next, by its name, for the limits that hold for it alone (`Week (Opus)`)
	const model = $derived(
		resolveChoice(harnesses ?? [], choice, workspace.sessionModel).model?.name ??
			workspace.sessionModel?.model
	);

	// The agent's own commands and skills, offered as one types `/`: once it has said which.
	const commands = follow<AgentCommand[] | null>('commands', () => workspace.id);
	// how much of each subscription's usage limits is used: in the context meter and the model list
	const limits = follow<Limits>('limits');
	const completions = $derived(
		(commands.current ?? []).map(({ name, description, hint }) => ({
			text: '/' + name,
			href:
				'/workspaces/' + encodeURIComponent(workspace.id) + '?skill=' + encodeURIComponent(name),
			description,
			hint
		}))
	);
</script>

{#snippet options()}
	{#if harnesses?.length}<HarnessPicker
			{harnesses}
			{choice}
			sessionModel={workspace.sessionModel}
			limits={limits.current}
			startedAs={workspace.preset?.label}
			confirmProvider
			onchange={configure}
		/>{/if}
{/snippet}
{#snippet meter()}<ContextMeter
		usage={workspace.usage}
		agent={workspace.agent}
		limits={limits.current?.[workspace.agent]}
		{model}
	/>{/snippet}

{@render children({
	options,
	meter,
	completions,
	completionsLabel: 'Commands',
	waiting: !!workspace.pendingDelivery && offered.current?.harnesses === null,
	problem: configurationProblem
})}
