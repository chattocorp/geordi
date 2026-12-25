import {
	defaultPermissionMode,
	type Agent,
	type AgentSettings,
	type Harness,
	type PermissionMode,
	type Preset,
	type SessionModel
} from '@geordi/protocol';
import { agentName } from '#lib/format.ts';
import type { Member } from './team-work.ts';

const EFFORT_NAMES: Record<string, string> = { xhigh: 'Extra high' };
export const effortName = (effort: string) =>
	EFFORT_NAMES[effort] ?? effort.charAt(0).toUpperCase() + effort.slice(1);

export const permissionName = (mode: PermissionMode, agent: Harness['agent']) =>
	({
		auto: agent === 'opencode' ? 'Configured permissions' : 'Auto Mode',
		sandboxed: 'Full Permissions (Sandboxed)',
		'full-access': 'Full Permissions'
	})[mode];

/** What a repository's agent runs on, in a few words: `Opus · High`. */
export const presetSetup = (preset: Pick<Preset, 'model' | 'effort'>, model?: { name: string }) =>
	[model?.name ?? preset.model, preset.effort && effortName(preset.effort)]
		.filter(Boolean)
		.join(' · ');

/** What some settings come to, in words. */
function describe(
	agent: Agent,
	{ model, effort, permissionMode }: AgentSettings,
	harness?: Harness,
	reported?: SessionModel
) {
	const current =
		reported?.requested.model === model && reported?.requested.effort === effort
			? reported
			: undefined;
	const runs = { model: model ?? current?.model, effort: effort ?? current?.effort };
	const known = harness?.models.find((m) => m.id === runs.model);
	// Two providers can call their models the same.
	const unique = known && harness?.models.filter((m) => m.name === known.name).length === 1;
	const name = unique ? known.name : runs.model;
	// Some models have no effort to choose.
	const efforts = known?.efforts ?? harness?.efforts;
	const mode =
		permissionMode ?? (harness?.permissionModes && defaultPermissionMode(harness.permissionModes));
	return {
		...runs,
		mode,
		/** `Opus · High`; empty where the provider decides both. */
		brief: presetSetup(runs, name ? { name } : undefined),
		words: {
			model: name ? name + (model ? '' : ' (default)') : 'Default model',
			effort: runs.effort
				? effortName(runs.effort) + ' effort' + (effort ? '' : ' (default)')
				: efforts?.length !== 0 && 'Default effort',
			permissions: mode && permissionName(mode, agent)
		}
	};
}
const line = (...parts: (string | false | undefined)[]) => parts.filter(Boolean).join(' · ');

/**
 * What a teammate's session runs on, in words. What was not chosen is the provider's to
 * decide: only a session that reported its model says which that is. Settings changed while
 * it works wait for its next turn.
 */
export function memberSetup(member: Member, harnesses: Harness[] = [], reported?: SessionModel) {
	const { agent, runningSettings } = member;
	const harness = harnesses.find((h) => h.agent === agent);
	const chosen = runningSettings ?? member;
	const { words, ...running } = describe(agent, chosen, harness, reported);
	const next = describe(agent, member, harness, reported);
	// By what was chosen: a session reports its defaults only for the settings it runs with.
	const waiting = line(
		member.model !== chosen.model && next.words.model,
		member.effort !== chosen.effort && next.words.effort,
		next.mode !== running.mode && next.words.permissions
	);
	const runsOn = line(agentName[agent], words.model, words.effort);
	const change = waiting && 'From the next turn: ' + waiting;
	return {
		agent,
		...running,
		runsOn,
		permissions: words.permissions,
		/** What changes with the next turn, if anything. */
		change,
		full: line(runsOn, words.permissions) + (change && '. ' + change)
	};
}
export type MemberSetup = ReturnType<typeof memberSetup>;

/** What a teammate's other session has that is not as in the one its row describes. */
export function setupDifference(session: MemberSetup, current: MemberSetup) {
	if ((['agent', 'model', 'effort'] as const).some((key) => session[key] !== current[key]))
		return session.brief || agentName[session.agent] + ' default';
	if (session.mode !== current.mode) return session.permissions;
}
