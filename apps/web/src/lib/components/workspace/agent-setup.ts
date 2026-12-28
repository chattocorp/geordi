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

/** The same in a row labelled Permissions. */
const permissionLabel = (mode: PermissionMode, agent: Harness['agent']) =>
	({
		auto: agent === 'opencode' ? 'Configured' : 'Auto',
		sandboxed: 'Full (Sandboxed)',
		'full-access': 'Full'
	})[mode];

/** Short enough for two beside each other in a narrow pane: `Full → Sandbox`. */
export const permissionShort = (mode: PermissionMode, agent: Harness['agent']) =>
	({
		auto: agent === 'opencode' ? 'Config' : 'Auto',
		sandboxed: 'Sandbox',
		'full-access': 'Full'
	})[mode];

export const permissionIcons: Record<PermissionMode, string> = {
	auto: 'icon-[lucide--radar]',
	sandboxed: 'icon-[lucide--shield-check]',
	'full-access': 'icon-[lucide--key-round]'
};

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
	const mode =
		permissionMode ?? (harness?.permissionModes && defaultPermissionMode(harness.permissionModes));
	/** What was not chosen is the provider's to decide. */
	const word = (value: string | undefined, chosen?: string) =>
		value ? value + (chosen ? '' : ' (default)') : 'Default';
	return {
		...runs,
		mode,
		/** `Opus · High`; empty where the provider decides both. */
		brief: presetSetup(runs, name ? { name } : undefined),
		words: {
			model: word(name, model),
			// Some models have no effort to choose. Which one a default is may not be known.
			effort:
				runs.effort || known?.efforts.length !== 0
					? word(runs.effort && effortName(runs.effort), effort)
					: undefined
		}
	};
}

/** One thing a session runs with: a row of the Outline. */
export type SetupFact = {
	label: 'Provider' | 'Model' | 'Effort' | 'Permissions';
	/** What runs now. */
	value: string;
	/** What it changes to with the next turn. */
	next?: string;
	/** All of it in words, for where it is cut short or only heard. */
	full: string;
};
function fact(label: SetupFact['label'], value: string, next?: string): SetupFact {
	return { label, value, next, full: inFull(label, value, next) };
}
const inFull = (label: string, value: string, next?: string) =>
	`${label}: ${value}` + (next ? `, from the next turn: ${next}` : '');

/**
 * What a teammate's session runs on, in words. Only a session that reported its model says
 * what the provider's default is. Settings changed while it works wait for its next turn.
 */
export function memberSetup(member: Member, harnesses: Harness[] = [], reported?: SessionModel) {
	const { agent, runningSettings } = member;
	const harness = harnesses.find((h) => h.agent === agent);
	const chosen = runningSettings ?? member;
	const { words, ...running } = describe(agent, chosen, harness, reported);
	const next = describe(agent, member, harness, reported);
	// By what was chosen: a session reports its defaults only for the settings it runs with.
	const facts = [
		fact('Provider', agentName[agent]),
		fact('Model', words.model, member.model !== chosen.model ? next.words.model : undefined)
	];
	if (member.effort !== chosen.effort || !words.effort !== !next.words.effort)
		facts.push(fact('Effort', words.effort ?? 'None', next.words.effort ?? 'None'));
	else if (words.effort) facts.push(fact('Effort', words.effort));
	const { mode } = running;
	const modeChanges = next.mode !== mode;
	if (mode || modeChanges) {
		// Two modes may only differ in what would be cut off.
		const inWords = (name: typeof permissionName, of = mode) => (of ? name(of, agent) : 'Default');
		facts.push({
			label: 'Permissions',
			value: inWords(modeChanges ? permissionShort : permissionLabel),
			next: modeChanges ? inWords(permissionShort, next.mode) : undefined,
			full: inFull(
				'Permissions',
				inWords(permissionName),
				modeChanges ? inWords(permissionName, next.mode) : undefined
			)
		});
	}
	return {
		agent,
		...running,
		facts,
		full: facts.map((f) => f.full).join(' · ')
	};
}
export type MemberSetup = ReturnType<typeof memberSetup>;

/** What a teammate's other session has that is not as in the one its row describes. */
export function setupDifference(session: MemberSetup, current: MemberSetup) {
	if ((['agent', 'model', 'effort'] as const).some((key) => session[key] !== current[key]))
		return session.brief || agentName[session.agent] + ' default';
	// The sandbox comes first: cut short, the full names of two modes read alike.
	if (session.mode && session.mode !== current.mode)
		return session.mode === 'sandboxed' ? 'Sandboxed' : permissionName(session.mode, session.agent);
}
