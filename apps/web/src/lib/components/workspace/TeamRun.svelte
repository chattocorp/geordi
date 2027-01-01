<script module lang="ts">
	import type { Artifacts, DaemonResults } from '@geordi/protocol';
	import type { WorkspaceLive, WorktreeRun } from '#lib/server/views.ts';
	import type { TaskCommands } from './task-runner.svelte.ts';
	export type TeamExecution = TaskCommands & {
		editReleaseNote: (args: {
			workspaceId: string;
			path: string;
			original: string;
			body: string;
		}) => Promise<unknown>;
		listBranches: (id: string) => Promise<DaemonResults['branches']>;
		setBase: (args: { workspaceId: string; base: string | null }) => Promise<unknown>;
		watchSessions?: (key: () => string | undefined) => { current?: WorkspaceLive };
		watch: (id: string) => { current?: WorktreeRun; error?: { message: string } | null };
		/** A folder in a checkout's `.context`, by its path there; `null` while the daemon has not said. */
		watchArtifacts?: (id: string, folder: string) => { current?: Artifacts | null };
		startTerminal: (args: {
			workspaceId: string;
			terminal: string;
			cols: number;
			rows: number;
			initialCommand?: string;
		}) => Promise<unknown>;
		closeTerminal: (args: { workspaceId: string; terminal: string }) => Promise<unknown>;
	};
</script>

<script lang="ts">
	import { ReleaseEditor } from './release-editor.svelte.ts';
	import { untrack } from 'svelte';
	import { JOB_TERMINAL } from '@geordi/protocol';
	import { problemOf } from '#lib/problem.ts';
	import { taskRunner } from './task-runner.svelte.ts';
	import TaskDialogs from './TaskDialogs.svelte';

	// Keyed by checkout in TeamChat. Folding a row or closing the sidebar must
	// not lose an approval, a pending launch or a link that is about to open.
	let {
		id,
		searching,
		revealTasks,
		execution,
		show,
		report
	}: {
		id: string;
		searching: boolean;
		/** Unfolds the checkout's tasks, for when one of them has something to show. */
		revealTasks: () => void;
		execution: TeamExecution;
		show: (id: string, terminal: string) => void;
		report: (message: string | null) => void;
	} = $props();
	export const conversations = untrack(() =>
		execution.watchSessions?.(() => (searching ? id : undefined))
	);
	export const live = untrack(() => execution.watch(id));
	// Bookkeeping, never shown: `watchFolder` reads it along with what is followed.
	// eslint-disable-next-line svelte/prefer-svelte-reactivity
	const listed = new Map<string, Artifacts>();
	/**
	 * Follows a folder in `.context`, for as long as the component that asks is there. What was
	 * last known of it stays while a restarted forge waits for the daemon, and shows at once
	 * when the folder is opened again.
	 */
	export function watchFolder(folder: string) {
		const listing = execution.watchArtifacts?.(id, folder);
		const known = $derived.by(() => {
			if (listing?.current) listed.set(folder, listing.current);
			return listed.get(folder);
		});
		return {
			get current() {
				return known;
			}
		};
	}
	/** What is at the top of `.context`. */
	export const artifacts = watchFolder('');
	export const releaseEditor = new ReleaseEditor();
	export function saveNote(path: string, original: string, body: string) {
		return execution.editReleaseNote({ workspaceId: id, path, original, body });
	}
	export function listBranches(repoId: string) {
		return execution.listBranches(repoId);
	}
	export async function changeBase(base: string) {
		const current = live.current;
		if (!current?.available || current.pullTarget) return;
		report(null);
		try {
			await execution.setBase({ workspaceId: id, base: base || null });
		} catch (error) {
			report(problemOf(error, 'Could not change the comparison branch'));
		}
	}
	/** The person agrees to the repository's release tool being asked (FDR-007). */
	export function allowRelease(command: string) {
		execution
			.approveRun({ workspaceId: id, commands: [command] })
			.catch((error) => report(problemOf(error, 'Could not allow that')));
	}
	export const runner = untrack(() =>
		taskRunner(
			id,
			() => live.current ?? { config: null, terminals: [], startingJobs: [], finished: {} },
			execution,
			{
				show: (job) => show(id, JOB_TERMINAL + job),
				reveal: revealTasks,
				report
			}
		)
	);
</script>

<TaskDialogs {runner} />
