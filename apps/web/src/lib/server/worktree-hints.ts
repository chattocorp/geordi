import { BRANCH_NAME, type ToolInfo, type WorktreeHint } from '@geordi/protocol';

/**
 * Hints for Git and the upstream forge, never authority to access a directory.
 * Only take literal arguments from a successful shell tool. A script, alias or
 * expansion we can't recognize can still be found by Git inside the checkout.
 */
export function worktreeHints(tool: ToolInfo & { name: string; input: string }): WorktreeHint[] {
	if (tool.toolKind !== 'execute' && !/^(bash|shell|exec_command)$/i.test(tool.name)) return [];
	if (typeof tool.input !== 'string' || !tool.input.includes('worktree')) return [];
	let command: unknown;
	try {
		const input = JSON.parse(tool.input);
		command = input.command ?? input.cmd;
	} catch {
		return [];
	}
	if (
		Array.isArray(command) &&
		command.length === 3 &&
		typeof command[1] === 'string' &&
		/^-l?c$/.test(command[1])
	)
		command = command[2];
	if (typeof command !== 'string') return [];
	const hints: WorktreeHint[] = [];
	// No shell evaluation. Stop before a here-document, which could contain
	// examples, and skip commands with computed destinations.
	for (const part of command.split('<<', 1)[0].split(/&&|[;\n]/)) {
		const args = /^\s*git\s+worktree\s+add\s+(.+)$/.exec(part)?.[1];
		if (!args) continue;
		let rest = args.trim();
		function word() {
			const match = /^(?:"([^"$`\\]+)"|'([^']+)'|([^\s"'`$\\;&|<>()]+))(?:\s+|$)/.exec(rest);
			if (!match) return;
			rest = rest.slice(match[0].length);
			return match[1] ?? match[2] ?? match[3];
		}
		let branch: string | undefined;
		let detached = false;
		let path = word();
		while (path?.startsWith('-')) {
			if (path === '-b' || path === '-B') {
				branch = word();
				if (!branch || !BRANCH_NAME.test(branch)) break;
			} else if (path === '-d' || path === '--detach') detached = true;
			else if (!/^(?:-[qf]+|--quiet|--force|--no-track|--track|--lock|--no-checkout)$/.test(path))
				break;
			path = word();
		}
		if (!path || path.startsWith('-') || path.length > 4096 || path.includes('\0')) continue;
		if (!branch && !detached) {
			const ref = word()?.replace(/^refs\/heads\//, '');
			if (ref && BRANCH_NAME.test(ref) && !/^(?:HEAD$|origin\/|refs\/|[0-9a-f]{7,64}$)/.test(ref))
				branch = ref;
		}
		hints.push({ path, ...(branch && { branch }) });
	}
	return hints;
}
