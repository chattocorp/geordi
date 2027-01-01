import type { Artifacts } from '@geordi/protocol';
import type { createWatchers } from './watchers.ts';

/**
 * The folders in worktrees' `.context` that someone has open, each listed once for all
 * windows, and again whenever its worktree's files changed. A folder is named by the
 * worktree's ID and its path there (`<id>`, `<id>/shots/dark`). Live data (ADR-003): in
 * memory only, and for as long as it is followed.
 */
export function createArtifactFolders(
	watchers: Pick<ReturnType<typeof createWatchers>, 'watch' | 'state'>,
	/** Asks a daemon. Rejects if nobody could say. */
	list: (worktreeId: string, folder: string) => Promise<Artifacts>
) {
	type Folder = { listing: Artifacts | null; followers: Set<() => void>; stop: () => void };
	const open = new Map<string, Folder>();

	function start(key: string): Folder {
		const [id, ...path] = key.split('/');
		let listed: number | undefined;
		let loading = false;
		async function load() {
			const version = watchers.state(id)?.version ?? 0;
			if (open.get(key) !== folder || loading || listed === version) return;
			listed = version;
			loading = true;
			try {
				folder.listing = await list(id, path.join('/'));
				for (const changed of folder.followers) changed();
			} catch {
				// what was known stays
			}
			loading = false;
			void load(); // the files may have changed meanwhile
		}
		const folder: Folder = {
			listing: null,
			followers: new Set(),
			stop: watchers.watch(id, () => void load()) // throws for unknown worktrees
		};
		open.set(key, folder);
		void load();
		return folder;
	}

	return {
		/** `null` until a daemon has said. */
		read: (key: string) => open.get(key)?.listing ?? null,
		/** Calls `changed` when the folder was listed again. Returns how to stop. */
		follow(key: string, changed: () => void) {
			const folder = open.get(key) ?? start(key);
			folder.followers.add(changed);
			return () => {
				folder.followers.delete(changed);
				if (folder.followers.size > 0 || open.get(key) !== folder) return;
				open.delete(key);
				folder.stop();
			};
		}
	};
}
