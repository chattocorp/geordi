<script lang="ts" module>
	import { availablePresets } from '#lib/available-presets.ts';
	import {
		effortName,
		permissionIcons,
		permissionName,
		permissionShort,
		presetSetup
	} from './agent-setup.ts';
	import {
		MODEL_SETTING,
		defaultPermissionMode,
		type Agent,
		type AgentSettings,
		type PermissionMode,
		type Preset,
		type SessionModel,
		type Harness
	} from '@geordi/protocol';

	/**
	 * Who should do the work, and how each agent was last set up. `named` marks a model that
	 * was typed in rather than picked from the agent's list.
	 */
	export type HarnessChoice = {
		agent: Agent;
		settings: Partial<Record<Agent, AgentSettings & { named?: boolean }>>;
		/** One of the repository's agents (FDR-026), by name: its agent, model and effort, not `settings`'. */
		preset?: string;
	};

	/**
	 * What a choice comes to, given what is on offer now. What was chosen before may be gone
	 * (another daemon, a CLI update): then it is the agent's first model, and its own effort.
	 * An agent that names no models has none to choose: its CLI decides. A model that was
	 * typed in is taken as it is: only the agent's CLI knows whether it exists.
	 */
	export function resolveChoice(
		harnesses: Harness[],
		choice: HarnessChoice,
		sessionModel?: SessionModel,
		/** The repository's agents: a remembered one that is not among them is no choice. */
		presets: Preset[] = []
	) {
		const preset = presets.find(
			(one) => one.name === choice.preset && harnesses.some((h) => h.agent === one.agent)
		);
		if (preset) return resolvePreset(harnesses, choice, preset);
		const harness = harnesses.find((harness) => harness.agent === choice.agent) ?? harnesses[0];
		const wanted = choice.settings[harness?.agent] ?? {};
		const model =
			harness?.models.find((model) => model.id === wanted.model) ??
			(wanted.named && wanted.model && MODEL_SETTING.test(wanted.model)
				? { id: wanted.model, name: wanted.model, efforts: harness.efforts }
				: harness?.agent === 'opencode'
					? undefined
					: harness?.models[0]);
		const reported =
			harness?.agent === 'opencode' && sessionModel?.requested.model === wanted.model
				? sessionModel
				: undefined;
		const resolvedModel = reported?.model
			? harness?.models.find((m) => m.id === reported.model)
			: undefined;
		const efforts = model?.efforts ?? resolvedModel?.efforts ?? harness?.efforts ?? [];
		const effort = efforts.find((effort) => effort === wanted.effort);
		const permissionModes = harness?.permissionModes ?? [];
		return {
			harness,
			model,
			reported,
			resolvedModel,
			efforts,
			effort,
			permissionModes,
			// What was chosen stays chosen where the agent's computer can't run it so (FDR-017):
			// its turns are refused, rather than run with more permissions than were chosen.
			permissionMode: wanted.permissionMode ?? defaultPermissionMode(permissionModes),
			preset: undefined
		};
	}

	/** A repository's agent: its agent, model and effort, as it says; the permission mode as chosen. */
	function resolvePreset(harnesses: Harness[], choice: HarnessChoice, preset: Preset) {
		const harness = harnesses.find((harness) => harness.agent === preset.agent)!;
		const model = preset.model
			? (harness.models.find((model) => model.id === preset.model) ?? {
					id: preset.model,
					name: preset.model,
					efforts: harness.efforts
				})
			: undefined;
		const permissionModes = harness.permissionModes ?? [];
		return {
			harness,
			model,
			reported: undefined,
			resolvedModel: undefined,
			// not a choice: the agent says
			efforts: [] as string[],
			effort: preset.effort,
			permissionModes,
			permissionMode:
				choice.settings[harness.agent]?.permissionMode ?? defaultPermissionMode(permissionModes),
			preset
		};
	}
</script>

<script lang="ts">
	import AgentAvatar from '@geordi/ui/AgentAvatar.svelte';
	import { agentName } from '#lib/format.ts';
	import { effortShortcut, modelShortcut } from '@geordi/ui/keys';
	import Select, { type SelectOption } from '#lib/ui/Select.svelte';
	import Dialog from '#lib/ui/Dialog.svelte';
	import Button from '@geordi/ui/Button.svelte';
	import Battery from '#lib/components/Battery.svelte';
	import { charge } from '#lib/limits.ts';
	import type { Limits } from '#lib/server/limits.ts';

	type Props = {
		/** What each agent can be asked to run. */
		harnesses: Harness[];
		choice: HarnessChoice;
		sessionModel?: SessionModel;
		/** What each agent's usage limits leave, shown beside its models. */
		limits?: Limits;
		/** The repository's agents (FDR-026), listed before the models. */
		presets?: Preset[];
		/** Whether picking one of them picks a team's lead: a model then works without the team. */
		team?: boolean;
		creating?: boolean;
		/** The repository's agent a workspace was started as: named before its model. */
		startedAs?: string;
		confirmProvider?: boolean;
		onchange(choice: HarnessChoice): void;
	};
	let {
		harnesses,
		choice,
		sessionModel,
		limits = {},
		presets = [],
		team = false,
		creating = false,
		startedAs,
		confirmProvider = false,
		onchange
	}: Props = $props();

	const {
		harness,
		model,
		reported,
		resolvedModel,
		efforts,
		effort,
		permissionModes,
		permissionMode,
		preset
	} = $derived(resolveChoice(harnesses, choice, sessionModel, presets));

	const reportedEffort = $derived(
		reported?.requested.effort === effort ? reported?.effort : undefined
	);
	const defaultModel = $derived(
		reported?.model && !model
			? 'OpenCode default · ' + (resolvedModel?.name ?? reported.model)
			: 'OpenCode'
	);
	const defaultEffort = $derived(
		reportedEffort ? 'Default · ' + effortName(reportedEffort) : 'Default effort'
	);

	// One list of everything that can do the work: every agent's models. An agent that names
	// none is there itself.
	const SEPARATOR = '/';
	/** What marks a repository's agent among the options: no agent's name has it. */
	const PRESET = '@';
	const offeredPresets = $derived(availablePresets(presets, harnesses));
	const presetOptions = $derived(
		offeredPresets.map((one): SelectOption => ({
			value: PRESET + one.name,
			label: one.label,
			description: one.description,
			keywords: `${one.name} ${agentName[one.agent]} ${one.model ?? ''}`,
			group: team ? 'Team lead' : 'Agents'
		}))
	);
	const presetNamed = (option: SelectOption) =>
		option.value.startsWith(PRESET)
			? offeredPresets.find((one) => PRESET + one.name === option.value)
			: undefined;
	const modelOptions = $derived(
		harnesses.flatMap(({ agent, models }): SelectOption[] => {
			// the chosen model is in the list even if it was typed in
			const all =
				agent === harness.agent && model && !models.includes(model) ? [...models, model] : models;
			const byName = Object.groupBy(all, (item) => item.name);
			const group = agentName[agent];
			const entries = all.map((model) => ({
				value: agent + SEPARATOR + model.id,
				group,
				label: (byName[model.name]?.length ?? 0) > 1 ? `${model.name} (${model.id})` : model.name,
				keywords: `${agentName[agent]} ${model.id}`
			}));
			if (agent === 'opencode' || !entries.length)
				return [
					{
						value: agent + SEPARATOR,
						group,
						label: agent === 'opencode' ? defaultModel : agentName[agent]
					},
					...entries
				];
			return entries;
		})
	);
	const options = $derived([...presetOptions, ...modelOptions]);

	const permissions = $derived({
		auto:
			harness.agent === 'opencode'
				? 'Use your OpenCode permission rules. Geordi declines approval requests.'
				: `${agentName[harness.agent]} reviews actions. Geordi declines manual approval requests.`,
		sandboxed:
			'No approval needed, even outside the worktree. Selected private folders and mounted drives are blocked.',
		'full-access': 'Run commands as your user without approval or sandbox restrictions.'
	} satisfies Record<PermissionMode, string>);

	/** A model by a name we don't know (a specific version, say), for each agent to try. */
	const named = (typed: string): SelectOption[] =>
		MODEL_SETTING.test(typed)
			? harnesses.map(({ agent }) => ({
					value: agent + SEPARATOR + typed,
					label: `Use “${typed}” with ${agentName[agent]}`
				}))
			: [];
	const agentOf = (option: SelectOption) =>
		presetNamed(option)?.agent ?? (option.value.split(SEPARATOR)[0] as Agent);

	/** A choice of model, effort or permissions; that of a model is no longer an agent's. */
	const set = (
		agent: Agent,
		settings: HarnessChoice['settings'][Agent],
		{ keepPreset = false } = {}
	) =>
		onchange({
			agent,
			settings: { ...choice.settings, [agent]: { ...choice.settings[agent], ...settings } },
			...(keepPreset && preset && { preset: preset.name })
		});

	let pending = $state<{ agent: Agent; model?: string; named: boolean }>();
	function pick(value: string) {
		if (value.startsWith(PRESET)) {
			const name = value.slice(PRESET.length);
			const agent = offeredPresets.find((one) => one.name === name)?.agent;
			if (agent) onchange({ ...choice, agent, preset: name });
			return;
		}
		const separator = value.indexOf(SEPARATOR);
		const agent = value.slice(0, separator) as Agent;
		const id = value.slice(separator + 1);
		const listed = harnesses.find((h) => h.agent === agent)?.models.some((m) => m.id === id);
		const settings = { model: id || undefined, named: !!id && !listed };
		if (confirmProvider && agent !== choice.agent) pending = { agent, ...settings };
		else set(agent, settings);
	}
	let switching = $state(false);
	async function switchProvider() {
		if (!pending) return;
		const { agent, model, named } = pending;
		switching = true;
		try {
			await set(agent, { model, named });
		} finally {
			switching = false;
			pending = undefined;
		}
	}
</script>

{#if pending}
	{@const provider = agentName[pending.agent]}
	<Dialog
		label="Switch to {provider}?"
		class="max-w-lg"
		bind:open={
			() => !!pending,
			(open) => {
				if (!open && !switching) pending = undefined;
			}
		}
	>
		<div class="flex flex-col gap-4 p-6">
			<p class="heading">Switch to {provider}?</p>
			<p class="text-sm">
				Your next message starts a new session with {provider}. Geordi will include recent messages
				and replies from this conversation. Images and tool output stay here.
			</p>
			<p class="text-sm text-muted">Sending the history again uses tokens and may cost extra.</p>
			<div class="dialog-actions">
				<Button variant="soft" disabled={switching} onclick={() => (pending = undefined)}>
					Cancel
				</Button>
				<Button variant="primary" busy={switching} onclick={switchProvider}>Switch provider</Button>
			</div>
		</div>
	</Dialog>
{/if}

<Select
	label={team && preset ? 'Team lead' : 'Model'}
	hint={team
		? 'Choose a repository role to lead the team, or a model to work with a single agent.'
		: creating
			? 'Geordi saves your model, effort and permissions in this browser.'
			: undefined}
	shortcut={modelShortcut}
	{options}
	create={named}
	bind:value={
		() => (preset ? PRESET + preset.name : harness.agent + SEPARATOR + (model?.id ?? '')), pick
	}
>
	{#snippet trigger()}
		<!-- the tile sits as far from the button's left edge as from its top and bottom -->
		<span class="-ml-1 flex"><AgentAvatar agent={harness.agent} size="sm" /></span>
		{@const modelLabel =
			model?.name ?? (harness.agent === 'opencode' ? defaultModel : agentName[harness.agent])}
		{#if preset}
			{#if team}<span class="text-muted">Lead</span>{/if}<span class="truncate text-ink">
				{preset.label}
			</span>
		{:else if startedAs}
			<!-- who it is, then what it runs on now: that may have been changed since -->
			<span class="shrink-0 text-ink @max-sm/reply:hidden">{startedAs}</span>
			<span class="truncate">{modelLabel}</span>
		{:else}
			<span class="truncate text-ink">{modelLabel}</span>
		{/if}
	{/snippet}
	{#snippet icon(option)}
		<AgentAvatar agent={agentOf(option)} size="sm" />
	{/snippet}
	{#snippet aside(option)}
		{@const agent = agentOf(option)}
		{@const one = presetNamed(option)}
		<!-- by its label, for the limits that hold for one model alone (`Week (Opus)`) -->
		{@const battery = one ? null : charge(limits[agent] ?? [], option.label)}
		{#if one}
			<!-- what a repository's agent runs on, where it says -->
			{@const setup = presetSetup(
				one,
				harnesses.find((h) => h.agent === one.agent)?.models.find((m) => m.id === one.model)
			)}
			{#if setup}<span class="shrink-0 text-sm text-muted">{setup}</span>{/if}
		{:else if battery}<Battery
				left={battery.left}
				tone={battery.tone}
				label="{agentName[agent]} usage: {Math.round(battery.left * 100)}% left"
			/>{/if}
	{/snippet}
</Select>

{#if efforts.length}
	<Select
		label="Reasoning effort"
		hint={`Default uses ${agentName[harness.agent]}’s setting. Higher effort can take longer and use more tokens.`}
		shortcut={effortShortcut}
		options={[
			{ value: '', label: defaultEffort },
			...efforts.map((effort) => ({ value: effort, label: effortName(effort) }))
		]}
		bind:value={() => effort ?? '', (level) => set(harness.agent, { effort: level || undefined })}
	>
		{#snippet trigger()}
			<span class={['truncate', effort && 'text-ink']}>
				{#if effort}{effortName(effort)}{:else if reportedEffort}{defaultEffort}{:else}Default<span
						class="@max-xl/reply:hidden"
					>
						effort
					</span>{/if}
			</span>
		{/snippet}
	</Select>
{:else if reportedEffort}
	<span class="text-sm text-muted">{effortName(reportedEffort)} effort</span>
{/if}

<Select
	label="Permission mode"
	title={permissionName(permissionMode, harness.agent)}
	options={(['auto', 'sandboxed', 'full-access'] satisfies PermissionMode[])
		.map((value): SelectOption<PermissionMode> => ({
			value,
			label: permissionName(value, harness.agent),
			description: permissions[value]
		}))
		.filter((option) => permissionModes.includes(option.value) || option.value === permissionMode)
		.map((option) =>
			permissionModes.includes(option.value)
				? option
				: {
						...option,
						label: `${option.label} · unavailable`,
						description: 'Choose an available mode to run this agent.'
					}
		)}
	bind:value={
		() => permissionMode,
		(value) => set(harness.agent, { permissionMode: value }, { keepPreset: true })
	}
>
	{#snippet trigger()}
		<span aria-hidden="true" class={['size-4 shrink-0', permissionIcons[permissionMode]]}></span>
		{#if permissionModes.includes(permissionMode)}
			<span class="truncate @max-xl/reply:hidden">
				{permissionName(permissionMode, harness.agent)}
			</span>
			<span class="hidden truncate @max-xl/reply:inline @max-2xs/reply:sr-only">
				{permissionShort(permissionMode, harness.agent)}
			</span>
		{:else}
			<span class="truncate">{permissionName(permissionMode, harness.agent)} · unavailable</span>
		{/if}
	{/snippet}
	{#snippet icon(option)}
		<span aria-hidden="true" class={['size-4 shrink-0', permissionIcons[option.value]]}></span>
	{/snippet}
</Select>
