import type { AgentExecutables } from '@geordi/protocol';
import type { EventStore, GeordiEvent } from './events/index.ts';

/** What a person chose for the whole installation, in Settings (FDR-005). */
export type Preferences = {
	/**
	 * Whether Claude Code is told that Geordi started it (`CLAUDE_CODE_ENTRYPOINT`), instead of
	 * the Agent SDK's own `sdk-ts`. Experimental: Anthropic does not document the variable.
	 */
	identifyClaude: boolean;
	/** Whether the computer Geordi runs on stays awake while agents are at work. */
	keepAwake: boolean;
	/** The paths chosen for the agent programs on the runner. */
	executables?: AgentExecutables;
};

export type PreferenceEvent = {
	type: 'preferences.changed';
	stream: 'preferences';
	// Older installations recorded the Team Chat experiment here.
	data: Partial<Preferences> & { teamChat?: boolean };
};

const DEFAULTS: Preferences = { identifyClaude: false, keepAwake: false };

export function createPreferences(store: EventStore<GeordiEvent>) {
	const preferences = store.project(
		'preferences',
		() => ({ ...DEFAULTS }),
		(all, event) => {
			if (event.type !== 'preferences.changed') return all;
			const { teamChat, ...change } = event.data;
			void teamChat;
			return { ...all, ...change };
		},
		['preferences']
	);
	return {
		get: (): Preferences => preferences.get(),
		set(change: Partial<Preferences>) {
			store.append({ type: 'preferences.changed', stream: 'preferences', data: change });
		}
	};
}
