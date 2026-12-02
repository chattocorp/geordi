<script lang="ts">
	import { untrack } from 'svelte';
	import { persisted } from '@geordi/ui/persisted';
	import RowLabel from '@geordi/ui/RowLabel.svelte';
	import AgentAvatar from '@geordi/ui/AgentAvatar.svelte';
	import Spinner from '@geordi/ui/Spinner.svelte';
	import StatusIcon from '@geordi/ui/StatusIcon.svelte';
	import Markdown from '#lib/components/Markdown.svelte';
	import QuestionCard from '#lib/components/QuestionCard.svelte';
	import TurnMedia, { type Shown } from './TurnMedia.svelte';
	import { mediaIn, pictureUrl } from '#lib/markdown.ts';
	import RepoIcon from '#lib/components/RepoIcon.svelte';
	import OutlineNext from './OutlineNext.svelte';
	import ToolTitle from '@geordi/ui/ToolTitle.svelte';
	import ToolTiles from '@geordi/ui/ToolTiles.svelte';
	import Button from '@geordi/ui/Button.svelte';
	import MessageCopy from '@geordi/ui/MessageCopy.svelte';
	import type {
		OutlineNode,
		OutlineStep,
		OutlineTurn,
		OutlineWorkspace
	} from '#lib/server/views.ts';

	/**
	 * A workspace's work as an outline: every message to its agent is a row, and under it what
	 * the agent did, in one line (`summarize_turn`), and the workspaces it started then, each
	 * with its own work under it. Rows fold; a line of the agent's opens to its whole reply.
	 * Each workspace's latest turn is the one being read: whole, its reply open. The turns
	 * before it are folded to a line each, until someone opens one.
	 */
	let {
		node,
		pictures,
		image,
		href,
		onsay,
		onunqueue,
		onacknowledge,
		onanswer
	}: {
		/** The workspace, with its agents, and what they did and started. */
		node: OutlineWorkspace;
		/** Where the pictures of a workspace are served, for its replies. */
		pictures?: (id: string) => string;
		/** Where an image a person sent with a message is served, by its ID. */
		image?: (id: string) => string;
		/** Where another workspace of the tree is. */
		href?: (id: string) => string;
		/** Says something to a workspace's agent: a reply, or one it offered. */
		onsay?: (id: string, text: string, images: string[]) => Promise<unknown>;
		/** Takes a waiting message out of a workspace's queue: its place, and what it says. */
		onunqueue?: (id: string, index: number, text: string) => Promise<unknown>;
		/** A person is done with a workspace's turn that began `at`, and those before it. */
		onacknowledge?: (id: string, at: string) => Promise<unknown>;
		/** Answers what a workspace's agent asked (`question`, its ID). */
		onanswer?: (id: string, question: string, answers: string[]) => Promise<unknown>;
	} = $props();

	/**
	 * What someone folded or unfolded themselves, where it differs from how it starts out (a
	 * turn before the latest folded, the rest open): remembered in this browser, for each
	 * workspace's outline.
	 */
	const folds = persisted<Record<string, boolean>>(
		`geordi:outline-folds:${untrack(() => node.id)}`,
		{}
	);
	const folded = (key: string, byDefault = false) => folds.current[key] ?? byDefault;
	const fold = (key: string, byDefault = false) =>
		(folds.current = { ...folds.current, [key]: !folded(key, byDefault) });

	/**
	 * A message or reply as one paragraph, without its Markdown or code blocks: what stands
	 * for it in a row, which shows three lines of it at most.
	 */
	function plain(text: string) {
		let code = false;
		return text
			.split('\n')
			.filter((line) => {
				if (line.trim().startsWith('```')) return void (code = !code);
				return !code && line.trim();
			})
			.map((line) => line.trim().replace(/^(#+|[-*>]|\d+\.)\s+/, ''))
			.join(' ')
			.replace(/[*`]/g, '');
	}

	/**
	 * Whether an agent's message shows more unfolded than folded: it has lines, Markdown, or
	 * is long enough to be cut short. A short plain line is the same either way.
	 */
	const foldable = (text: string) => {
		const trimmed = text.trim();
		return trimmed.includes('\n') || plain(trimmed) !== trimmed || trimmed.length > 200;
	};

	/** What a turn's line says, and whether its agent said it (else it is the reply's start). */
	function lineOf(turn: OutlineTurn, asking: boolean) {
		if (turn.summary) return { text: turn.summary, said: true };
		if (turn.running) return { text: asking ? 'Waiting for an answer' : 'Working…', said: false };
		if (turn.error && !turn.reply) return { text: turn.error, said: false };
		return { text: plain(turn.reply) || 'No reply', said: false };
	}

	const marks = {
		review: { tone: 'accent', label: 'Needs a review', icon: 'icon-[lucide--eye]' },
		decision: { tone: 'accent', label: 'Needs a decision', icon: 'icon-[lucide--circle-help]' },
		failed: { tone: 'danger', label: 'Failed', icon: 'icon-[lucide--circle-x]' },
		done: { tone: 'neutral', label: 'Done', icon: 'icon-[lucide--check]' }
	} as const;
	/** How a turn stands: at work (null), waiting for an answer, or how it ended. */
	function markOf(node: OutlineNode, turn: OutlineTurn | undefined) {
		const last = turn === node.turns.at(-1);
		if (last && node.asking) return marks.decision;
		if (turn?.running) return null;
		if (!turn) return node.status === 'running' ? null : marks.done;
		if (turn.attention === 'review' || turn.attention === 'decision') return marks[turn.attention];
		return turn.error ? marks.failed : marks.done;
	}

	/** The pictures and sounds the agent showed in a turn, in order, each once. */
	function mediaOf(node: OutlineNode, turn: OutlineTurn): Shown[] {
		const served = pictures?.(node.id);
		if (!served) return [];
		const all = turn.steps.flatMap((step) => (step.kind === 'text' ? mediaIn(step.text) : []));
		return all
			.filter((item, index) => all.findIndex((other) => other.path === item.path) === index)
			.map(({ path, alt, sound }) => ({ key: path, src: pictureUrl(served, path), alt, sound }));
	}
	/** The images a person sent with a message. */
	const sentWith = (turn: OutlineTurn): Shown[] =>
		image
			? (turn.images ?? []).map((id, index) => ({
					key: id,
					src: image(id),
					alt: `Image ${index + 1}`,
					sound: false
				}))
			: [];

	type ToolStep = Extract<OutlineStep, { kind: 'tool' }>;
	/**
	 * A turn's steps in runs: tool calls one after another together (two or more: one is a
	 * row of its own), everything else on its own; each by where it starts.
	 */
	function runsOf(steps: OutlineStep[]) {
		const runs: (
			{ start: number; tools: ToolStep[] } | { start: number; step: OutlineStep; tools?: never }
		)[] = [];
		steps.forEach((step, index) => {
			const last = runs.at(-1);
			if (step.kind === 'tool' && last && steps[index - 1]?.kind === 'tool') {
				if (last.tools) last.tools.push(step);
				else runs[runs.length - 1] = { start: last.start, tools: [last.step as ToolStep, step] };
			} else runs.push({ start: index, step });
		});
		return runs;
	}

	type Mark = ReturnType<typeof markOf>;
	/** Which of two marks says more: a decision, a review, work going on, a failure, done. */
	const ORDER = [marks.decision, marks.review, null, marks.failed, marks.done];
	const pressing = (a: Mark, b: Mark) => (ORDER.indexOf(a) <= ORDER.indexOf(b) ? a : b);
	/** What a folded turn says: its own state, or what is more pressing in what it started. */
	const foldedMarkOf = (node: OutlineNode, turn: OutlineTurn): Mark =>
		turn.children.reduce((mark, child) => pressing(mark, spaceMarkOf(child)), markOf(node, turn));
	/** What folded earlier turns say: only what still goes on in what they started. */
	const previousMarkOf = (turns: OutlineTurn[]): Mark =>
		turns
			.flatMap((turn) => turn.children)
			.reduce((mark, child) => pressing(mark, spaceMarkOf(child)), marks.done as Mark);
	/** What a folded agent says: how its latest turn stands, or what it started says. */
	const branchMarkOf = (node: OutlineNode): Mark =>
		node.turns
			.flatMap((turn) => turn.children)
			.reduce((mark, child) => pressing(mark, spaceMarkOf(child)), markOf(node, node.turns.at(-1)));
	/** What a folded workspace says: the most pressing of what its agents say. */
	const spaceMarkOf = (space: OutlineWorkspace): Mark =>
		space.agents.map(branchMarkOf).reduce(pressing, marks.done as Mark);
</script>

<!-- at the end of a message's row, shown while it is hovered or in focus: the whole of it, as written -->
{#snippet copy(text: string)}
	<span class="shrink-0 self-start pt-1 opacity-0 reveal:opacity-100">
		<MessageCopy {text} />
	</span>
{/snippet}

<!-- a finished turn is the rule, and says nothing: only what needs someone, or is at work -->
{#snippet sign(mark: Mark)}
	{#if mark === marks.done}
		<span class="size-6 shrink-0"></span>
	{:else if mark}
		<StatusIcon tone={mark.tone} label={mark.label}>
			<span class={[mark.icon, 'size-4']}></span>
		</StatusIcon>
	{:else}
		<StatusIcon tone="accent" label="Working"><Spinner /></StatusIcon>
	{/if}
{/snippet}

<!-- a workspace's turns: those a person is not done with yet, and above them, folded into
     one row, those they are -->
{#snippet work(node: OutlineNode)}
	{@const previous = node.turns.filter((turn) => turn.acknowledged)}
	{@const current = node.turns.filter((turn) => !turn.acknowledged)}
	{@const key = `previous:${node.id}`}
	{@const shut = folded(key, true)}
	<ol class="flex flex-col gap-px">
		{#if previous.length}
			<li>
				<div class="group item min-h-8 pr-1">
					<RowLabel
						title="Previous turns"
						fold={{ folded: shut, count: previous.length, toggle: () => fold(key, true) }}
						class="py-1 pr-1 text-left leading-6"
					>
						{#snippet icon()}<span class="icon-[lucide--history] size-3.5"></span>{/snippet}
						<!-- folded, it says only what still goes on in there: old turns' states are past -->
						{#if shut}
							<span class="ml-auto">{@render sign(previousMarkOf(previous))}</span>
						{/if}
					</RowLabel>
				</div>
				{#if !shut}
					<ol class="tree-indent mt-px flex flex-col gap-px">
						{#each previous as turn (turn.at)}
							{@render step(node, turn, false)}
						{/each}
					</ol>
				{/if}
			</li>
		{/if}
		{#each current as turn (turn.at)}
			{@render step(node, turn, turn === node.turns.at(-1))}
		{/each}
		<!-- what waits for the agent to finish its turn: sent, in this order, once it has -->
		{#each node.queued as message, index (index)}
			<li
				class="group flex min-h-8 items-start gap-1 px-1 py-1 text-sm text-faint"
				title="Sent when the turn is over"
			>
				<span class="grid size-6 shrink-0 place-items-center">
					<span class="icon-[lucide--clock] size-3.5"></span>
				</span>
				<span class="line-clamp-3 min-w-0 flex-1 leading-6 break-words">{plain(message)}</span>
				{#if onunqueue}
					<span class="shrink-0 opacity-0 reveal:opacity-100">
						<Button
							variant="ghost"
							size="sm"
							icon="icon-[lucide--trash-2]"
							label="Take it back"
							onclick={() => onunqueue(node.id, index, message)}
						/>
					</span>
				{/if}
			</li>
		{/each}
		{#if onsay}
			<OutlineNext {node} onsay={(text, images) => onsay(node.id, text, images)} />
		{/if}
	</ol>
{/snippet}

<!-- one turn: the message that began it, and what the agent did under it -->
{#snippet step(node: OutlineNode, turn: OutlineTurn, latest: boolean)}
	{#if turn.message === null}
		<!-- a turn the agent began by itself: nobody's message to put it under -->
		<li>{@render response(node, turn, latest)}</li>
	{:else}
		{@const key = `turn:${node.id}:${turn.at}`}
		{@const shut = folded(key, !!turn.acknowledged)}
		<li>
			<div class="group item min-h-8 pr-1">
				<RowLabel
					title={(turn.senderName ? `${turn.senderName}: ` : '') + plain(turn.message)}
					fold={{
						folded: shut,
						count: turn.children.length + 1,
						toggle: () => fold(key, !!turn.acknowledged)
					}}
					wrap={latest && !shut ? true : shut ? false : 'clamp'}
					class="py-1 pr-1 text-left leading-6"
				>
					{#snippet icon()}<span class="icon-[lucide--message-square] size-3.5"></span>{/snippet}
					<!-- folded, it still says how the turn stands -->
					{#if shut}
						<span class="ml-auto">{@render sign(foldedMarkOf(node, turn))}</span>
					{/if}
				</RowLabel>
				<TurnMedia media={sentWith(turn)} />
				{@render copy(turn.message)}
			</div>
			{#if !shut}
				<div class="tree-indent mt-px">{@render response(node, turn, latest)}</div>
			{/if}
		</li>
	{/if}
{/snippet}

<!-- what the agent did in a turn: a line it summed it up in, and under it all it did on
     the way (its messages, its tools) and the workspaces it started -->
{#snippet response(node: OutlineNode, turn: OutlineTurn, latest: boolean)}
	{@const key = `summary:${node.id}:${turn.at}`}
	{@const line = lineOf(turn, node.asking)}
	{@const finalText = turn.steps.findLastIndex((step) => step.kind === 'text')}
	<!-- where the agent summed up nothing, its last words stand for the turn: whole, as
	     written, and not again under it -->
	{@const ending =
		!turn.summary && !turn.running && finalText >= 0
			? (turn.steps[finalText] as { kind: 'text'; text: string }).text
			: null}
	{@const steps = ending === null ? turn.steps : turn.steps.filter((_, i) => i !== finalText)}
	{@const inside = steps.length + turn.children.length}
	<!-- the line is what is read: what is under it stays folded until opened, unless the
	     agent is asking something there now -->
	{@const asking = turn.steps.some((step) => step.kind === 'question' && step.open)}
	{@const closed = !asking}
	{@const shut = folded(key, closed)}
	{@const mark = shut ? foldedMarkOf(node, turn) : markOf(node, turn)}
	{#if ending !== null}
		<div class="group flex items-start gap-1 rounded-control px-1 pr-1">
			{#if inside}
				<button
					type="button"
					class="grid h-8 w-6 shrink-0 place-items-center rounded-control text-muted hover:bg-hover"
					aria-expanded={!shut}
					aria-label={shut ? 'Show what the agent did' : 'Hide what the agent did'}
					onclick={() => fold(key, closed)}
				>
					<span class="col-start-1 row-start-1 reveal:opacity-0">{@render sign(mark)}</span>
					<span
						class={[
							'col-start-1 row-start-1 icon-[lucide--chevron-right] size-4 opacity-0 transition-transform motion-reduce:transition-none reveal:opacity-100',
							!shut && 'rotate-90'
						]}
					></span>
				</button>
			{:else}
				<span class="grid h-8 w-6 shrink-0 place-items-center">{@render sign(mark)}</span>
			{/if}
			<div class="min-w-0 flex-1 py-1 pr-1 leading-6">
				<Markdown text={ending} pictures={pictures?.(node.id)} />
			</div>
			{@render copy(ending)}
			{@render acknowledge(node, turn)}
		</div>
	{:else}
		<div class="group item min-h-8 pr-1">
			<RowLabel
				title={line.text}
				fold={inside ? { folded: shut, count: inside, toggle: () => fold(key, closed) } : undefined}
				wrap="clamp"
				class={`py-1 pr-1 text-left leading-6 ${line.said ? 'text-ink!' : ''}`}
			>
				<!-- folded, it says what is most pressing in there too -->
				{#snippet icon()}{@render sign(
						shut ? foldedMarkOf(node, turn) : markOf(node, turn)
					)}{/snippet}
			</RowLabel>
			<!-- what it showed, at the end of its line: seen without unfolding anything -->
			<TurnMedia media={mediaOf(node, turn)} />
			{@render acknowledge(node, turn)}
		</div>
	{/if}
	{#if inside && !shut}
		<ol class="tree-indent mt-px flex flex-col gap-px">
			{#each runsOf(steps) as run (run.start)}
				{#if run.tools}
					<li>{@render toolRun(node, turn, run.start, run.tools)}</li>
				{:else}
					<li>
						{@render stepRow(node, turn, run.step, run.start, latest && run.start === finalText)}
					</li>
				{/if}
			{/each}
			{#each turn.children as child (child.id)}
				<li>{@render space(child)}</li>
			{/each}
		</ol>
	{/if}
{/snippet}

<!-- done with a turn: it goes to the turns before, and so do those before it -->
{#snippet acknowledge(node: OutlineNode, turn: OutlineTurn)}
	{#if onacknowledge && !turn.acknowledged && !turn.running}
		<span class="shrink-0 self-start pt-1 text-faint hover:text-ink">
			<Button
				variant="ghost"
				size="sm"
				icon="icon-[lucide--check]"
				label="Done with this turn"
				onclick={() => onacknowledge(node.id, turn.at)}
			/>
		</span>
	{/if}
{/snippet}

<!-- tool calls one after another: one row of their icons, stacked, which unfolds to them -->
{#snippet toolRun(node: OutlineNode, turn: OutlineTurn, start: number, tools: ToolStep[])}
	{@const key = `tools:${node.id}:${turn.at}:${start}`}
	{@const shut = folded(key, true)}
	<button
		type="button"
		class="group item min-h-8 w-full px-1 text-left text-muted"
		aria-expanded={!shut}
		aria-label={`${tools.length} tool calls`}
		onclick={() => fold(key, true)}
	>
		<!-- its sign, which gives way to the chevron that folds it, as every row's does; then
		     the tiles, where the text of the rows beside it starts -->
		<span class="flex min-w-0 flex-1 items-start gap-1">
			<span class="grid h-8 w-6 shrink-0 place-items-center">
				<span class="col-start-1 row-start-1 icon-[lucide--wrench] size-3.5 reveal:opacity-0"
				></span>
				<span
					class={[
						'col-start-1 row-start-1 icon-[lucide--chevron-right] size-4 opacity-0 transition-transform motion-reduce:transition-none reveal:opacity-100',
						!shut && 'rotate-90'
					]}
				></span>
			</span>
			<span class="flex min-w-0 flex-1 flex-wrap items-center gap-y-1 py-1 pe-1.5">
				<ToolTiles
					tiles={tools.map((tool, index) => ({
						key: `${start + index}`,
						icon: tool.icon,
						label:
							tool.title.map((part) => part.text).join('') +
							(tool.failed ? ', failed' : tool.running ? ', running' : ''),
						failed: tool.failed,
						live: tool.running
					}))}
				/>
			</span>
		</span>
	</button>
	{#if !shut}
		<ol class="tree-indent mt-px flex flex-col gap-px">
			{#each tools as tool, index (start + index)}
				<li>{@render stepRow(node, turn, tool, start + index, false)}</li>
			{/each}
		</ol>
	{/if}
{/snippet}

<!-- one thing the agent did: a message (folded to three lines, or whole), a tool call, a
     subagent, an error -->
{#snippet stepRow(
	node: OutlineNode,
	turn: OutlineTurn,
	step: OutlineStep,
	index: number,
	open: boolean
)}
	{#if step.kind === 'text'}
		{@const key = `text:${node.id}:${turn.at}:${index}`}
		{@const shut = folded(key, !open)}
		{#if !foldable(step.text)}
			<!-- a short line, as plain as it is written: whole as it is, nothing to unfold -->
			<div class="group flex min-h-8 items-start gap-1 px-1 text-sm leading-6">
				<span class="grid h-8 w-6 shrink-0 place-items-center">
					<AgentAvatar agent={node.agent} size="sm" bare="muted" />
				</span>
				<span class="min-w-0 flex-1 py-1 pr-1 break-words text-prose">{step.text.trim()}</span>
				{@render copy(step.text)}
			</div>
		{:else if shut}
			<div class="group item min-h-8 pr-1">
				<RowLabel
					title={plain(step.text)}
					fold={{ folded: true, count: 0, toggle: () => fold(key, !open) }}
					wrap="clamp"
					class="py-1 pr-1 text-left leading-6 text-prose!"
				>
					{#snippet icon()}<AgentAvatar agent={node.agent} size="sm" bare="muted" />{/snippet}
				</RowLabel>
				{@render copy(step.text)}
			</div>
		{:else}
			<!-- whole: its sign folds it, and the text can be read, and selected -->
			<div class="group flex items-start gap-1 px-1 py-1">
				<button
					type="button"
					class="grid size-6 shrink-0 place-items-center rounded-control text-muted hover:bg-hover"
					aria-expanded="true"
					aria-label="Fold this message"
					onclick={() => fold(key, !open)}
				>
					<span class="col-start-1 row-start-1 reveal:opacity-0">
						<AgentAvatar agent={node.agent} size="sm" bare="muted" />
					</span>
					<span
						class="col-start-1 row-start-1 icon-[lucide--chevron-right] size-4 rotate-90 opacity-0 reveal:opacity-100"
					></span>
				</button>
				<div class="min-w-0 flex-1 pr-1 leading-6">
					<Markdown text={step.text} pictures={pictures?.(node.id)} />
				</div>
				{@render copy(step.text)}
			</div>
		{/if}
	{:else if step.kind === 'tool'}
		<div class="flex min-h-8 items-start gap-1 px-1 py-1 text-sm leading-6 text-muted">
			<span class="grid size-6 shrink-0 place-items-center">
				{#if step.running}
					<Spinner />
				{:else}
					<span
						class={[step.failed ? 'icon-[lucide--circle-x] text-danger' : step.icon, 'size-3.5']}
					></span>
				{/if}
			</span>
			<ToolTitle parts={step.title} class="flex-1 pr-1" />
		</div>
	{:else if step.kind === 'question'}
		{@const key = `question:${node.id}:${step.id}`}
		{#if step.open}
			<!-- the agent waits for it: open where it was asked, to be answered right here -->
			<div class="my-1 ml-8">
				<QuestionCard
					questions={step.questions}
					answers={step.answers}
					open={!!onanswer}
					delivery={step.delivery}
					blocking={step.blocking}
					onanswer={(answers) => onanswer?.(node.id, step.id, answers)}
				/>
			</div>
		{:else}
			<!-- answered, or gone on without: what was asked, and under it what was said -->
			{@const shut = folded(key, true)}
			<div class="group item min-h-8 pr-1">
				<RowLabel
					title={step.questions.map((question) => question.question).join(' ')}
					fold={{ folded: shut, count: 0, toggle: () => fold(key, true) }}
					wrap={shut ? false : 'clamp'}
					class="py-1 pr-1 text-left leading-6"
				>
					{#snippet icon()}<span class="icon-[lucide--message-circle-question] size-3.5"
						></span>{/snippet}
				</RowLabel>
			</div>
			{#if !shut}
				<div class="my-1 ml-8">
					<QuestionCard
						questions={step.questions}
						answers={step.answers}
						open={false}
						onanswer={() => {}}
					/>
				</div>
			{/if}
		{/if}
	{:else if step.kind === 'subagent'}
		<div class="flex min-h-8 items-start gap-1 px-1 py-1 text-sm leading-6 text-muted">
			<span class="grid size-6 shrink-0 place-items-center">
				{#if step.running}
					<Spinner />
				{:else}
					<span class="icon-[lucide--bot] size-3.5"></span>
				{/if}
			</span>
			<span class="min-w-0 flex-1 truncate pr-1">{step.title}</span>
		</div>
	{:else}
		<div class="flex min-h-8 items-start gap-1 px-1 py-1 text-sm leading-6 text-danger">
			<span class="grid size-6 shrink-0 place-items-center">
				<span class="icon-[lucide--circle-x] size-3.5"></span>
			</span>
			<span class="min-w-0 flex-1 pr-1 break-words">{step.error}</span>
		</div>
	{/if}
{/snippet}

<!-- a workspace, and its work under it: the root, or a branch -->
<!-- a workspace: its row, and under it the agents working in its worktree -->
{#snippet space(space: OutlineWorkspace, root = false)}
	{@const key = `workspace:${space.id}`}
	<!-- a click folds it, as every row; one started from here can be gone to, from its end -->
	<div class="group item min-h-8 pr-1 font-medium">
		<RowLabel
			title={space.title}
			fold={{ folded: folded(key), count: space.agents.length, toggle: () => fold(key) }}
			wrap="clamp"
			class="py-1 pr-1 text-left leading-6 text-ink!"
		>
			{#snippet icon()}<RepoIcon id={space.repoId} name={space.repository} small />{/snippet}
			{#if folded(key)}
				<span class="ml-auto">{@render sign(spaceMarkOf(space))}</span>
			{/if}
		</RowLabel>
		{#if !root && href}
			<span class="shrink-0 self-start pt-1 opacity-0 reveal:opacity-100">
				<Button
					variant="ghost"
					size="sm"
					icon="icon-[lucide--arrow-up-right]"
					label="Open {space.title}"
					href={href(space.id)}
				/>
			</span>
		{/if}
	</div>
	{#if !folded(key)}
		<ol class="tree-indent mt-px flex flex-col gap-px">
			{#each space.agents as agent (agent.id)}
				<li>{@render branch(agent)}</li>
			{/each}
		</ol>
	{/if}
{/snippet}

<!-- an agent: its row, and under it its turns -->
{#snippet branch(node: OutlineNode)}
	{@const key = `agent:${node.id}`}
	<div class="group item min-h-8 pr-1">
		<RowLabel
			title={node.name}
			fold={{ folded: folded(key), count: node.turns.length, toggle: () => fold(key) }}
			wrap="clamp"
			class="py-1 pr-1 text-left leading-6"
		>
			{#snippet icon()}<AgentAvatar agent={node.agent} size="sm" bare />{/snippet}
			{#if folded(key)}
				<span class="ml-auto">{@render sign(branchMarkOf(node))}</span>
			{/if}
		</RowLabel>
	</div>
	{#if !folded(key)}
		<div class="tree-indent mt-px">{@render work(node)}</div>
	{/if}
{/snippet}

<div class="scroller min-h-0 flex-1 overflow-y-auto">
	<div class="mx-auto w-full max-w-3xl px-5 py-4">
		{@render space(node, true)}
	</div>
</div>
