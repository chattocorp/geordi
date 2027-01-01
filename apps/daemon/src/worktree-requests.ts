import type { DaemonRequest, WorktreeRef } from '@geordi/protocol';
import type { ConfigFor } from './task-config.ts';
import type { createScripts } from './scripts.ts';
import type { createApprovals } from './approvals.ts';
import { inWorktree } from './worktree-queue.ts';
import { repositoryScan } from './scan.ts';
import {
	entryIn,
	folderIn,
	openFolder,
	openFile,
	openPage,
	revealFile,
	sortPaths
} from './folders.ts';
import { pictureFile, readPicture } from './picture.ts';
import {
	changesWithBase,
	downloadChunk,
	extraCheckouts,
	readSource,
	readWorktreePicture,
	sidebarStatus,
	status,
	uncommittedFiles,
	versions
} from './changes.ts';
import { editReleaseNote, releasePlan } from './releases.ts';
import { listArtifacts } from './artifacts.ts';
import { readScratchpad, writeScratchpad, restoreScratchpad } from './scratchpad.ts';
import { snapshotScratchpad, archiveState, archiveWorktree, hasCheckout } from './remove.ts';
import { update } from './update.ts';
import { knownPull, reviewMerge, upstreamBranch } from './upstream.ts';
import {
	branchOf,
	continueOn,
	ensureWorktree,
	fetchUpstream,
	hasWorktree,
	locateWorktree,
	worktreePath,
	type Worktree
} from './worktree.ts';

type TreeRequest = Exclude<
	Extract<DaemonRequest, WorktreeRef>,
	{ kind: 'approveRun' | 'composerPaths' | 'findFiles' | 'jobPort' }
>;

function comparisonOrigin(worktree: Worktree, ref: WorktreeRef) {
	return {
		...ref,
		pullBase: knownPull(ref.worktreeId, branchOf(worktree))?.base ?? undefined
	};
}

export function createWorktreeRequests(
	worktreesDir: string,
	{
		workingIn,
		stopSessions,
		setUp,
		tearDown,
		removed,
		restart,
		changed,
		configFor,
		approvals
	}: {
		workingIn: (path: string, except?: string) => boolean;
		stopSessions: (path: string) => Promise<void>;
		removed: (id: string, path: string) => Promise<void>;
		restart: (id: string) => void;
		changed: (id: string) => void;
		configFor: ConfigFor;
		approvals: Pick<ReturnType<typeof createApprovals>, 'has'>;
	} & Pick<ReturnType<typeof createScripts>, 'setUp' | 'tearDown'>
) {
	async function prepare(request: Extract<TreeRequest, { kind: 'prepareWorktree' }>) {
		if (!hasCheckout(request.repoPath))
			throw new Error(`Restore the repository checkout at ${request.repoPath} to resume work.`);
		const { repoPath, worktreeId } = request;
		// a new one starts from where its upstream stands now, as with a first turn
		if (!request.requireBranch && !hasWorktree(worktreesDir, request)) {
			const problem = await fetchUpstream(repoPath);
			if (problem) console.warn(`could not fetch ${repoPath}: ${problem}`);
		}
		const worktree = await ensureWorktree(worktreesDir, request, request.requireBranch);
		if (request.restoreScratchpad) restoreScratchpad(worktree, request.restoreScratchpad);
		if (worktree.created || worktree.restored) setUp(worktree, request);
		restart(worktreeId);
		changed(worktreeId);
		return { path: worktree.path, branch: branchOf(worktree) ?? worktree.branch };
	}

	async function carryOn(request: Extract<TreeRequest, { kind: 'continueWorktree' }>) {
		const { repoPath, worktreeId, byAgent, settled } = request;
		const worktree = await locateWorktree(worktreesDir, request);
		const previous = branchOf(worktree);
		if (settled && previous !== settled.branch)
			throw new Error('This checkout has changed branches. Check Outline again.');
		const busy = () => workingIn(worktree.path, byAgent ? worktreeId : undefined);
		const requireIdle = () => {
			if (branchOf(worktree) !== previous) throw new Error('The branch changed during Continue');
			if (busy()) throw new Error('Its agent is still at work');
		};
		requireIdle();

		const problem = await fetchUpstream(repoPath);
		if (problem && settled) throw new Error(problem);
		if (problem) console.warn(`could not fetch ${repoPath}: ${problem}`);
		// what is uncommitted comes along, where the new branch has the same files underneath
		const carried = (await uncommittedFiles(worktree)).length > 0;
		const pull = settled ? settled.pull : knownPull(worktreeId, previous);
		requireIdle();
		const result = await continueOn(worktree, repoPath, requireIdle, request.base, pull).catch(
			(error) => {
				if (!carried || busy() || branchOf(worktree) !== previous) throw error;
				throw new Error(
					'Its uncommitted changes do not fit onto the latest main branch: commit or discard them first',
					{ cause: error }
				);
			}
		);
		changed(worktreeId);
		return result;
	}

	function planFor(worktree: Worktree, request: WorktreeRef) {
		return releasePlan(
			worktree,
			() => changesWithBase(worktree, comparisonOrigin(worktree, request)),
			(command) => approvals.has(request.repoPath, command)
		);
	}

	return async function answerWorktree(request: TreeRequest, signal?: AbortSignal) {
		// Queue before looking up the checkout. An earlier operation can create or remove it.
		const ordered = <T>(run: () => Promise<T>) =>
			inWorktree(worktreePath(worktreesDir, request), run);
		switch (request.kind) {
			case 'prepareWorktree':
				return ordered(() => prepare(request));
			case 'continueWorktree':
				return ordered(() => carryOn(request));
			case 'archiveScratchpad':
				return ordered(async () => snapshotScratchpad(worktreesDir, request));
			case 'archiveState':
				return ordered(() => archiveState(worktreesDir, request));
			case 'removeWorktree':
				return ordered(async () => {
					const { worktreeId } = request;
					const branch = await archiveWorktree(
						worktreesDir,
						request,
						tearDown,
						stopSessions,
						signal,
						(branch) => knownPull(worktreeId, branch)
					);
					await removed(worktreeId, worktreePath(worktreesDir, request));
					return { branch };
				});
			case 'updateWorktree':
				return ordered(async () => {
					const worktree = await locateWorktree(worktreesDir, request);
					return update(worktree, request, { working: () => workingIn(worktree.path) });
				});
			case 'editReleaseNote':
				return ordered(async () => {
					const worktree = await locateWorktree(worktreesDir, request);
					const plan = await planFor(worktree, request);
					editReleaseNote(worktree, plan, request);
					changed(request.worktreeId);
					return null;
				});
			case 'writeScratchpad':
				return ordered(async () => {
					const worktree = await locateWorktree(worktreesDir, request);
					const conflict = writeScratchpad(worktree, request.text, request.expected);
					if (conflict) return conflict;
					changed(request.worktreeId);
					return null;
				});
			case 'config':
				return ordered(async () => {
					const worktree = await locateWorktree(worktreesDir, request);
					return (await configFor(worktree, request)).config;
				});
		}
		const worktree = await locateWorktree(worktreesDir, request);
		switch (request.kind) {
			case 'sidebarChanges':
			case 'changes': {
				const origin = {
					...comparisonOrigin(worktree, request),
					snapshot: await repositoryScan(request.repoPath, request.scan)
				};
				const [changes, extra] = await Promise.all([
					(request.kind === 'sidebarChanges' ? sidebarStatus : status)(
						worktree,
						origin,
						request.includePending
					),
					request.includePending
						? extraCheckouts(worktree, origin, request.worktreeHints).catch(() => ({}))
						: {}
				]);
				return { ...changes, ...extra };
			}

			case 'release':
				return planFor(worktree, request);
			case 'scratchpad':
				return { text: readScratchpad(worktree) };
			case 'artifacts':
				return listArtifacts(worktree, request.folder);
			case 'diff':
				return versions(
					worktree,
					comparisonOrigin(worktree, request),
					request.path,
					request.uncommitted
				);
			case 'download':
				return downloadChunk(worktree, request.path, request.offset);
			case 'source':
				return readSource(worktree, request.path);
			case 'paths':
				return sortPaths(worktree, request.paths);
			case 'openFolder': {
				const folder = folderIn(worktree, request.path);
				if (!folder) throw new Error('There is no such folder in the worktree');
				openFolder(folder);
				return null;
			}
			case 'openPage': {
				const entry = entryIn(worktree, request.path);
				if (entry?.kind !== 'file') throw new Error('There is no such file in the worktree');
				await openPage(entry.at, request.fragment);
				return null;
			}
			case 'openFile': {
				const entry = entryIn(worktree, request.path);
				if (entry?.kind !== 'file') throw new Error('There is no such file in the worktree');
				await openFile(entry.at);
				return null;
			}
			case 'reveal': {
				const entry = entryIn(worktree, request.path);
				if (entry) {
					revealFile(entry.at);
					return null;
				}
				// Outside the worktree only media that the agent can show inline.
				if (!readPicture(worktree.path, request.path))
					throw new Error('There is no such picture or sound');
				revealFile(pictureFile(worktree.path, request.path));
				return null;
			}
			case 'picture':
				return request.worktreeOnly
					? readWorktreePicture(worktree, request.path)
					: readPicture(worktree.path, request.path);
			case 'upstreamBranch':
				return upstreamBranch(
					worktree,
					request.repoPath,
					await repositoryScan(request.repoPath, request.scan)
				);
			case 'reviewMerge':
				return reviewMerge(worktree, request, (cmd) => approvals.has(request.repoPath, cmd));

			default:
				request satisfies never;
				throw new Error('Unsupported worktree request');
		}
	};
}
