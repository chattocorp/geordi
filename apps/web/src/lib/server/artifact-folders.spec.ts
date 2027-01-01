import type { Artifacts } from '@geordi/protocol';
import { expect, it, vi } from 'vitest';
import { createArtifactFolders } from './artifact-folders.ts';

const settled = () => new Promise((resolve) => setTimeout(resolve));
const files = (...names: string[]): Artifacts => ({ folders: [], files: names, cut: false });

function setup() {
	let version = 1;
	const watching = new Set<() => void>();
	const list = vi.fn<(id: string, folder: string) => Promise<Artifacts>>(async () => files('a'));
	const folders = createArtifactFolders(
		{
			state: () => ({ version }) as never,
			watch(id, changed) {
				if (id === 'missing') throw new Error('Workspace missing not found');
				watching.add(changed);
				return () => watching.delete(changed);
			}
		},
		list
	);
	const tell = () => watching.forEach((changed) => changed());
	return { folders, list, watching, tell, change: () => (version++, tell()) };
}

it('lists a folder once per change for every window, and again when it is opened anew', async () => {
	const { folders, list, watching, tell, change } = setup();
	const [first, second] = [vi.fn(), vi.fn()];
	const close = folders.follow('w/shots/dark', first);
	const closeSecond = folders.follow('w/shots/dark', second);
	await settled();
	expect(list.mock.calls).toEqual([['w', 'shots/dark']]);
	expect(first).toHaveBeenCalledOnce();
	expect(second).toHaveBeenCalledOnce();
	expect(folders.read('w/shots/dark')).toEqual(files('a'));
	tell(); // of something else than its files
	await settled();
	expect(list).toHaveBeenCalledTimes(1);

	// one window lets go while it is being listed, and it changes once more
	const slow = Promise.withResolvers<Artifacts>();
	list.mockReturnValueOnce(slow.promise);
	change();
	change();
	change();
	expect(list).toHaveBeenCalledTimes(2);
	close();
	slow.resolve(files('b'));
	list.mockResolvedValue(files('c'));
	await settled();
	expect(list).toHaveBeenCalledTimes(3);
	expect(folders.read('w/shots/dark')).toEqual(files('c'));
	expect(first).toHaveBeenCalledOnce();
	expect(second).toHaveBeenCalledTimes(3);

	// the last one does, also while it is being listed: nothing is held, or asked again
	const late = Promise.withResolvers<Artifacts>();
	list.mockReturnValueOnce(late.promise);
	change();
	change();
	closeSecond();
	expect(watching.size).toBe(0);
	const again = folders.follow('w/shots/dark', first);
	expect(folders.read('w/shots/dark')).toBeNull();
	await settled();
	late.resolve(files('late'));
	await settled();
	expect(list).toHaveBeenCalledTimes(5);
	expect(second).toHaveBeenCalledTimes(3);
	expect(folders.read('w/shots/dark')).toEqual(files('c'));
	again();
	expect(watching.size).toBe(0);
});

it('keeps what was known when nobody could say, and refuses unknown worktrees', async () => {
	const { folders, list, change } = setup();
	const changed = vi.fn();
	folders.follow('w', changed);
	await settled();
	list.mockRejectedValueOnce(new Error('No daemon'));
	change();
	await settled();
	expect(folders.read('w')).toEqual(files('a'));
	expect(changed).toHaveBeenCalledOnce();
	change();
	await settled();
	expect(list).toHaveBeenCalledTimes(3);
	expect(() => folders.follow('missing', changed)).toThrow('not found');
	expect(folders.read('missing')).toBeNull();
});
