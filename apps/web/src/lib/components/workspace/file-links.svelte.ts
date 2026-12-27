import { SvelteSet, SvelteURLSearchParams } from 'svelte/reactivity';
import { resolve } from '$app/paths';
import type { ChangedFiles } from '#lib/changedFiles.ts';
import type { TurnText, FileContent } from '@geordi/protocol';
import type { TurnChanges } from '#lib/transcript.ts';
import { createContext } from 'svelte';
type Target = { workspaceId: string; path: string };
export type Navigation = {
	findPaths: (args: {
		workspaceId: string;
		paths: string[];
	}) => Promise<{ files: string[]; folders: string[] }>;
	openFolder: (args: Target) => Promise<unknown>;
	openPage: (args: Target & { fragment?: string }) => Promise<unknown>;
	openFile: (args: Target) => Promise<unknown>;
	revealFile: (args: Target) => Promise<unknown>;
	getSource: (args: Target) => {
		current?: { content?: FileContent; unavailable?: string };
		refresh(): Promise<unknown>;
	};
	getTurnFile: (args: Target & { turn: number }) => PromiseLike<TurnText | null>;
};
export const [teamFiles, setTeamFiles, hasTeamFiles] = createContext<{
	links: (tree: string) => ChangedFiles;
	turn: (session: string, changes: TurnChanges) => void;
}>();
export function fileLinks(
	id: string,
	read: () => { root?: string; paths?: string[] },
	{
		findPaths,
		openFolder,
		openPage,
		openFile,
		revealFile
	}: Pick<Navigation, 'findPaths' | 'openFolder' | 'openPage' | 'openFile' | 'revealFile'>,
	open: ChangedFiles['open'],
	openSource: ChangedFiles['openSource']
): ChangedFiles {
	const list = $derived(read().paths?.join('\n') ?? '');
	const changedPaths = $derived(new SvelteSet(list.split('\n').filter(Boolean)));
	// Paths its conversations name that may be files or directories: asked of the daemon
	// together, once each, since a reply names many and renders again with every word it gets.
	type Kind = 'file' | 'folder' | null;
	// eslint-disable-next-line svelte/prefer-svelte-reactivity -- bookkeeping, never shown
	const kinds = new Map<string, Promise<Kind>>();
	let kindBatch: Map<string, (kind: Kind) => void> | undefined;
	function kindOf(path: string) {
		const known = kinds.get(path);
		if (known) return known;
		const answer = new Promise<Kind>((done) => {
			if (!kindBatch) {
				// eslint-disable-next-line svelte/prefer-svelte-reactivity -- bookkeeping, never shown
				const batch = (kindBatch = new Map());
				queueMicrotask(() => {
					kindBatch = undefined;
					const paths = [...batch.keys()];
					for (let i = 0; i < paths.length; i += 100) {
						const some = paths.slice(i, i + 100);
						findPaths({ workspaceId: id, paths: some }).then(
							({ files, folders }) =>
								some.forEach((path) =>
									batch.get(path)!(
										files.includes(path) ? 'file' : folders.includes(path) ? 'folder' : null
									)
								),
							() => some.forEach((path) => (kinds.delete(path), batch.get(path)!(null)))
						);
					}
				});
			}
			kindBatch.set(path, done);
		});
		kinds.set(path, answer);
		return answer;
	}

	return {
		get paths() {
			return changedPaths;
		},
		get root() {
			return read().root;
		},
		openSource,
		open,
		kindOf,
		openFolder: (path) =>
			void openFolder({ workspaceId: id, path }).catch((error) =>
				console.warn(`Could not open ${path}:`, error)
			),
		openPage: (path, fragment) =>
			void openPage({ workspaceId: id, path, fragment }).catch((error) =>
				console.warn(`Could not open ${path} in the browser:`, error)
			),
		openFile: (path) =>
			void openFile({ workspaceId: id, path }).catch((error) =>
				console.warn(`Could not open ${path} in its default app:`, error)
			),
		download(path) {
			const link = document.createElement('a');
			link.href =
				resolve('/workspaces/[id]/download', { id }) + '?' + new SvelteURLSearchParams({ path });
			link.download = path.split('/').pop()!;
			link.click();
		},
		reveal: (path) =>
			void revealFile({ workspaceId: id, path }).catch((error) =>
				console.warn(`Could not show ${path}:`, error)
			)
	};
}
