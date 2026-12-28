import { isHttpError } from '@sveltejs/kit';
import { SvelteSet } from 'svelte/reactivity';
import { problemOf } from '#lib/problem.ts';
import { archiveWorkspace, previewArchive } from '../../../routes/workspaces.remote';

/** Why archiving a workspace didn't work, by workspace. The workspace's page shows it. */
export const archiveProblems = $state<Record<string, string | undefined>>({});

/** The workspaces that are being archived right now: it takes a moment, and should show. */
export const beingArchived = new SvelteSet<string>();

export type ArchiveQuestion = {
	title: string;
	concerns: string[];
	scope?: Awaited<ReturnType<typeof previewArchive>>['scope'];
	stopAgents: boolean;
	busy: boolean;
	answer(go: boolean): void;
};

const questions = $state<ArchiveQuestion[]>([]);
export const archiving = {
	get asking() {
		return questions[0] ?? null;
	}
};

export async function archive(workspaceId: string, title: string): Promise<boolean> {
	delete archiveProblems[workspaceId];
	try {
		return await archiveWithConfirmation(workspaceId, title);
	} catch (error) {
		archiveProblems[workspaceId] = problemOf(error, 'Could not archive the workspace');
		return false;
	}
}

/** Outline rows show errors in place. The sidebar reports them on the workspace page. */
export async function archiveWithConfirmation(
	workspaceId: string,
	title: string
): Promise<boolean> {
	if (beingArchived.has(workspaceId)) return false;
	beingArchived.add(workspaceId);
	let hasQuestion = false;
	try {
		let changed = false;
		for (;;) {
			const { concerns, scope, ...approval } = await previewArchive(workspaceId);
			if (changed)
				concerns.unshift(
					'Files changed since the last confirmation. Review the changes before archiving.'
				);
			if (scope || concerns.length) {
				const decision = Promise.withResolvers<boolean>();
				questions.push({
					title,
					scope,
					concerns,
					stopAgents: approval.stopAgents,
					busy: false,
					answer: decision.resolve
				});
				hasQuestion = true;
				if (!(await decision.promise)) return false;
				questions[0].busy = true;
			}
			try {
				await archiveWorkspace({
					workspaceId,
					...approval,
					...(scope && { confirmedIds: scope.flatMap((repo) => repo.members.map((m) => m.id)) })
				});
				return true;
			} catch (cause) {
				if (!isHttpError(cause, 412) && !isHttpError(cause, 428)) throw cause;
				if (hasQuestion) questions.shift();
				hasQuestion = false;
				changed = cause.status === 412;
			}
		}
	} finally {
		beingArchived.delete(workspaceId);
		if (hasQuestion) questions.shift();
	}
}
