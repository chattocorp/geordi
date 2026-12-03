/**
 * Geordi's keyboard shortcuts, all in one place: what each is pressed with, and what it is
 * called (the settings list them). Every one goes with Cmd on a Mac and Ctrl elsewhere.
 */
type Combo = {
	/** The physical key (`KeyN`), for letters: the same place on every layout. */
	code?: string;
	/**
	 * The character (`[`), for punctuation: wherever the layout has it, Option or not. With a
	 * `code`, only what the key is shown as (Option changes the character `/` types).
	 */
	key?: string;
	shift?: boolean;
	alt?: boolean;
};

export type Shortcut = Combo & { label: string; group: string };

export const shortcuts = {
	newWorkspace: { code: 'KeyN', label: 'New workspace', group: 'General' },
	newWorkspaceIn: {
		code: 'KeyN',
		shift: true,
		label: 'New workspace, choosing its repository',
		group: 'General'
	},
	previousWorkspace: { key: '[', label: 'Previous workspace', group: 'General' },
	nextWorkspace: { key: ']', label: 'Next workspace', group: 'General' },
	nextUnreadWorkspace: {
		code: 'Enter',
		shift: true,
		label: 'Next unread workspace',
		group: 'General'
	},
	repositoryFilter: {
		code: 'KeyF',
		alt: true,
		label: 'Search the sidebar repository filter',
		group: 'General'
	},
	focusRepo: {
		code: 'KeyF',
		shift: true,
		label: 'Show only the repository of this workspace, or all again',
		group: 'General'
	},
	activeOnly: {
		code: 'KeyA',
		shift: true,
		label: 'Show only what is active, or archived and inactive workspaces too',
		group: 'General'
	},
	toggleSidebar: { code: 'KeyB', label: 'Toggle the sidebar', group: 'General' },
	commands: {
		code: 'KeyK',
		shift: true,
		label: 'Find workspaces and commands',
		group: 'General'
	},
	settings: { key: ',', label: 'Open the settings', group: 'General' },
	palette: {
		code: 'KeyK',
		label: 'Find conversations, terminals, tasks and files of this workspace',
		group: 'Workspace'
	},
	toggleSide: {
		code: 'KeyB',
		alt: true,
		label: 'Toggle changes and terminals',
		group: 'Workspace'
	},
	terminal: {
		code: 'Slash',
		key: '/',
		alt: true,
		label: 'Focus a terminal, or open a new terminal',
		group: 'Workspace'
	},
	runDefault: {
		code: 'KeyR',
		alt: true,
		label: 'Run default tasks',
		group: 'Workspace'
	},
	queue: { key: 'Enter', label: 'Queue a message for when the agent is done', group: 'Workspace' },
	moveWorkspace: {
		code: 'KeyM',
		shift: true,
		label: 'Move this workspace under another item of the outline',
		group: 'Workspace'
	},
	zoomWorkspace: {
		code: 'Period',
		key: '.',
		label: 'Zoom into or out of this worktree',
		group: 'Workspace'
	},
	model: { code: 'KeyL', shift: true, label: 'Choose the model', group: 'Workspace' },
	effort: { code: 'KeyE', shift: true, label: 'Choose the effort', group: 'Workspace' },
	branch: {
		code: 'KeyB',
		shift: true,
		label: 'Choose the branch a new workspace starts from',
		group: 'Workspace'
	}
} satisfies Record<string, Shortcut>;

export type ShortcutId = keyof typeof shortcuts;

const isMac = () => typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

/**
 * Whether a key press is the shortcut `id`. Not while typing in a terminal with Ctrl
 * (elsewhere than on a Mac): there, Ctrl and a key belong to the shell.
 */
export function pressed(event: KeyboardEvent, id: ShortcutId): boolean {
	const shortcut: Shortcut = shortcuts[id];
	const mac = isMac();
	if (event.isComposing || event.shiftKey !== !!shortcut.shift) return false;
	if (!(mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey)) return false;
	if (shortcut.code ? event.code !== shortcut.code : event.key !== shortcut.key) return false;
	// a character may take Option to type (`[` on a German Mac): only letters care about Alt
	if (shortcut.code && event.altKey !== !!shortcut.alt) return false;
	return mac || id === 'terminal' || !(event.target as Element | null)?.closest?.('.xterm');
}

/** How a shortcut is written, as people know it on their platform: `⌥⌘B`, `Ctrl+Alt+B`. */
export function hint(id: ShortcutId): string {
	const shortcut: Shortcut = shortcuts[id];
	const key = shortcut.key ?? shortcut.code?.replace(/^Key/, '') ?? '';
	if (isMac()) return `${shortcut.alt ? '⌥' : ''}${shortcut.shift ? '⇧' : ''}⌘${key}`;
	return ['Ctrl', shortcut.alt && 'Alt', shortcut.shift && 'Shift', key].filter(Boolean).join('+');
}

/**
 * A shortcut's keys, one by one, to be drawn as keycaps: on a Mac its modifiers by name
 * (`alt`, `shift`, `cmd`; drawn as icons, not as characters a font may lack), elsewhere as
 * they are written on the keys.
 */
export function keysOf(id: ShortcutId): string[] {
	const shortcut: Shortcut = shortcuts[id];
	const key = shortcut.key ?? shortcut.code?.replace(/^Key/, '') ?? '';
	if (isMac())
		return [shortcut.alt && 'alt', shortcut.shift && 'shift', 'cmd', key].filter(
			Boolean
		) as string[];
	return hint(id).split('+');
}

/**
 * Keys that are no shortcut of the list above (an outline row's own, say), named as
 * `keysOf` names them on a Mac: `alt`, `shift`, `cmd`, `enter`, or the key itself.
 */
const elsewhere: Record<string, string> = {
	alt: 'Alt',
	shift: 'Shift',
	cmd: 'Ctrl',
	enter: 'Enter'
};
const symbols: Record<string, string> = { alt: '⌥', shift: '⇧', cmd: '⌘', enter: '↩' };

/** Such keys, one by one, to be drawn as keycaps on this platform. */
export const capsOf = (keys: string[]): string[] =>
	isMac() ? keys : keys.map((key) => elsewhere[key] ?? key);

/** Such keys as they are written: `⌥↩`, `Alt+Enter`. */
export const writtenOf = (keys: string[]): string =>
	isMac()
		? keys.map((key) => symbols[key] ?? key).join('')
		: keys.map((key) => elsewhere[key] ?? key).join('+');

/** The shortcuts by group, in the order they are defined, for listing. */
export const shortcutGroups = () =>
	Map.groupBy(
		Object.entries(shortcuts) as [ShortcutId, Shortcut][],
		([, shortcut]) => shortcut.group
	);

/** Textarea keydown handler: Enter submits the form, Shift+Enter inserts a newline. */
export function submitOnEnter(event: KeyboardEvent & { currentTarget: HTMLTextAreaElement }) {
	if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
	event.preventDefault();
	event.currentTarget.form?.requestSubmit();
}

/** The model, effort and branch shortcuts, for the composer in use: with several on screen, the one typed in. */
export const modelShortcut = (event: KeyboardEvent, at: Element) =>
	pressed(event, 'model') && inSameForm(event, at);
export const effortShortcut = (event: KeyboardEvent, at: Element) =>
	pressed(event, 'effort') && inSameForm(event, at);
export const branchShortcut = (event: KeyboardEvent, at: Element) =>
	pressed(event, 'branch') && inSameForm(event, at);

const inSameForm = (event: KeyboardEvent, at: Element) =>
	!!at.closest('form')?.contains(event.target as Node | null);
