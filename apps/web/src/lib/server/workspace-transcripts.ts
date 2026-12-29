import type { TranscriptItem, Workspace } from './workspace-projection.ts';

const KEEP_MS = 30_000;

/** The live projection owns these arrays. Neither summaries nor checkpoints enumerate them. */
export function workspaceTranscripts(
	read: (workspace: Workspace) => TranscriptItem[],
	followed: (id: string) => boolean
) {
	type Entry = { items: TranscriptItem[]; timer?: NodeJS.Timeout };
	const resident = new Map<string, Entry>();
	let replaying = true;

	function drop(id: string) {
		clearTimeout(resident.get(id)?.timer);
		resident.delete(id);
	}

	function keep(workspace: Workspace) {
		return workspace.status === 'running' || followed(workspace.id);
	}

	function touch(workspace: Workspace) {
		const entry = resident.get(workspace.id);
		if (!entry || replaying || keep(workspace)) return;
		if (entry.timer) entry.timer.refresh();
		else
			entry.timer = setTimeout(() => {
				entry.timer = undefined;
				if (!keep(workspace)) drop(workspace.id);
			}, KEEP_MS).unref();
	}

	return {
		attach(workspace: Workspace, items = workspace.transcript) {
			const { id } = workspace;
			// A new workspace starts empty. A checkpoint has no transcript property.
			if (items) resident.set(id, { items });
			Object.defineProperty(workspace, 'transcript', {
				enumerable: false,
				get() {
					let entry = resident.get(id);
					if (!entry) {
						entry = { items: read(workspace) };
						resident.set(id, entry);
					}
					touch(workspace);
					return entry.items;
				}
			});
		},
		finishReplay(workspaces: Map<string, Workspace>) {
			replaying = false;
			for (const id of resident.keys()) if (!keep(workspaces.get(id)!)) drop(id);
		},
		touch,
		drop
	};
}
