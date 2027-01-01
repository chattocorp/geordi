import { opensInDefaultApp } from '@geordi/protocol';
import type { ChangedFiles } from './changedFiles.ts';
import { isPage } from './markdown.ts';
import type { MenuItem } from './ui/menu.svelte.ts';

/** What can be done with a file or folder of a worktree, wherever one is named. */
export function fileMenu(
	{ root, download, reveal, openPage, openFile }: ChangedFiles,
	{
		path,
		folder,
		fragment,
		open
	}: { path: string; folder?: boolean; fragment?: string; open?: () => void }
): MenuItem[] {
	const items: MenuItem[] = [];
	if (open) items.push({ label: 'Open', icon: 'icon-[lucide--external-link]', onselect: open });
	if (openPage && !folder && isPage(path))
		items.push({
			label: 'Open in browser',
			icon: 'icon-[lucide--globe]',
			onselect: () => openPage(path, fragment)
		});
	// only in the desktop app: in a browser, the machine it opens on may be another one
	if (openFile && !folder && opensInDefaultApp(path) && 'geordiDesktop' in globalThis)
		items.push({
			label: 'Open in default app',
			icon: 'icon-[lucide--app-window]',
			onselect: () => openFile(path)
		});
	if (root)
		items.push({
			label: 'Copy path',
			icon: 'icon-[lucide--link]',
			onselect: () => void navigator.clipboard.writeText(path === '.' ? root : `${root}/${path}`)
		});
	if (reveal)
		items.push({
			label: 'Show in Finder',
			icon: 'icon-[lucide--folder-open]',
			onselect: () => reveal(path)
		});
	if (download && !folder)
		items.push({
			label: 'Download',
			icon: 'icon-[lucide--download]',
			onselect: () => download(path)
		});
	return items;
}
