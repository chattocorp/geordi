<script lang="ts">
	import { untrack } from 'svelte';
	import { persisted } from '@geordi/ui/persisted';
	import AgentAvatar from '@geordi/ui/AgentAvatar.svelte';
	import Spinner from '@geordi/ui/Spinner.svelte';
	import StatusIcon from '@geordi/ui/StatusIcon.svelte';
	import Markdown from '#lib/components/Markdown.svelte';
	import OutlineRow from '#lib/ui/OutlineRow.svelte';
	import QuestionCard from '#lib/components/QuestionCard.svelte';
	import TurnMedia, { type Shown } from './TurnMedia.svelte';
	import ForeignFiles from './ForeignFiles.svelte';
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
		onanswer,
		onrun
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
		onunqueue?: (id: string, index: number, text: string, images: string[]) => Promise<unknown>;
		/** A person is done with a workspace's turn that began `at`, and those before it. */
		onacknowledge?: (id: string, at: string) => Promise<unknown>;
		/** Answers what a workspace's agent asked (`question`, its ID). */
		onanswer?: (id: string, question: string, answers: string[]) => Promise<unknown>;
		/** Runs a command from an agent's message in a terminal of the page's workspace. */
		onrun?: (command: string) => void;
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
		return (
			text
				.split('\n')
				.filter((line) => {
					if (line.trim().startsWith('```')) return void (code = !code);
					return !code && line.trim();
				})
				.map((line) => line.trim().replace(/^(#+|[-*>]|\d+\.)\s+/, ''))
				.join(' ')
				// a link, or a picture, reads as its words
				.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
				.replace(/[*`]/g, '')
		);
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
		const said = turn.steps.findLast((step) => step.kind === 'text');
		if (turn.error && !said) return { text: turn.error, said: false };
		return { text: (said && plain(said.text)) || 'No reply', said: false };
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

	/**
	 * Commands an agent wrote can be run where it works only: the page's worktree, where
	 * its terminals are. An agent of another workspace's tree wrote them for elsewhere.
	 */
	const runHere = (agent: OutlineNode) =>
		node.agents.some((own) => own.id === agent.id) ? onrun : undefined;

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
	const sentWith = (turn: OutlineTurn): Shown[] => imagesOf(turn.images);
	const imagesOf = (ids: string[] = []): Shown[] =>
		image
			? ids.map((id, index) => ({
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
	function runsOf(entries: Entry[]) {
		const runs: (
			{ start: number; tools: ToolStep[] } | { start: number; step: OutlineStep; tools?: never }
		)[] = [];
		entries.forEach(({ step, index }, at) => {
			const last = runs.at(-1);
			if (step.kind === 'tool' && last && entries[at - 1]?.step.kind === 'tool') {
				if (last.tools) last.tools.push(step);
				else runs[runs.length - 1] = { start: last.start, tools: [last.step as ToolStep, step] };
			} else runs.push({ start: index, step });
		});
		return runs;
	}
	/** What a turn did on the way, counted: its messages, its tool calls, those that failed. */
	function countsOf(said: number, tools: number, failed: number) {
		const counts = [
			said && { text: `${said} ${said === 1 ? 'message' : 'messages'}`, danger: false },
			tools && { text: `${tools} ${tools === 1 ? 'tool call' : 'tool calls'}`, danger: false },
			failed && { text: `${failed} failed`, danger: true }
		].filter((count) => !!count);
		return counts.length ? counts : [{ text: 'What it did', danger: false }];
	}

	/** A step of a turn, with its place in the turn (what it is folded by is kept under). */
	type Entry = { step: OutlineStep; index: number };

	/**
	 * What a turn holds under its line: what the agent did on the way (`work`, one group),
	 * its last words (`final`, where its line is a summary of them), and what waits for the
	 * person in it (`asked`: an open question, never folded away into the group).
	 */
	function partsOf(turn: OutlineTurn, ending: boolean) {
		const finalText = turn.steps.findLastIndex((step) => step.kind === 'text');
		const final = !turn.running && finalText >= 0 ? finalText : -1;
		const entries = turn.steps.map((step, index) => ({ step, index }));
		const asked = entries.filter(({ step }) => step.kind === 'question' && step.open);
		const work = entries.filter(
			({ step, index }) => index !== final && !(step.kind === 'question' && step.open)
		);
		return { work, asked, final: ending ? -1 : final };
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
	<span class="opacity-0 reveal:opacity-100"><MessageCopy {text} /></span>
{/snippet}

<!-- a finished turn is the rule, and says nothing: only what needs someone, or is at work -->
{#snippet status(mark: Mark)}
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

<!-- done with a turn: it goes to the turns before, and so do those before it -->
{#snippet acknowledge(node: OutlineNode, turn: OutlineTurn)}
	{#if onacknowledge && !turn.acknowledged && !turn.running}
		<span class="text-faint hover:text-ink">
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

<!-- what folded rows still say: how what is in them stands, where that says anything -->
{#snippet foldedSign(shut: boolean, mark: Mark)}
	{#if shut && mark !== marks.done}{@render status(mark)}{/if}
{/snippet}

<!-- a workspace: its row, and under it the agents working in its worktree -->
{#snippet space(space: OutlineWorkspace, root = false)}
	{@const key = `workspace:${space.id}`}
	{@const shut = folded(key)}
	<!-- a click folds it, as every row; one started from here can be gone to, from its end -->
	<OutlineRow open={!shut} ontoggle={() => fold(key)} class="font-medium text-ink">
		{#snippet sign()}<RepoIcon id={space.repoId} name={space.repository} small />{/snippet}
		<span class="line-clamp-3">{space.title}</span>
		{#snippet end()}{@render foldedSign(shut, spaceMarkOf(space))}{/snippet}
		{#snippet trailing()}
			{#if !root && href}
				<span class="opacity-0 reveal:opacity-100">
					<Button
						variant="ghost"
						size="sm"
						icon="icon-[lucide--arrow-up-right]"
						label="Open {space.title}"
						href={href(space.id)}
					/>
				</span>
			{/if}
		{/snippet}
		{#snippet nested()}
			<!-- its own agent open; those started beside it folded, until opened -->
			{#each space.agents as agent, index (agent.id)}
				<div>{@render branch(agent, index > 0)}</div>
			{/each}
		{/snippet}
	</OutlineRow>
{/snippet}

<!-- an agent: its row, and under it its turns -->
{#snippet branch(node: OutlineNode, beside = false)}
	{@const key = `agent:${node.id}`}
	{@const shut = folded(key, beside)}
	<OutlineRow open={!shut} ontoggle={() => fold(key, beside)} class="text-muted">
		{#snippet sign()}<AgentAvatar agent={node.agent} size="sm" bare />{/snippet}
		<span class="line-clamp-3">{node.name}</span>
		{#snippet end()}{@render foldedSign(shut, branchMarkOf(node))}{/snippet}
		{#snippet nested()}{@render work(node)}{/snippet}
	</OutlineRow>
{/snippet}

<!-- a workspace's turns: those a person is not done with yet, and above them, folded into
     one row, those they are; then what waits to be sent, and the row to say more in -->
{#snippet work(node: OutlineNode)}
	{@const previous = node.turns.filter((turn) => turn.acknowledged)}
	{@const current = node.turns.filter((turn) => !turn.acknowledged)}
	{@const key = `previous:${node.id}`}
	{@const shut = folded(key, true)}
	{#if previous.length}
		<OutlineRow open={!shut} ontoggle={() => fold(key, true)} class="text-muted">
			{#snippet sign()}<span class="icon-[lucide--history] size-3.5 text-muted"></span>{/snippet}
			Previous turns <span class="pl-1 text-faint tabular-nums">{previous.length}</span>
			<!-- folded, it says only what still goes on in there: old turns' states are past -->
			{#snippet end()}{@render foldedSign(shut, previousMarkOf(previous))}{/snippet}
			{#snippet nested()}
				{#each previous as turn (turn.at)}
					{@render step(node, turn, false)}
				{/each}
			{/snippet}
		</OutlineRow>
	{/if}
	{#each current as turn (turn.at)}
		{@render step(node, turn, turn === node.turns.at(-1))}
	{/each}
	<!-- what waits for the agent to finish its turn: sent, in this order, once it has -->
	{#each node.queued as message, index (index)}
		<div title="Sent when the turn is over">
			<OutlineRow class="text-faint">
				{#snippet sign()}<span class="icon-[lucide--clock] size-3.5 text-faint"></span>{/snippet}
				<span class="line-clamp-3">{plain(message)}</span>
				{#snippet trailing()}
					<TurnMedia media={imagesOf(node.queuedImages[index])} />
					{#if onunqueue}
						<span class="opacity-0 reveal:opacity-100">
							<Button
								variant="ghost"
								size="sm"
								icon="icon-[lucide--trash-2]"
								label="Take it back"
								onclick={() => onunqueue(node.id, index, message, node.queuedImages[index] ?? [])}
							/>
						</span>
					{/if}
				{/snippet}
			</OutlineRow>
		</div>
	{/each}
	{#if onsay}
		<OutlineNext {node} onsay={(text, images) => onsay(node.id, text, images)} />
	{/if}
{/snippet}

<!-- one turn, as a conversation goes: the message that began it, then the agent's line for
     it, with what it did folded under that -->
{#snippet step(node: OutlineNode, turn: OutlineTurn, latest: boolean)}
	<!-- a little apart from the turn before: a message and its answer read as one -->
	<div class="flex flex-col gap-px not-first:mt-2">
		{#if turn.message !== null}
			<OutlineRow class="text-muted">
				{#snippet sign()}<span class="icon-[lucide--message-square] size-3.5 text-muted"
					></span>{/snippet}
				<span class={latest ? '' : 'line-clamp-3'}>
					{(turn.senderName ? `${turn.senderName}: ` : '') + plain(turn.message)}
				</span>
				{#snippet trailing()}
					<TurnMedia media={sentWith(turn)} />
					{@render copy(turn.message ?? '')}
				{/snippet}
			</OutlineRow>
		{/if}
		{@render response(node, turn)}
	</div>
{/snippet}

<!-- what the agent did in a turn: a line it summed it up in, and under it all it did on
     the way (its messages, its tools) and the workspaces it started -->
{#snippet response(node: OutlineNode, turn: OutlineTurn)}
	{@const key = `summary:${node.id}:${turn.at}`}
	{@const line = lineOf(turn, node.asking)}
	{@const finalText = turn.steps.findLastIndex((step) => step.kind === 'text')}
	<!-- where the agent summed up nothing, its last words stand for the turn: whole, as
	     written, and not again under it -->
	{@const ending =
		!turn.summary && !turn.running && finalText >= 0
			? (turn.steps[finalText] as { kind: 'text'; text: string }).text
			: null}
	{@const parts = partsOf(turn, ending !== null)}
	{@const inside =
		(parts.work.length ? 1 : 0) +
		parts.asked.length +
		(parts.final >= 0 ? 1 : 0) +
		turn.children.length}
	<!-- the line is what is read: what is under it stays folded until opened, unless the
	     agent is asking something there now -->
	{@const closed = !parts.asked.length}
	{@const shut = folded(key, closed)}
	{@const mark = shut ? foldedMarkOf(node, turn) : markOf(node, turn)}
	<OutlineRow
		open={!shut}
		ontoggle={inside ? () => fold(key, closed) : undefined}
		toggles={ending === null ? 'row' : 'sign'}
		label={ending === null
			? undefined
			: shut
				? 'Show what the agent did'
				: 'Hide what the agent did'}
		class={ending !== null ? '' : line.said ? 'text-ink' : 'text-muted'}
	>
		{#snippet sign()}{@render status(mark)}{/snippet}
		{#if ending !== null}
			<Markdown text={ending} pictures={pictures?.(node.id)} onrun={runHere(node)} />
		{:else}
			<span class="line-clamp-3">{line.text}</span>
		{/if}
		{#snippet trailing()}
			<!-- what it showed, at the end of its line: seen without unfolding anything -->
			{#if ending === null}<TurnMedia media={mediaOf(node, turn)} />{:else}{@render copy(
					ending
				)}{/if}
			{@render acknowledge(node, turn)}
		{/snippet}
		<!-- under it: what it did on the way, as one group; then its last words, whole; then
		     what it asks, and the workspaces it started -->
		{#snippet nested()}
			{#if parts.work.length}<div>{@render onTheWay(node, turn, parts.work)}</div>{/if}
			{#if parts.final >= 0}
				<div>{@render stepRow(node, turn, turn.steps[parts.final], parts.final, true)}</div>
			{/if}
			{#each parts.asked as { step, index } (index)}
				<div>{@render stepRow(node, turn, step, index, false)}</div>
			{/each}
			{#each turn.children as child (child.id)}
				<!-- another worktree: what the page's workspace changed is not this one's -->
				<div><ForeignFiles workspaceId={child.id}>{@render space(child)}</ForeignFiles></div>
			{/each}
		{/snippet}
	</OutlineRow>
{/snippet}

<!-- what the agent did on the way through a turn, as one row that unfolds to it: its
     messages, its tools (one after another, grouped again), whatever else happened -->
{#snippet onTheWay(node: OutlineNode, turn: OutlineTurn, entries: Entry[])}
	{@const key = `work:${node.id}:${turn.at}`}
	{@const shut = folded(key, true)}
	{@const said = entries.filter(({ step }) => step.kind === 'text').length}
	{@const tools = entries.filter(({ step }) => step.kind === 'tool')}
	{@const failed = tools.filter(({ step }) => step.kind === 'tool' && step.failed).length}
	<OutlineRow open={!shut} ontoggle={() => fold(key, true)} class="text-muted">
		{#snippet sign()}
			{#if turn.running}<Spinner />{:else}<span class="icon-[lucide--list] size-3.5 text-muted"
				></span>{/if}
		{/snippet}
		{#each countsOf(said, tools.length, failed) as count, index (count.text)}{index
				? ', '
				: ''}<span class={count.danger ? 'text-danger' : ''}>{count.text}</span>{/each}
		{#snippet nested()}
			{#each runsOf(entries) as run (run.start)}
				{#if run.tools}
					<div>{@render toolRun(node, turn, run.start, run.tools)}</div>
				{:else}
					<div>{@render stepRow(node, turn, run.step, run.start, false)}</div>
				{/if}
			{/each}
		{/snippet}
	</OutlineRow>
{/snippet}

<!-- tool calls one after another: one row of their icons, stacked, which unfolds to them -->
{#snippet toolRun(node: OutlineNode, turn: OutlineTurn, start: number, tools: ToolStep[])}
	{@const key = `tools:${node.id}:${turn.at}:${start}`}
	{@const shut = folded(key, true)}
	<OutlineRow
		open={!shut}
		ontoggle={() => fold(key, true)}
		label={`${tools.length} tool calls`}
		class="flex flex-wrap items-center gap-y-1 pe-1.5 text-muted"
	>
		{#snippet sign()}<span class="icon-[lucide--wrench] size-3.5 text-muted"></span>{/snippet}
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
		{#snippet nested()}
			{#each tools as tool, index (start + index)}
				<div>{@render stepRow(node, turn, tool, start + index, false)}</div>
			{/each}
		{/snippet}
	</OutlineRow>
{/snippet}

<!-- one thing the agent did: a message (folded to three lines, or whole), a tool call, a
     question, something said to it while it worked, a subagent, an error -->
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
		{@const whole = foldable(step.text)}
		<!-- folded to three plain lines, or whole and selectable (its sign folds it then); a
		     short plain line is the same either way, and does not fold -->
		<OutlineRow
			open={!shut}
			ontoggle={whole ? () => fold(key, !open) : undefined}
			toggles={shut ? 'row' : 'sign'}
			label={shut ? undefined : 'Fold this message'}
			class="text-prose"
		>
			{#snippet sign()}<AgentAvatar agent={node.agent} size="sm" bare="muted" />{/snippet}
			{#if !whole}
				{step.text.trim()}
			{:else if shut}
				<span class="line-clamp-3">{plain(step.text)}</span>
			{:else}
				<Markdown text={step.text} pictures={pictures?.(node.id)} onrun={runHere(node)} />
			{/if}
			{#snippet trailing()}{@render copy(step.text)}{/snippet}
		</OutlineRow>
	{:else if step.kind === 'tool'}
		<OutlineRow class="text-muted">
			{#snippet sign()}
				{#if step.running}
					<Spinner />
				{:else}
					<span
						class={[step.failed ? 'icon-[lucide--circle-x] text-danger' : step.icon, 'size-3.5']}
					></span>
				{/if}
			{/snippet}
			<ToolTitle parts={step.title} class="block" />
		</OutlineRow>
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
			<OutlineRow open={!shut} ontoggle={() => fold(key, true)} class="text-muted">
				{#snippet sign()}<span class="icon-[lucide--message-circle-question] size-3.5 text-muted"
					></span>{/snippet}
				<span class={shut ? 'line-clamp-1' : 'line-clamp-3'}>
					{step.questions.map((question) => question.question).join(' ')}
				</span>
				{#snippet nested()}
					<div class="my-1 ml-8">
						<QuestionCard
							questions={step.questions}
							answers={step.answers}
							open={false}
							delivery={step.delivery}
							onanswer={() => {}}
						/>
					</div>
				{/snippet}
			</OutlineRow>
		{/if}
	{:else if step.kind === 'message'}
		<!-- said to the agent while it worked: it steered the turn from here -->
		<OutlineRow class="text-muted">
			{#snippet sign()}<span class="icon-[lucide--message-square] size-3.5 text-muted"
				></span>{/snippet}
			<span class="line-clamp-3">
				{(step.senderName ? `${step.senderName}: ` : '') + plain(step.text)}
			</span>
			{#snippet trailing()}
				<TurnMedia media={imagesOf(step.images)} />
				{@render copy(step.text)}
			{/snippet}
		</OutlineRow>
	{:else if step.kind === 'subagent'}
		<OutlineRow class="text-muted">
			{#snippet sign()}
				{#if step.running}<Spinner />{:else}<span class="icon-[lucide--bot] size-3.5"></span>{/if}
			{/snippet}
			<span class="line-clamp-1">{step.title}</span>
		</OutlineRow>
	{:else}
		<OutlineRow class="text-danger">
			{#snippet sign()}<span class="icon-[lucide--circle-x] size-3.5 text-danger"></span>{/snippet}
			{step.error}
		</OutlineRow>
	{/if}
{/snippet}

<div class="scroller min-h-0 flex-1 overflow-y-auto">
	<div class="mx-auto flex w-full max-w-3xl flex-col gap-px px-5 py-4">
		{@render space(node, true)}
	</div>
</div>
