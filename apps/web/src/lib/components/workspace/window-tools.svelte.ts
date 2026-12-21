import { SvelteMap } from 'svelte/reactivity';
import { getContext, setContext } from 'svelte';
import { persisted } from '@geordi/ui/persisted';

/** A way to show a file: as it looks, or as text. */
export type FileMode = { value: string; label: string; icon: string };

/** What can be done with a file a window shows, from the window's tab bar. */
export type FileTools = {
	/** The ways the file can be shown, and the one it is shown in. */
	modes?: { options: FileMode[]; current: string; select(value: string): void };
	/** Its text is on screen (source or a diff), so wrapping long lines does something. */
	wrappable: boolean;
};

/**
 * Called with a file's tools while it is shown, and again whenever they change; returns
 * what undoes it. A value, not a getter: the window may read it while the file is going.
 */
export type OnTools = (tools: FileTools) => () => void;

type Toggle = { current: boolean };
const key = Symbol('wrap-lines');

/**
 * Whether long lines wrap in a workspace's files and diffs, rather than scroll sideways:
 * a preference of this browser. Call during the workspace's setup.
 */
export const initWrapLines = () => setContext(key, persisted('geordi:wrap-lines', false));

/** Whether long lines wrap; they don't outside a workspace. */
export const getWrapLines = (): Toggle => getContext<Toggle>(key) ?? { current: false };

export function fileTools() {
	const wrapLines = initWrapLines();
	/** The tools of the files each window shows, for its tab bar. */
	const windowTools = new SvelteMap<string, FileTools[]>();
	const toolsIn = (tab: string) => (tools: FileTools) => {
		windowTools.set(tab, [...(windowTools.get(tab) ?? []), tools]);
		return () => {
			const left = (windowTools.get(tab) ?? []).filter((other) => other !== tools);
			if (left.length) windowTools.set(tab, left);
			else windowTools.delete(tab);
		};
	};
	return { wrapLines, windowTools, toolsIn };
}
