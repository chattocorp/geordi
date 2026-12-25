import {
	defaultPermissionMode,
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

/**
 * What a teammate's session runs on, in words. What was not chosen is the provider's to
 * decide: only a session that reported its model says which that is.
 */
export function memberSetup(
	{ agent, model, effort, permissionMode }: Member,
	harnesses: Harness[] = [],
	reported?: SessionModel
) {
	const harness = harnesses.find((h) => h.agent === agent);
	const listed = (id?: string) => harness?.models.find((m) => m.id === id);
	const current =
		reported?.requested.model === model && reported?.requested.effort === effort
			? reported
			: undefined;
	const runs = { model: model ?? current?.model, effort: effort ?? current?.effort };
	const known = listed(runs.model);
	const name = known?.name ?? runs.model;
	// Some models have no effort to choose.
	const efforts = known?.efforts ?? harness?.efforts;
	const mode =
		permissionMode ?? (harness?.permissionModes && defaultPermissionMode(harness.permissionModes));
	const permissions = mode && permissionName(mode, agent);
	const runsOn = [
		agentName[agent],
		name ? name + (model ? '' : ' (default)') : 'Default model',
		runs.effort
			? effortName(runs.effort) + ' effort' + (effort ? '' : ' (default)')
			: efforts?.length !== 0 && 'Default effort'
	]
		.filter(Boolean)
		.join(' · ');
	return {
		agent,
		/** `Opus · High`; empty where the provider decides both. */
		brief: presetSetup(runs, known),
		runsOn,
		permissions,
		full: [runsOn, permissions].filter(Boolean).join(' · ')
	};
}
export type MemberSetup = ReturnType<typeof memberSetup>;

/** What a teammate's other session has that is not as in the one its row describes. */
export function setupDifference(session: MemberSetup, current: MemberSetup) {
	if (session.agent !== current.agent || session.brief !== current.brief)
		return session.brief || agentName[session.agent] + ' default';
	if (session.permissions !== current.permissions) return session.permissions;
}
