import type { WorktreeRef } from '@geordi/protocol';
import type { Worktree } from './worktree.ts';
import type { createApprovals } from './approvals.ts';
import { portEnv, type createPorts } from './ports.ts';
import { resolve, settingsOf, wantedPorts } from './config.ts';
import { withIcons } from './icon.ts';
import { baseEnv } from './changes.ts';

export type ConfigFor = ReturnType<typeof createTaskConfig>;

export function createTaskConfig(
	ports: ReturnType<typeof createPorts>,
	approvals: ReturnType<typeof createApprovals>
) {
	/**
	 * What the repository's configuration says for a workspace, with its ports. Asking is what
	 * gives a workspace its ports, and each task's port its own among them, the first time around.
	 */
	async function configFor(
		worktree: Worktree,
		{ repoPath, worktreeId, base }: WorktreeRef,
		/** For something about to run there: with the base its work is measured against, too. */
		{ running = false }: { running?: boolean } = {}
	) {
		const found = await settingsOf(worktree, repoPath);
		const assigned = await ports.ensure(worktreeId, wantedPorts(found.settings));
		const config = resolve(found, assigned, (command) => approvals.has(repoPath, command));
		if (config.sections?.length) config.sections = await withIcons(worktree, config.sections);
		const env = portEnv(config.tasks, config.ports);
		if (running) Object.assign(env, await baseEnv(worktree, { repoPath, base }));
		return { config, env };
	}

	return configFor;
}
