import {
	terminalText,
	type Script,
	JOB_TERMINAL,
	TEARDOWN_TIMEOUT_MS,
	type WorktreeRef
} from '@geordi/protocol';
import { verifyLinks, type Worktree } from './worktree.ts';
import { inWorktree } from './worktree-queue.ts';
import { closeTerminal } from './terminals.ts';
import type { createTerminalCommands } from './terminal-commands.ts';
import type { ConfigFor } from './task-config.ts';

/** How much of a failed setup's output its agent is shown. */
const TAIL = 3000;

/**
 * How a new worktree's setup script went (FDR-006), as its agent is told with its first
 * turn: `null` if there is nothing to tell, because it went well (or there is none).
 */
export function setupNote(
	setup: Script | null,
	/** How it went; or why it did not run: nobody agreed to it, or the directory is agents' work. */
	ran: { status: number | null; output: string } | 'unagreed' | 'agents'
): string | null {
	if (!setup || (typeof ran === 'object' && ran.status === 0)) return null;
	const note = (text: string) => `(A note from Geordi, not from the person: ${text})`;
	const script = `this workspace's setup script (\`${setup.command}\`, from the repository's Geordi configuration)`;
	const yourself = `What it would do (installing dependencies, say) is not done; do what you need of it yourself.`;
	if (ran === 'unagreed')
		return note(`${script} did not run, as the person has not agreed to it yet. ${yourself}`);
	if (ran === 'agents')
		return note(
			`${script} did not run: Geordi runs it by itself only in a directory made fresh from the main line, and this one holds an agent's work. ${yourself}`
		);
	if (ran.status === null)
		return note(`${script} was stopped before it finished. What it does may be done only in part.`);
	const tail = terminalText(ran.output).trim().slice(-TAIL);
	return note(
		`${script} failed, with status ${ran.status}, when the workspace's directory was made.${tail ? ` Its output ended with:\n\n\`\`\`\n${tail}\n\`\`\`\n` : ''}`
	);
}

/** What the terminal of a script that did not run says instead. Words of ours, never the file's. */
const SETUP_NOT_RUN = {
	unagreed: `echo 'The setup script in the repository'"'"'s Geordi configuration did not run: nobody has agreed to it yet. Choose Review on this worktree in Outline.'; exit 1`,
	agents: `echo 'The setup script in the repository'"'"'s Geordi configuration did not run by itself: this directory may hold what an agent wrote (it starts from a branch other than the main one, or was brought back from this workspace'"'"'s). Choose Set up on this worktree in Outline, or press Enter here, then any key.'; exit 1`
};

export function createScripts(
	configFor: ConfigFor,
	runScript: ReturnType<typeof createTerminalCommands>['runScript']
) {
	/**
	 * The setup scripts of worktrees made just now (FDR-006), by worktree: a turn there waits
	 * for it, and its agent is told how it went (what this resolves to; `null` for nothing).
	 */
	const setups = new Map<string, Promise<string | null>>();

	/**
	 * Runs the repository's setup script in a worktree that was just made (or brought back).
	 *
	 * By itself, unseen, it runs only what is the person's: a command they agreed to, in a
	 * directory fresh from where their work starts. What it runs is the directory's as much as
	 * the command's (`pnpm install` runs the package's scripts), so in one that starts from
	 * another branch (`base`: as like as not an agent's), or comes back from the workspace's own,
	 * it would run what an agent wrote, outside its sandbox, with nobody asking for it. There it
	 * is the agent's to do, in its sandbox, or the person's, once they have reviewed it.
	 */
	function setUp(worktree: Worktree & { created: boolean }, ref: WorktreeRef) {
		const terminalId = `${ref.worktreeId}:${JOB_TERMINAL}setup`;
		const done: Promise<string | null> = inWorktree(worktree.path, async () => {
			if (setups.get(ref.worktreeId) !== done) return { note: null };
			const { config, env } = await configFor(worktree, ref, { running: true });
			const { setup } = config;
			if (!setup) return { note: null };
			// one that may not run by itself doesn't; its terminal says why, and where to run it
			const reason = !setup.approved ? 'unagreed' : !worktree.created || ref.base ? 'agents' : null;
			if (reason) {
				void runScript(worktree, terminalId, SETUP_NOT_RUN[reason], env, {
					setup: setup.command,
					skippedSetup: true
				});
				return { note: setupNote(setup, reason) };
			}
			const ran = runScript(worktree, terminalId, setup.command, env, {
				setup: setup.command
			});
			return { note: ran.then((result) => setupNote(setup, result)) };
		})
			.then(({ note }) => note)
			.catch((error) => {
				console.warn(
					`setup in ${worktree.path}: ${error instanceof Error ? error.message : String(error)}`
				);
				return null;
			});
		setups.set(ref.worktreeId, done);
	}

	/**
	 * Runs the repository's teardown script in a worktree about to be removed, if a person has
	 * agreed to it. However it ends, the worktree goes: a broken script must not keep it.
	 */
	async function tearDown(worktree: Worktree, ref: WorktreeRef) {
		try {
			verifyLinks(worktree); // it runs as the person, in a directory the agent could have rewired
			const { config, env } = await configFor(worktree, ref, { running: true });
			const { teardown } = config;
			if (!teardown?.approved) return;
			const terminalId = `${ref.worktreeId}:${JOB_TERMINAL}teardown`;
			const { status } = await runScript(worktree, terminalId, teardown.command, env, {
				timeoutMs: TEARDOWN_TIMEOUT_MS
			});
			closeTerminal(terminalId);
			if (status !== 0) console.warn(`teardown in ${worktree.path} ended with status ${status}`);
		} catch (error) {
			console.warn(
				`teardown in ${worktree.path}: ${error instanceof Error ? error.message : String(error)}`
			);
		}
	}

	return { setups, setUp, tearDown };
}
