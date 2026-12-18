import { isBrowserCompletion } from '#lib/agent-directives.ts';
import { iconOf, relativeTo, sortOf } from '@geordi/ui/tools';
import type { TranscriptItem } from './workspace-projection.ts';

type Tool = Extract<TranscriptItem, { kind: 'tool' }>;

function excerpt(value: string, max: number) {
	const line = value
		.slice(0, max * 2)
		.replace(/\s+/g, ' ')
		.trim();
	return line.length > max ? line.slice(0, max - 1) + '…' : line;
}

/** Give the sidebar a short label. Keep raw commands, tool arguments and results in the log. */
function label(tool: Tool, cwd?: string) {
	const name = tool.name.split(/__|\./).at(-1) ?? tool.name;
	if (/^mcp(?:__|\.)/.test(tool.name)) return name.replaceAll('_', ' ');
	if (tool.toolKind === 'execute' || /^(bash|shell|exec_command)$/i.test(name)) {
		if (tool.input.startsWith('{')) {
			try {
				const { description, command } = JSON.parse(tool.input);
				if (typeof description === 'string' && description.trim()) return excerpt(description, 100);
				// Only show recognisable tasks, not arbitrary arguments, tokens or shell source.
				if (typeof command === 'string') {
					const task = command.match(
						/(?:^|[;&|]\s*)((?:pnpm|npm|yarn|bun) (?:run )?(?:test|check|lint|build)|node [\w./-]+\.[cm]?js)\b/
					);
					if (task) return 'Run ' + task[1];
					if (/^git (status|diff|log|ls-files)\b/.test(command)) return 'Check repository';
					if (/^(rg|grep|find)\b/.test(command)) return 'Search files';
					if (/^(cat|head|tail|sed)\b/.test(command)) return 'Read files';
				}
			} catch {
				/* Tool input can still be streaming. */
			}
		}
		return 'Run command';
	}
	const path = tool.locations?.[0]?.path;
	if (path) return excerpt(sortOf(tool) + ' ' + relativeTo(cwd, path), 100);
	if (tool.title && tool.title !== tool.name && tool.toolKind !== 'other')
		return excerpt(relativeTo(cwd, tool.title), 100);
	return excerpt(name.replaceAll('_', ' '), 80);
}

/** One transient update per running agent. A short note stays readable across
 * several calls, even if a tool starts immediately after a progress update. */
export function teamActivity(transcript: TranscriptItem[], cwd?: string) {
	let note = '';
	let tool;
	let count = 0;
	for (let i = transcript.length - 1; i >= 0; i--) {
		const item = transcript[i];
		if (item.kind === 'turn' || item.kind === 'user') break;
		if (item.kind === 'text' && !note && !isBrowserCompletion(item.text))
			note = excerpt(item.text, 200);
		if (item.kind === 'plan' && !note && item.plan.type === 'items') {
			const step = item.plan.entries.find((entry) => entry.status === 'in_progress');
			if (step) note = excerpt(step.content, 200);
		}
		if (item.kind === 'tool' && item.toolKind !== 'think') {
			if (/(?:__|\.)(?:name_workspace|post_message)$/.test(item.name) || item.name === 'ToolSearch')
				continue;
			count++;
			tool ??= { label: label(item, cwd), icon: iconOf(item), failed: item.isError };
		}
	}
	return { note, tool, count };
}
