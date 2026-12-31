import type {
	createWorkspaceProjection,
	TranscriptEdit,
	TranscriptFollower,
	TranscriptUpdate,
	Workspace
} from './workspace-projection.ts';
import { sumTokenUsage, usageOwner, type createWorkspaceUsage } from './workspace-usage.ts';
import { turnBlobIndex } from './turns.ts';
import type { Details, Source } from '@geordi/ui/tools';
import type { TurnDiff } from '@geordi/protocol';

export type WorkspaceSummary = Omit<
	Workspace,
	'transcript' | 'pendingMessages' | 'posts' | 'todos' | 'savedScratchpad'
> & {
	pendingDelivery?: boolean;
};

export function createWorkspaceViews(
	projection: ReturnType<typeof createWorkspaceProjection>,
	find: (id: string) => Workspace,
	currentUsage: ReturnType<typeof createWorkspaceUsage>['current'],
	details: (source: Source) => Details | undefined
) {
	// All visible files of a review share this lookup, including while its legacy patch parses.
	let review: { id: string; turn: number; files: ReturnType<typeof turnBlobIndex> } | undefined;

	// The projection keeps transcript non-enumerable. Destructuring it would load every conversation.
	const summarise = ({
		savedScratchpad,
		todos,
		posts,
		pendingMessages,
		...workspace
	}: Workspace): WorkspaceSummary => {
		void savedScratchpad;
		void posts;
		void todos;

		return structuredClone({
			...workspace,
			...(pendingMessages?.length && { pendingDelivery: true }),
			usage: currentUsage(workspace),
			worktree: projection.get().get(workspace.worktreeId)?.worktree ?? null
		});
	};
	const view = (workspace: Workspace): Workspace => ({
		...summarise(workspace),
		transcript: structuredClone(workspace.transcript)
	});

	// Each follower owns only the edits since its last read. Replaced items are immutable.
	function followTranscript(id: string): TranscriptFollower {
		let edits: TranscriptEdit[] | undefined;
		const receive = (edit: TranscriptEdit) => edits?.push(edit);
		const stop = projection.followEdits(id, receive);
		return {
			read(): TranscriptUpdate {
				const previous = edits;
				edits = [];
				return previous ? { edits: previous } : find(id).transcript.slice();
			},
			close: stop
		};
	}

	function worktreeOf(workspace: Workspace) {
		const worktree = projection.get().get(workspace.worktreeId)?.worktree;
		return { branch: worktree?.branch ?? null, path: worktree?.path ?? null };
	}

	return {
		summarise,
		view,
		worktreeOf,
		forgetReview(family: ReadonlyMap<string, Workspace>) {
			if (review && family.has(review.id)) review = undefined;
		},
		queries: {
			async turnBlobs(id: string, turn: number, path: string) {
				const workspace = find(id);
				if (review?.id !== id || review.turn !== turn) {
					const { source } =
						workspace.transcript.filter((item) => item.kind === 'turn')[turn - 1] ?? {};
					const diff = source && details(source)?.diff;
					if (!diff) return;
					review = { id, turn, files: turnBlobIndex(diff as TurnDiff) };
				}
				return (await review.files).get(path);
			},
			followTranscript,
			/** What a conversation leaves out of a tool call or a turn, for whoever opens it. */
			details,
			/** All workspaces in use (not archived), newest first, without their transcripts. */
			all: (): WorkspaceSummary[] =>
				[...projection.get().values()]
					.filter((workspace) => !workspace.archivedAt)
					.reverse()
					.map(summarise),
			sidebarPositions: projection.sidebarPositions,

			workspaceTokenUsage(id: string) {
				const workspace = find(id);
				if (usageOwner(workspace) !== id) return workspace.tokenUsage;
				return sumTokenUsage(
					[...projection.get().values()].filter((member) => usageOwner(member) === id)
				);
			},

			archived: () => {
				const all = [...projection.get().values()];
				const members = Map.groupBy(all, usageOwner);
				return all
					.flatMap((workspace) => {
						const { id, title, repoId, archivedAt, tokenUsage } = workspace;
						if (!archivedAt) return [];
						const usage =
							id === usageOwner(workspace) ? sumTokenUsage(members.get(id)!) : tokenUsage;
						return [{ id, title, repoId, archivedAt, ...(usage && { tokenUsage: usage }) }];
					})
					.sort((a, b) => b.archivedAt.localeCompare(a.archivedAt));
			},

			/** A repository's workspaces in use, newest first, without their transcripts. */
			list: (repoId: string, includeArchived = false): WorkspaceSummary[] =>
				[...projection.get().values()]
					.filter(
						(workspace) => workspace.repoId === repoId && (includeArchived || !workspace.archivedAt)
					)
					.reverse()
					.map(summarise),

			get: (id: string): Workspace => view(find(id)),
			summary: (id: string): WorkspaceSummary => summarise(find(id))
		}
	};
}
