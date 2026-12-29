import {
	AGENTS,
	MODEL_SETTING,
	SETTING,
	sameAgentSettings,
	type Agent,
	type AgentSettings,
	type Harness,
	type Preset
} from '@geordi/protocol';
import { error } from '@sveltejs/kit';
import type { EventStore, GeordiEvent } from './events/index.ts';
import type { Workspace } from './workspace-projection.ts';

/**
 * What an agent started by another runs with: what it inherits, but for what was asked
 * for. An inherited effort goes with a new model only if that model offers it; an effort
 * asked for must be one the model offers (when known: a model not on offer can still be
 * named, as in the UI).
 */
export function settingsFor(
	agent: Agent,
	parent: Workspace | null,
	asked: AgentSettings,
	harness: Harness | undefined
): AgentSettings {
	// Model names and effort levels belong to a provider. Permission modes span providers.
	const inherited = parent && agent === parent.agent ? parent.settings : {};
	const model = asked.model ?? inherited.model;
	const efforts = harness
		? (harness.models.find((offer) => offer.id === model)?.efforts ?? harness.efforts)
		: null;
	if (asked.effort && efforts && !efforts.includes(asked.effort))
		error(
			400,
			efforts.length > 0
				? `${model ? `${model} (${agent})` : agent} offers no effort ${asked.effort}; it offers ${efforts.join(', ')}`
				: `${model ? `${model} (${agent})` : agent} offers no choice of effort`
		);
	const keeps = !asked.model || !efforts || efforts.includes(inherited.effort ?? '');
	const effort = asked.effort ?? (keeps ? inherited.effort : undefined);
	return { model, effort, permissionMode: parent?.settings.permissionMode };
}

/** Only what was chosen, and only what can safely be handed to a CLI. */
export function chosenOf(settings: AgentSettings): AgentSettings {
	const chosen: AgentSettings = {};
	for (const key of ['model', 'effort'] as const) {
		const value = settings[key];
		if (!value) continue;
		if (!(key === 'model' ? MODEL_SETTING : SETTING).test(value))
			error(400, `That is not a ${key}: ${value}`);
		chosen[key] = value;
	}
	if (settings.permissionMode) chosen.permissionMode = settings.permissionMode;
	return chosen;
}

export function startSettings(
	caller: Workspace | null,
	{
		agent,
		model,
		effort,
		preset
	}: { agent?: Agent; model?: string; effort?: string; preset?: Preset },
	offered: Harness[] | null
) {
	const preferred = caller?.agent ?? AGENTS[0];
	const kind =
		preset?.agent ??
		agent ??
		offered?.find((h) => h.agent === preferred)?.agent ??
		offered?.[0]?.agent ??
		preferred;
	if (offered && !offered.some((h) => h.agent === kind))
		error(409, offered.length ? `Provider ${kind} is unavailable` : 'No providers are available');
	const harness = offered?.find((one) => one.agent === kind);
	const settings = preset
		? {
				// the agent's own setup, not the caller's: only the permission mode carries over
				...settingsFor(kind, null, { model: preset.model, effort: preset.effort }, harness),
				permissionMode: caller?.settings.permissionMode
			}
		: settingsFor(kind, caller, { model, effort }, harness);

	return { agent: kind, settings };
}

export function createWorkspaceSettings(
	store: EventStore<GeordiEvent>,
	find: (id: string) => Workspace
) {
	/**
	 * Changes the settings for the next turn. A running turn keeps its settings.
	 */
	return function configure(
		id: string,
		settings: AgentSettings,
		actor: string | null = null,
		agent?: Agent
	) {
		const workspace = find(id);
		if (workspace.archivedAt) error(409, 'This workspace is archived');
		const chosen = chosenOf({
			...settings,
			permissionMode: settings.permissionMode ?? workspace.settings.permissionMode
		});
		if (agent && agent !== workspace.agent) {
			if (workspace.status !== 'idle' || workspace.pendingMessages?.length)
				error(409, 'Wait for the agent to finish before switching providers.');
		} else if (sameAgentSettings(chosen, workspace.settings)) return;
		store.append(
			{
				type: 'workspace.configured',
				stream: `workspace:${id}`,
				data: { id, settings: chosen, ...(agent && { agent }) }
			},
			{ actor }
		);
	};
}
