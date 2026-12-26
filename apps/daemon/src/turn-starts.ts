import { inWorktree } from './worktree-queue.ts';
import {
	permissionModeOf,
	sameAgentSettings,
	type ForgeMessage,
	type AgentEvent,
	type RepoConfig,
	SCRATCHPAD_TOKEN
} from '@geordi/protocol';
import { scratchpadFor } from './scratchpad.ts';
import { repositoryInstructions, withRepository } from './presets.ts';
import {
	ensureWorktree,
	fetchUpstream,
	hasWorktree,
	verifyLinks,
	worktreePath
} from './worktree.ts';
import type { Meta } from './host.ts';
import { canSandbox, NO_SANDBOX } from './sandbox.ts';
import { restrictedByDaemon } from './agents/adapter.ts';
import type { Session, Said } from './session.ts';

type Message = Extract<ForgeMessage, { type: 'agent.message' }>;
type Worktree = Awaited<ReturnType<typeof ensureWorktree>>;

/** One attempt to start a session. Stop ends it, whatever it waits for. */
type Attempt = {
	/** Whether another start took over, with all this one was to begin with. */
	replaced(): boolean;
	checkStop(): void;
	unlessStopped<T>(work: Promise<T>): Promise<T>;
};

export function turnStarts({
	worktreesDir,
	sessions,
	setups,
	apiUrl,
	prepared,
	configFor,
	begin,
	emitFor
}: {
	worktreesDir: string;
	sessions: ReadonlyMap<string, Session>;
	setups: Map<string, Promise<string | null>>;
	apiUrl: string;
	prepared(worktree: Worktree, message: Message): void;
	configFor(
		worktree: Worktree,
		message: Message
	): Promise<{ config: Pick<RepoConfig, 'presets' | 'workflow'>; env: Record<string, string> }>;
	begin(id: string, meta: Meta, heard: Said[]): void;
	emitFor(id: string): (event: AgentEvent) => void;
}) {
	const beginning = new Map<
		string,
		{ cwd: string; heard: Said[]; stop(): void; handoff: boolean }
	>();

	/**
	 * Takes a workspace's session from here to where it runs. Whatever is said to the workspace
	 * meanwhile is added to `heard`, and Stop ends the attempt with all of it. A `handoff` only
	 * says again what an ended session did not read, with its settings: the next message takes
	 * that over, and starts with its own.
	 */
	async function start(
		workspaceId: string,
		cwd: string,
		heard: Said[],
		run: (attempt: Attempt) => Promise<void>,
		handoff = false
	) {
		const stopped = Promise.withResolvers<never>();
		stopped.promise.catch(() => {}); // nobody may be waiting when it comes
		let canceled = false;
		const entry = {
			cwd,
			heard,
			handoff,
			stop: () => {
				canceled = true;
				sessions.get(workspaceId)?.stop(); // nor is what the one before did not read to come back
				stopped.reject(new Error('Stopped'));
			}
		};
		beginning.set(workspaceId, entry);
		const replaced = () => beginning.get(workspaceId) !== entry;
		try {
			await run({
				replaced,
				checkStop() {
					if (canceled) throw new Error('Stopped');
				},
				unlessStopped: (work) => Promise.race([stopped.promise, work])
			});
		} catch (error) {
			emitFor(workspaceId)({
				kind: 'turn.failed',
				error: error instanceof Error ? error.message : String(error)
			});
		} finally {
			if (!replaced()) beginning.delete(workspaceId);
		}
	}

	async function startMessage(message: Message) {
		const { workspaceId, worktreeId, agent } = message;
		// The mode decided here, once: a workspace that never chose is sandboxed where this
		// computer can (FDR-017), and a running session is compared with what it would be now.
		// Not where the daemon restricts the agent: the session refuses to replace that.
		const settings = restrictedByDaemon(agent)
			? message.settings
			: { ...message.settings, permissionMode: permissionModeOf(message.settings, canSandbox()) };
		const emit = emitFor(workspaceId);
		const said: Said = {
			prompt: message.prompt,
			deliveryId: message.deliveryId,
			...(message.images && { images: message.images })
		};

		// Resent as the forge reconnects: neither its session nor the one about to replace
		// that is to hear it again.
		const current = sessions.get(workspaceId);
		if (message.deliveryId && current && !current.over() && current.heard(message.deliveryId))
			return;

		// one that is about to start hears it when it does
		const sooner = beginning.get(workspaceId);
		if (sooner && !sooner.handoff) {
			sooner.heard.push(said);
			return;
		}
		const heard = [...(sooner?.heard ?? []), said];
		const cwd = worktreePath(worktreesDir, message);
		await start(workspaceId, cwd, heard, async ({ checkStop, unlessStopped }) => {
			const prepare = inWorktree(cwd, async () => {
				checkStop();
				// Never started without the sandbox it was meant to have (FDR-017).
				if (settings.permissionMode === 'sandboxed' && !canSandbox()) throw new Error(NO_SANDBOX);
				let session = sessions.get(workspaceId);
				// A CLI runs as it was started. Told to run otherwise (with another model, say), it
				// is started anew, unless it is in the middle of something: then that waits. So is one
				// that has ended, though the forge may still be hearing the last of it, and one whose
				// login was refused, but not at the cost of what it has running in the background.
				if (
					session &&
					!session.over() &&
					(session.ending() ||
						(!session.busy() &&
							(session.agent !== agent ||
								!sameAgentSettings(session.options.settings, settings) ||
								(session.outdated() && !session.live().background?.length))))
				) {
					session.close();
					await unlessStopped(
						Promise.race([session.done, new Promise((resolve) => setTimeout(resolve, 15_000))])
					);
					checkStop();
					session = sessions.get(workspaceId);
					if (session && !session.over())
						throw new Error('Previous session is still closing. Try again in a moment.');
				}
				// An agent whose CLI is running is simply told: between turns that starts one,
				// during a turn it steers.
				if (session && !session.over()) {
					heard.forEach(session.say);
					return null;
				}

				// A workspace of its own starts from where its upstream stands now, whichever
				// branch it starts from.
				const { repoPath } = message;
				if (!hasWorktree(worktreesDir, message)) {
					const problem = await unlessStopped(fetchUpstream(repoPath));
					if (problem) console.warn(`could not fetch ${repoPath}: ${problem}`);
				}
				checkStop();
				const worktree = await ensureWorktree(worktreesDir, message);
				// Restored too: a first attempt that was cut short (the daemon stopped during the
				// checkout, say) leaves the branch behind, so the worktree is new to the forge.
				if (worktree.created || worktree.restored) {
					emit({ kind: 'worktree', path: worktree.path, branch: worktree.branch });
					prepared(worktree, message);
				}

				return worktree;
			});
			const worktree = await unlessStopped(prepare);
			if (!worktree) return;

			// The agent starts once the directory is set up, and hears how that went. Stopped
			// meanwhile, the turn ends; the setup goes on, for the next one to wait for.
			const setup = setups.get(worktreeId);
			if (setup) {
				const note = await unlessStopped(setup);
				if (setups.get(worktreeId) === setup) setups.delete(worktreeId);
				if (note) heard[0] = { ...heard[0], prompt: `${note}\n\n${heard[0].prompt}` };
			}

			const launch = inWorktree(cwd, async () => {
				checkStop();
				const { config, env } = await configFor(worktree, message);
				const presets = config.presets ?? [];
				// The workflow hands work to the team's roles: a model picked instead of them has none.
				// Outside Team Chat, the repository's first agent leads, if it can delegate.
				const leadsTeam = message.lead
					? !!message.preset || !presets.length
					: !!message.offerPresets && !!message.preset && message.preset === presets[0]?.name;
				const scratchpad = scratchpadFor(worktreesDir, worktree.path, message.scratchpad);
				const options = {
					sessionId: workspaceId,
					dir: '', // `begin` knows where
					resumeId: message.resumeId,
					settings,
					env,
					instructions: withRepository(
						message.instructions?.replaceAll(SCRATCHPAD_TOKEN, scratchpad.file),
						repositoryInstructions(presets, {
							preset: message.preset,
							offer: message.offerPresets,
							workflow: leadsTeam ? config.workflow : null
						})
					),
					identify: message.identify,
					cwd: worktree.path,
					worktree,
					repoPath: message.repoPath,
					writableRoots: worktree.writableRoots,
					...(scratchpad.extra && { scratchpad: scratchpad.extra }),
					api: { url: apiUrl }
				};
				checkStop();
				verifyLinks(worktree);
				begin(workspaceId, { agent, options, apiToken: message.apiToken }, heard);
			});
			await unlessStopped(launch);
		});
	}
	return { beginning, start, startMessage };
}
