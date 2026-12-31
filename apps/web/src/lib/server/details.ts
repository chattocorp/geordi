import type { AgentEvent, TurnDiff } from '@geordi/protocol';
import { toolSummary, type Details, type Source } from '@geordi/ui/tools';
import type { EventStore, GeordiEvent } from './events/index.ts';
import type { TranscriptItem } from './workspace-projection.ts';

/*
 * What a conversation leaves out (ADR-022). Nearly all of a long one is what its tools were
 * given and said, which few people open. Its items name the events that hold it.
 */

/** A row shows its title on one line. An agent may give a whole script as one. */
const MAX_TITLE = 300;
const clip = (text: string) =>
	text.length > MAX_TITLE ? `${text.slice(0, MAX_TITLE - 1)}…` : text;

/** A tool call as a conversation keeps it. One still running keeps its input, to be shown live. */
export function finished(tool: Extract<TranscriptItem, { kind: 'tool' }>) {
	if (tool.output === null) return tool;
	// (a subagent says what a tool of its changed along with the rest)
	const { title, input, diff: _diff, ...rest } = tool;
	return {
		...rest,
		output: '',
		...(title && { title: clip(title) }),
		// without a title, its row is named after its input
		input: title || typeof input !== 'string' ? '' : clip(toolSummary(input))
	};
}

/** A turn's changes as a conversation keeps them: which files, and how many lines. */
export const outline = ({ files, added, removed }: TurnDiff): TurnDiff => ({
	added,
	removed,
	files: files.map(({ operation, path }) => ({ operation, path }))
});

/** Reads what was left out from the log. Not found once its workspace was purged. */
export function readDetails(
	store: EventStore<GeordiEvent>,
	{ input, output, diff }: Source
): Details | undefined {
	const read = (seq?: number): Details | undefined => {
		if (seq === undefined) return;
		const event = store.readEvent(seq) as { type: string; data: unknown } | undefined;
		// `session.output` is from before a workspace had exactly one conversation
		if (event?.type !== 'workspace.output' && event?.type !== 'session.output') return;
		const said = (event.data as { event: AgentEvent }).event;
		return (said.kind === 'subagent' ? said.update : said) as Details;
	};
	const [given, said, changed] = [read(input), read(output), read(diff)];
	if (!given && !said && !changed) return;
	return {
		...(given?.input !== undefined && { input: given.input }),
		...(said?.output !== undefined && { output: said.output }),
		...(changed?.diff && { diff: changed.diff })
	};
}
