/** Presentation helpers for agent tool calls. */

import type { ToolKind, ToolLocation, ToolInfo, ToolDiff, TurnDiff } from '@geordi/protocol';

/** An icon for a tool, by the names Claude and Codex use. */
export function toolIcon(name: string): string {
	switch (name.toLowerCase()) {
		case 'bash':
		case 'shell':
			return 'icon-[lucide--terminal]';
		case 'read':
			return 'icon-[lucide--file-text]';
		case 'write':
		case 'edit':
		case 'multiedit':
		case 'notebookedit':
			return 'icon-[lucide--file-pen]';
		case 'grep':
		case 'glob':
			return 'icon-[lucide--search]';
		case 'webfetch':
		case 'websearch':
		case 'web_search':
			return 'icon-[lucide--globe]';
		case 'todowrite':
		case 'todo_list':
			return 'icon-[lucide--list-checks]';
		default:
			return 'icon-[lucide--wrench]';
	}
}

/**
 * A one-line summary of a tool's input. Claude passes JSON; we pick the field people care
 * about. Codex passes the command or changed paths as plain text. Paths inside `cwd` (the
 * session's worktree) are shown relative to it.
 */
export function toolSummary(input: string, cwd?: string): string {
	return relativeTo(cwd, pick(input));
}

function pick(input: string): string {
	try {
		const value = JSON.parse(input);
		if (value && typeof value === 'object') {
			for (const key of ['command', 'file_path', 'path', 'pattern', 'url', 'query', 'description'])
				if (typeof value[key] === 'string') return value[key];
		}
	} catch {
		// not JSON
	}
	return unwrapShell(input.split('\n')[0]);
}

/** Shows paths inside the session's worktree relative to it. */
export function relativeTo(cwd: string | undefined, text: string): string {
	return cwd ? text.replaceAll(`${cwd}/`, '') : text;
}

/** Codex wraps commands in `/bin/zsh -lc '…'`; show just the command. */
export function unwrapShell(command: string): string {
	const match = command.match(/^\/bin\/\w+ -lc (['"])([\s\S]*)\1$/);
	return match ? match[2] : command;
}

const KIND_ICONS: Record<ToolKind, string> = {
	read: 'icon-[lucide--file-text]',
	edit: 'icon-[lucide--file-pen]',
	delete: 'icon-[lucide--trash-2]',
	move: 'icon-[lucide--file-symlink]',
	search: 'icon-[lucide--search]',
	execute: 'icon-[lucide--terminal]',
	think: 'icon-[lucide--list-checks]',
	fetch: 'icon-[lucide--globe]',
	switch_mode: 'icon-[lucide--route]',
	other: 'icon-[lucide--wrench]'
};

type Shown = { name: string; toolKind?: ToolKind };

/** An icon for a tool call: by its ACP kind, else (as before there were kinds) its name. */
export function iconOf({ name, toolKind }: Shown): string {
	return toolKind && toolKind !== 'other' ? KIND_ICONS[toolKind] : toolIcon(name);
}

const KIND_NAMES: Record<ToolKind, string> = {
	read: 'Read',
	edit: 'Edit',
	delete: 'Delete',
	move: 'Move',
	search: 'Search',
	execute: 'Run',
	think: 'Plan',
	fetch: 'Fetch',
	switch_mode: 'Switch mode',
	other: 'Tool'
};

/** What sort of tool call it is, in a word, for grouping: calls of one kind look alike. */
export function sortOf({ name, toolKind }: Shown): string {
	return toolKind && toolKind !== 'other' ? KIND_NAMES[toolKind] : name;
}

/** A piece of a tool's title: words, or code (a path, a command), which is set in mono. */
export type TitlePart = { text: string; code: boolean };

/**
 * A tool call's title, as the agent gives it, in parts: what is code in it (in backticks, a
 * file it names, or all of it for a command) set apart from words. Paths inside `cwd` are
 * shown relative to it. Without a title (calls recorded before Geordi kept them), its
 * name and a summary of its input.
 */
export function titleOf(
	tool: Shown & { title?: string; input: string; locations?: ToolLocation[] },
	cwd?: string
): TitlePart[] {
	if (!tool.title) {
		// Claude's input came later than its first update, which was all we kept: `{}`
		const summary = tool.input === '{}' ? '' : toolSummary(tool.input, cwd);
		return [
			{ text: summary ? `${tool.name} ` : tool.name, code: false },
			...(summary ? [{ text: summary, code: true }] : [])
		];
	}
	const title = relativeTo(cwd, tool.title);
	if (tool.toolKind === 'execute') return [{ text: unwrapShell(title), code: true }];
	const paths = (tool.locations ?? [])
		.flatMap(({ path }) => [path, displayPath(path, cwd)])
		.filter((path) => path.length > 1)
		.sort((a, b) => b.length - a.length);
	const parts: TitlePart[] = [];
	title.split('`').forEach((piece, i) => {
		if (i % 2) {
			if (piece) parts.push({ text: piece, code: true });
			return;
		}
		let rest = piece;
		while (rest) {
			const found = paths
				.map((path) => ({ path, at: rest.indexOf(path) }))
				.filter(({ at }) => at >= 0)
				.sort((a, b) => a.at - b.at)[0];
			if (!found) {
				parts.push({ text: rest, code: false });
				break;
			}
			// a path in quotes is shown as code without them
			let before = rest.slice(0, found.at);
			let after = rest.slice(found.at + found.path.length);
			const quote = before.at(-1);
			if ((quote === "'" || quote === '"') && after[0] === quote) {
				before = before.slice(0, -1);
				after = after.slice(1);
			}
			if (before) parts.push({ text: before, code: false });
			parts.push({ text: found.path, code: true });
			rest = after;
		}
	});
	return parts;
}

/** A path as shown: relative to the worktree `cwd`, if it is in it. */
export function displayPath(path: string, cwd?: string): string {
	if (!cwd) return path;
	if (path === cwd) return '.';
	return path.startsWith(`${cwd}/`) ? path.slice(cwd.length + 1) : path;
}

/**
 * The files a tool call names that are in the worktree, as paths in it: each once, at the
 * first place it names (an edit in several places names its file for each).
 */
export function filesOf(locations: ToolLocation[] | undefined, cwd?: string) {
	if (!cwd) return [];
	const files = new Map<string, number | undefined>();
	for (const { path, line } of locations ?? []) {
		const file = displayPath(path, cwd);
		if (file !== path && file !== '.' && !files.has(file)) files.set(file, line);
	}
	return [...files].map(([path, line]) => ({ path, line }));
}

export type ChangedFiles = {
	/** Their paths, in the worktree. */
	readonly paths: ReadonlySet<string>;
	/** Where the worktree is, for absolute paths. */
	readonly root?: string;
	openSource: (path: string, line?: number) => void;
	open: (path: string) => void;
	/**
	 * What a worktree-relative path names there, if anything: a file (`openSource` opens it)
	 * or a directory (`openFolder` opens it).
	 */
	kindOf?: (path: string) => Promise<'file' | 'folder' | null>;
	/** Opens a directory in the worktree in the file manager (Finder). */
	openFolder?: (path: string) => void;
	/** Opens an HTML file in the worktree in the browser, at a fragment (`#…`) if given. */
	openPage?: (path: string, fragment?: string) => void;
	/** Opens a worktree file in the machine's default app. */
	openFile?: (path: string) => void;
	/** Downloads the current worktree file. */
	download?: (path: string) => void;
	/** Shows a worktree file or directory, or agent media, in the file manager. */
	reveal?: (path: string) => void;
};

/** The events, by `seq`, that hold what a conversation leaves out of a tool call or turn (ADR-022). */
export type Source = { input?: number; output?: number; diff?: number };

/** What was left out, read when someone opens it. */
export type Details = { input?: string; output?: string; diff?: ToolDiff | TurnDiff };

/** Asks for what was left out: a query, whose `current` is the answer once there is one. */
export type LoadDetails = (source: Source) => {
	current?: Details;
	/** Stays until a `refresh` succeeds. */
	error?: unknown;
	loading: boolean;
	/** Asks again. Rejects if that fails, too. */
	refresh(): Promise<unknown>;
};

export type ToolEntry = ToolInfo & {
	id: string;
	name: string;
	/** Once it has finished, no more than its row shows, if there is a `source`. */
	input: string;
	/** `null` until it has finished. Then empty, if there is a `source`. */
	output: string | null;
	isError: boolean;
	diff?: ToolDiff;
	source?: Source;
};
