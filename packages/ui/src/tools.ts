/** Presentation helpers for agent tool calls. */

import type { ToolKind, ToolLocation, ToolInfo, ToolDiff } from '@geordi/protocol';

/** Infer the kind for calls that only have a tool name. */
function kindFromName(name: string): ToolKind {
	switch (name.toLowerCase()) {
		case 'bash':
		case 'powershell':
		case 'shell':
		case 'exec_command':
			return 'execute';
		case 'read':
			return 'read';
		case 'write':
		case 'edit':
		case 'multiedit':
		case 'notebookedit':
			return 'edit';
		case 'grep':
		case 'glob':
			return 'search';
		case 'webfetch':
		case 'websearch':
		case 'web_search':
			return 'fetch';
		case 'todowrite':
		case 'todo_list':
			return 'think';
		default:
			return 'other';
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

function inputFields(input: string): Record<string, unknown> | undefined {
	try {
		const value: unknown = JSON.parse(input);
		if (value && typeof value === 'object' && !Array.isArray(value))
			return value as Record<string, unknown>;
	} catch {
		// Older calls may have plain text input.
	}
}

function pick(input: string): string {
	const fields = inputFields(input);
	for (const key of ['command', 'file_path', 'path', 'pattern', 'url', 'query', 'description']) {
		const field = fields?.[key];
		if (typeof field === 'string') return field;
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

function kindOf({ name, toolKind }: Shown): ToolKind {
	return toolKind && toolKind !== 'other' ? toolKind : kindFromName(name);
}

/** An icon for a tool by the name that the agent uses. */
export function toolIcon(name: string): string {
	return KIND_ICONS[kindFromName(name)];
}

/** An icon for a tool call: by its ACP kind, else (as before there were kinds) its name. */
export function iconOf(tool: Shown): string {
	return KIND_ICONS[kindOf(tool)];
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

const ACTIVITY_LABELS: Record<
	ToolKind,
	{ active: string; done: string; counts: [singular: string, plural: string] }
> = {
	read: { active: 'Reading files', done: 'Read files', counts: ['file read', 'file reads'] },
	edit: { active: 'Editing files', done: 'Edited files', counts: ['edit', 'edits'] },
	delete: { active: 'Deleting files', done: 'Deleted files', counts: ['deletion', 'deletions'] },
	move: { active: 'Moving files', done: 'Moved files', counts: ['move', 'moves'] },
	search: { active: 'Searching', done: 'Searched', counts: ['search', 'searches'] },
	execute: { active: 'Running a command', done: 'Ran a command', counts: ['command', 'commands'] },
	think: { active: 'Planning', done: 'Planned', counts: ['planning step', 'planning steps'] },
	fetch: {
		active: 'Browsing the web',
		done: 'Browsed the web',
		counts: ['web lookup', 'web lookups']
	},
	switch_mode: {
		active: 'Switching mode',
		done: 'Switched mode',
		counts: ['mode change', 'mode changes']
	},
	other: { active: 'Using a tool', done: 'Used a tool', counts: ['tool call', 'tool calls'] }
};

/** Use a shell call's separate description because its ACP title can be the command itself. */
export function summaryTitleOf(tool: ToolEntry, active: boolean, cwd?: string): TitlePart[] {
	const kind = kindOf(tool);
	const fields = inputFields(tool.input);
	const command = typeof fields?.command === 'string' ? unwrapShell(fields.command.trim()) : '';
	if (kind === 'execute' || kindFromName(tool.name) === 'execute' || command) {
		const value = fields?.description ?? fields?.command_description;
		const description = typeof value === 'string' ? value.trim() : '';
		if (description && (!command || !description.includes(command)))
			return [{ text: relativeTo(cwd, description), code: false }];
	} else {
		const title = tool.title?.trim();
		if (title) return titleOf({ ...tool, title }, cwd);
	}
	const labels = ACTIVITY_LABELS[kind === 'other' && command ? 'execute' : kind];
	return [{ text: active ? labels.active : labels.done, code: false }];
}

/** Count calls by kind, in the order each kind first appears in the group. */
export function countTools(tools: ToolEntry[]): string {
	const counts = new Map<ToolKind, number>();
	for (const tool of tools) {
		const kind = kindOf(tool);
		counts.set(kind, (counts.get(kind) ?? 0) + 1);
	}
	return Array.from(counts, ([kind, count]) => {
		const [singular, plural] = ACTIVITY_LABELS[kind].counts;
		return `${count} ${count === 1 ? singular : plural}`;
	}).join(' · ');
}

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
		if (summary && kindOf(tool) === 'execute') return [{ text: summary, code: true }];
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
	/** Shows a picture or sound the agent referred to (as it wrote the path) in the file manager. */
	reveal?: (path: string) => void;
};

export type ToolEntry = ToolInfo & {
	id: string;
	name: string;
	input: string;
	output: string | null;
	isError: boolean;
	diff?: ToolDiff;
};
