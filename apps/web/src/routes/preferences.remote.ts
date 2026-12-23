import * as v from 'valibot';
import { error } from '@sveltejs/kit';
import { command } from '$app/server';
import { hub, workspaces } from '#lib/server/app.ts';

/** Changes what was chosen for the whole installation in Settings. */
export const setPreferences = command(
	v.partial(v.object({ identifyClaude: v.boolean(), keepAwake: v.boolean() })),
	(change) => {
		workspaces().preferences.set(change);
		// a daemon that is away hears of it when it connects
		if (change.keepAwake !== undefined) hub().send({ type: 'keepAwake', on: change.keepAwake });
	}
);

const executablePath = v.pipe(v.string(), v.trim(), v.maxLength(4096));

export const setAgentExecutables = command(
	v.partial(v.object({ claude: executablePath, codex: executablePath, opencode: executablePath })),
	async (change) => {
		const daemon = hub();
		if (Object.values(change).some(Boolean)) {
			const { problem } = await daemon
				.request({ kind: 'validateAgentExecutables', executables: change })
				.catch(() => error(503, 'Connect the daemon to check executable paths.'));
			if (problem) error(400, problem);
		}
		const { preferences } = workspaces();
		const executables = { ...preferences.get().executables, ...change };
		preferences.set({ executables });
		daemon.send({ type: 'agent.executables', executables });
	}
);
