import type { DaemonRequest, DaemonMessage, ForgeMessage } from '@geordi/protocol';
import type { createWorktreeRequests } from './worktree-requests.ts';
import type { createCodexLogin } from './codex-login.ts';
import type { createApprovals } from './approvals.ts';
import type { createFileSearch } from './file-search.ts';
import type { createWatches } from './watch.ts';
import type { ConfigFor } from './task-config.ts';
import { composerPaths } from './folders.ts';
import { locateWorktree, startOf, branchesOf, fetchUpstream } from './worktree.ts';
import { hasCheckout } from './remove.ts';
import { hasTerminalActivity, scrollbackOf } from './terminals.ts';
import { releaseTurnRefs, turnFile } from './turn-blobs.ts';
import { repositoryScan } from './scan.ts';
import { git, originOf } from './git.ts';
import { repoIcon } from './icon.ts';
import { agentExecutableProblem, agentProgram } from './agents/program.ts';
import { presetsAt } from './config.ts';
import { checkTaskPorts, waitForPort } from './ports.ts';

export function createRequests(
	worktreesDir: string,
	{
		answerWorktree,
		closeAgentSession,
		codexLogin,
		codexExecutable,
		fileSearch,
		watches,
		approvals,
		configFor
	}: {
		answerWorktree: ReturnType<typeof createWorktreeRequests>;
		closeAgentSession: (id: string) => Promise<boolean>;
		codexLogin: Pick<ReturnType<typeof createCodexLogin>, 'start' | 'cancel'>;
		codexExecutable: () => string | undefined;
		fileSearch: Pick<ReturnType<typeof createFileSearch>, 'search'>;
		watches: Pick<ReturnType<typeof createWatches>, 'hold' | 'approvalsChanged'>;
		approvals: Pick<ReturnType<typeof createApprovals>, 'add'>;
		configFor: ConfigFor;
	}
) {
	return async function answer(request: DaemonRequest, signal?: AbortSignal) {
		if (request.kind === 'closeAgentSession') return closeAgentSession(request.workspaceId);
		if (request.kind === 'validateAgentExecutables')
			return { problem: agentExecutableProblem(request.executables) };
		if (request.kind === 'startCodexLogin') {
			// the program its sessions run
			codexLogin.start(agentProgram('codex', process.env, codexExecutable()));
			return null;
		}
		if (request.kind === 'cancelCodexLogin') {
			codexLogin.cancel(request.id);
			return null;
		}
		if (request.kind === 'turnFile')
			return hasCheckout(request.repoPath) ? turnFile(request.repoPath, request.blobs) : null;
		if (request.kind === 'releaseTurnRefs') {
			if (hasCheckout(request.repoPath))
				await releaseTurnRefs(request.repoPath, request.workspaceIds);
			return null;
		}
		if (request.kind === 'terminalActivity') return hasTerminalActivity(request.workspaceId);
		if (request.kind === 'scrollback') return scrollbackOf(request.terminalId, request.tailChars);
		if (request.kind === 'composerPaths') {
			const root =
				'worktreeId' in request
					? (await locateWorktree(worktreesDir, request)).path
					: request.repoPath;
			return composerPaths(root, request.paths);
		}
		if (request.kind === 'findFiles') {
			const { repoPath, query } = request;
			if ('worktreeId' in request) {
				const worktree = await locateWorktree(worktreesDir, request);
				return fileSearch.search(request.worktreeId, { worktree }, query, () =>
					watches.hold(request, worktree)
				);
			}
			const revision = (
				await git(repoPath, ['rev-parse', '--verify', await startOf(repoPath)])
			).trim();
			return fileSearch.search(JSON.stringify([repoPath, revision]), { repoPath, revision }, query);
		}
		if (request.kind === 'origin') {
			if (!hasCheckout(request.repoPath))
				return { url: null, problem: 'The repository checkout is missing' };
			return (
				(await repositoryScan(request.repoPath, request.scan))?.origin ?? originOf(request.repoPath)
			);
		}
		if (request.kind === 'repoIcon') return repoIcon(request.repoPath);
		if (request.kind === 'branches') return branchesOf(request.repoPath);
		if (request.kind === 'presets') return presetsAt(request.repoPath, request.base, request.fresh);
		if (request.kind === 'approveRun') {
			for (const command of request.commands) approvals.add(request.repoPath, command);
			watches.approvalsChanged(request);
			return null;
		}
		if (request.kind === 'portReady')
			return waitForPort(
				request.port,
				Math.min(request.timeoutMs, 120_000),
				request.family === 4 ? '127.0.0.1' : request.family === 6 ? '::1' : 'localhost'
			);
		if (request.kind === 'jobPort') {
			const worktree = await locateWorktree(worktreesDir, request);
			const task = (await configFor(worktree, request)).config.tasks.find(
				(task) => task.name === request.job
			);
			if (!task) throw new Error(`There is no task "${request.job}" any more`);
			return checkTaskPorts(
				request.worktreeId,
				request.job,
				task.ports.map(({ port }) => port),
				request.confirmation
			);
		}
		if (request.kind === 'fetchUpstream') {
			const problem = await fetchUpstream(request.repoPath);
			if (problem) throw new Error(problem);
			return null;
		}

		return answerWorktree(request, signal);
	};
}

/** Each connection can cancel only its own removals, even while they wait in the worktree queue. */
export function requestChannel(
	answer: (request: DaemonRequest, signal?: AbortSignal) => Promise<unknown>,
	send: (message: DaemonMessage) => void
) {
	const removals = new Map<string, AbortController>();
	async function handle(message: Extract<ForgeMessage, { type: 'request' | 'cancelRemoval' }>) {
		if (message.type === 'cancelRemoval') {
			removals.get(message.id)?.abort();
			return;
		}
		const removal = message.request.kind === 'removeWorktree' ? new AbortController() : undefined;
		if (removal) removals.set(message.id, removal);
		try {
			send({
				type: 'response',
				id: message.id,
				result: await answer(message.request, removal?.signal)
			});
		} catch (error) {
			send({
				type: 'response',
				id: message.id,
				error: error instanceof Error ? error.message : String(error)
			});
		} finally {
			removals.delete(message.id);
		}
	}
	return {
		handle,
		disconnect() {
			for (const removal of removals.values()) removal.abort();
		}
	};
}
