<script lang="ts">
	import Button from '@geordi/ui/Button.svelte';
	import Disclosure from '@geordi/ui/Disclosure.svelte';
	import Notice from '#lib/ui/Notice.svelte';
	import Spinner from '@geordi/ui/Spinner.svelte';
	import StatusIcon from '@geordi/ui/StatusIcon.svelte';
	import {
		BUILTIN_CHECKS,
		type CheckState,
		type WorkflowCheck,
		type WorkflowStep
	} from '@geordi/protocol';
	import { resultKey, type Workflow } from '#lib/workflow.ts';

	/**
	 * A workspace's workflow (FDR-022): a lean list of its steps and where it has got. A step
	 * opens, on a click, to show its prompt and its checks, and how the current step's went.
	 * Before it is started, the repository's steps and a way to start them.
	 */
	let {
		steps,
		workflow,
		states,
		hasOutput,
		onstart,
		onnext,
		oncheck,
		onstop,
		onauto,
		onapprove,
		onopen,
		problem = null,
		working = false
	}: {
		/** The workflow's steps: the workspace's copy once started, otherwise the repository's. */
		steps: WorkflowStep[];
		/** How far the workspace has got; `null` before it is started. */
		workflow: Workflow | null;
		/** How each of the current step's checks stands. */
		states: CheckState[];
		/** Whether a command's terminal is there to be looked at. */
		hasOutput: (step: number, check: number) => boolean;
		/** Starts the workflow (over), in auto mode. */
		onstart: () => Promise<unknown>;
		onnext: (overruled: boolean) => Promise<unknown>;
		oncheck: () => Promise<unknown>;
		onstop: () => Promise<unknown>;
		/** Turns auto mode on or off: moving on, and sending failures back, by itself. */
		onauto: (on: boolean) => Promise<unknown>;
		/** A person approves the current step: its human gate (an `approved` check). */
		onapprove: () => Promise<unknown>;
		/** Brings a command's terminal to the front. */
		onopen: (step: number, check: number) => void;
		/** What went wrong with the last thing asked. */
		problem?: string | null;
		/** Whether the agent is at work: the current step's row says so with the spinner. */
		working?: boolean;
	} = $props();

	const current = $derived(workflow?.step ?? -1);
	const done = $derived(!!workflow && workflow.step >= workflow.steps.length);
	const runs = $derived(steps[current]?.checks.some((check) => 'run' in check) ?? false);
	const passed = $derived(states.every((state) => state === 'passed'));
	const checking = $derived(states.includes('running'));
	const last = $derived(current === steps.length - 1);
	/** Ten steps or more: two-digit badges need a wider slot, the same for every row so titles line up. */
	const wide = $derived(steps.length >= 10);

	/** What is being asked now: the buttons wait for it. */
	let pending = $state<string | null>(null);
	async function act(what: string, action: () => Promise<unknown>) {
		pending = what;
		try {
			await action();
		} finally {
			pending = null;
		}
	}

	/** How a check stands, as a passive icon; one that runs is a `Ring`, with its light. */
	const marks: Record<
		Exclude<CheckState, 'running'>,
		{ icon: string; tone: 'ok' | 'danger' | 'neutral'; label: string }
	> = {
		passed: { icon: 'icon-[lucide--circle-check]', tone: 'ok', label: 'Passed' },
		failed: { icon: 'icon-[lucide--circle-x]', tone: 'danger', label: 'Failed' },
		waiting: { icon: 'icon-[lucide--hourglass]', tone: 'neutral', label: 'Waiting' },
		unknown: { icon: 'icon-[lucide--circle-dashed]', tone: 'neutral', label: 'Not checked yet' }
	};

	const checkName = (check: WorkflowCheck) =>
		'builtin' in check ? BUILTIN_CHECKS[check.builtin] : (check.name ?? check.run);
	/** A command without a name of its own is shown as what it is: code. */
	const isCode = (check: WorkflowCheck) => 'run' in check && !check.name;

	/** How a step stands at a glance: as its worst check. */
	function overall(states: CheckState[]): CheckState | null {
		if (!states.length) return null;
		for (const state of ['failed', 'running', 'waiting', 'unknown'] as const)
			if (states.includes(state)) return state;
		return 'passed';
	}

	/** The steps opened to show their prompt and checks. */
	let opened = $state<number[]>([]);
	const toggle = (index: number) =>
		(opened = opened.includes(index)
			? opened.filter((other) => other !== index)
			: [...opened, index]);
</script>

<!-- how a check stands: one that runs turns, as running checks do in the ribbon -->
{#snippet mark(state: CheckState)}
	{#if state === 'running'}
		<StatusIcon tone="accent" label="Running">
			<span class="icon-[lucide--circle-dashed] size-4 motion-safe:animate-checks-spin"></span>
		</StatusIcon>
	{:else}
		<StatusIcon tone={marks[state].tone} label={marks[state].label}>
			<span class={['size-4', marks[state].icon]}></span>
		</StatusIcon>
	{/if}
{/snippet}

{#snippet checkRow(check: WorkflowCheck, step: number, index: number)}
	<!-- the current step's checks as they stand; those of a step left behind as they stood then -->
	{@const state = step === current ? states[index] : (workflow?.outcomes[step]?.[index] ?? null)}
	{@const output = state === 'failed' ? workflow?.results[resultKey(step, index)]?.output : null}
	{@const terminal = 'run' in check && hasOutput(step, index)}
	{#snippet name()}
		{#if state}{@render mark(state)}{:else}
			<span aria-hidden="true" class="grid size-6 shrink-0 place-items-center text-muted">
				<span class="icon-[lucide--circle] size-4"></span>
			</span>
		{/if}
		<span
			title={'run' in check ? check.run : undefined}
			class={[
				'min-w-0 flex-1 wrap-anywhere',
				isCode(check) ? 'code-dense' : 'text-sm',
				state ? 'text-ink' : 'text-muted'
			]}
		>
			{checkName(check)}
		</span>
	{/snippet}
	<li class="flex items-start gap-1">
		<div class="min-w-0 flex-1">
			{#if output}
				<Disclosure summaryClass="cursor-pointer py-1 pr-1 hover:bg-hover">
					{#snippet heading()}{@render name()}{/snippet}
					<pre
						class="scroller mt-1 mb-2 ml-8 max-h-60 rounded-control bg-sunken px-3 py-2 code-dense whitespace-pre-wrap text-prose">{output}</pre>
				</Disclosure>
			{:else}
				<div class="flex items-center gap-2 py-1 pr-1">{@render name()}</div>
			{/if}
		</div>
		{#if terminal}
			<Button
				variant="ghost"
				size="sm"
				icon="icon-[lucide--square-terminal]"
				label="Show the output of {checkName(check)}"
				title="Show its output"
				onclick={() => onopen(step, index)}
			/>
		{/if}
	</li>
{/snippet}

<section class="flex min-h-0 flex-1 flex-col" aria-label="Workflow">
	<header class="flex h-11 items-center gap-2 pr-2 pl-3.5 text-sm text-muted">
		<span class="icon-[lucide--list-checks] size-4 shrink-0"></span>
		<span class="min-w-0 flex-1 truncate">
			{#if !workflow}
				{steps.length} {steps.length === 1 ? 'step' : 'steps'}
			{:else if done}
				Done
			{:else}
				Step {current + 1} of {steps.length}
			{/if}
		</span>
		<div class="tools">
			{#if !workflow}
				<!-- a workflow runs by itself: it is started in auto mode -->
				<Button
					variant="primary"
					size="sm"
					icon="icon-[lucide--fast-forward]"
					label="Start the workflow: it goes on by itself once each step's checks pass"
					busy={pending === 'start'}
					onclick={() => act('start', onstart)}
				/>
			{:else if done}
				<Button
					variant="ghost"
					size="sm"
					icon="icon-[lucide--rotate-ccw]"
					label="Start over"
					busy={pending === 'start'}
					onclick={() => act('start', onstart)}
				/>
			{:else}
				<!-- auto mode, paused (to hold the agent at a step) and resumed: also after it gave up -->
				<Button
					variant="ghost"
					size="sm"
					icon={workflow.auto ? 'icon-[lucide--pause]' : 'icon-[lucide--fast-forward]'}
					label={workflow.auto
						? 'Pause: stay at this step instead of going on by itself'
						: 'Go on by itself once the checks pass'}
					busy={pending === 'auto'}
					onclick={() => act('auto', () => onauto(!workflow.auto))}
				/>
				<Button
					variant="ghost"
					size="sm"
					icon="icon-[lucide--circle-stop]"
					label="Stop the workflow"
					busy={pending === 'stop'}
					onclick={() => act('stop', onstop)}
				/>
				{#if runs}
					<Button
						variant="ghost"
						size="sm"
						icon="icon-[lucide--refresh-cw]"
						label="Run the checks again"
						busy={pending === 'check'}
						working={checking}
						disabled={checking}
						onclick={() => act('check', oncheck)}
					/>
				{/if}
				<!-- once every check passed, going on is what there is to do: it says so in green -->
				<Button
					variant={passed ? 'primary' : 'ghost'}
					tone="ok"
					size="sm"
					icon={last ? 'icon-[lucide--flag]' : 'icon-[lucide--arrow-right]'}
					label={(last ? 'Finish' : 'Next step') +
						(passed ? '' : ': not every check passed, go on all the same')}
					busy={pending === 'next'}
					onclick={() => act('next', () => onnext(!passed))}
				/>
			{/if}
		</div>
	</header>

	<div class="scroller px-2 pb-2">
		{#if problem}<div class="px-1.5 pb-2"><Notice>{problem}</Notice></div>{/if}
		{#if workflow?.stuck && workflow.stuck.step === current}
			<div class="px-1.5 pb-2">
				<Notice>
					“{steps[current].title}” needs you: {workflow.stuck.reason} Write to the agent to have it try
					again, or approve the step to go on.
				</Notice>
			</div>
		{:else if workflow?.autoStopped && !workflow.auto && !done}
			<div class="px-1.5 pb-2"><Notice>Auto mode is off: {workflow.autoStopped}</Notice></div>
		{/if}
		<ol class="space-y-px">
			{#each steps as step, index (index)}
				{@const isDone = !!workflow && index < current}
				{@const isCurrent = index === current}
				{@const overruled = workflow?.overruled.includes(index)}
				{@const open = opened.includes(index)}
				{@const summary = isCurrent ? overall(states) : null}
				<!-- a human gate waiting for the person: approving it is right there, in its row -->
				<!-- a step that waits for the person: an approval, or one auto mode got stuck on -->
				{@const gate =
					isCurrent &&
					((step.checks.some((check) => 'builtin' in check && check.builtin === 'approved') &&
						!workflow?.approved.includes(index)) ||
						workflow?.stuck?.step === index)}
				<li class="relative">
					<button
						type="button"
						aria-expanded={open}
						onclick={() => toggle(index)}
						class={['item h-8 w-full px-2 text-left', isCurrent && 'item-active']}
					>
						<!-- each step’s badge, a filled circle (a pill for two digits): green and ticked once done
						     (grey if passed over failing checks), gold for the current step, soft for those ahead -->
						<span
							role="img"
							aria-label={isDone
								? overruled
									? 'Passed over failing checks'
									: 'Done'
								: `Step ${index + 1}`}
							title={isDone && overruled ? 'Passed over failing checks' : undefined}
							class={['grid h-6 shrink-0 place-items-center', wide ? 'w-8' : 'w-6']}
						>
							<span
								class={[
									'grid h-5 min-w-5 place-items-center rounded-full text-sm leading-none font-semibold tabular-nums',
									!isDone && index >= 9 && 'px-1.5',
									isDone && !overruled
										? 'tone-ok'
										: isCurrent
											? 'bg-accent text-on-accent'
											: 'bg-hover text-muted'
								]}
							>
								{#if isDone}
									<span class="icon-[lucide--check] size-3.5"></span>
								{:else}
									{index + 1}
								{/if}
							</span>
						</span>
						<span
							class={[
								'min-w-0 flex-1 truncate',
								// room for the Approve dot that lies over the row's end
								gate && 'pr-8',
								isCurrent ? 'font-semibold text-ink' : isDone ? 'text-muted' : 'text-ink'
							]}
						>
							{step.title}
						</span>
						<!-- the agent at work on the step: the Braille spinner, as everywhere an agent works -->
						{#if isCurrent && working}
							<span class="grid size-6 shrink-0 place-items-center text-muted">
								<Spinner label="The agent is at work on this step" />
							</span>
						{:else if summary && !gate}{@render mark(summary)}{/if}
						<span
							aria-hidden="true"
							class={[
								'icon-[lucide--chevron-right] size-4 shrink-0 text-muted',
								open && 'rotate-90'
							]}
						></span>
					</button>
					{#if gate}
						<!-- an action waiting for the person: a gold dot, worded on hover or focus (as Answer is) -->
						<button
							type="button"
							title="Let the workflow go on past this step"
							disabled={pending === 'approve'}
							onclick={() => act('approve', onapprove)}
							class="absolute top-1 right-8 indicator-action tone-accent hover:bg-current/20"
						>
							<span class="icon-[lucide--check] size-4 shrink-0"></span>Approve
						</button>
					{/if}
					{#if open}
						<div class={['space-y-2 pt-1 pr-1 pb-3', wide ? 'pl-12' : 'pl-10']}>
							<!-- what the agent is asked, and what the person is told (never sent to the agent) -->
							{#if step.prompt}
								<p class="text-sm whitespace-pre-wrap text-muted">{step.prompt}</p>
							{/if}
							{#if step.message}
								<!-- laid out as a check row: same icon slot, size and indentation -->
								<p class="flex items-start gap-2 py-1 pr-1 text-sm whitespace-pre-wrap text-muted">
									<span
										class="grid size-6 shrink-0 place-items-center"
										title="For you, not the agent"
									>
										<span class="icon-[lucide--user] size-4"></span>
									</span>
									<span class="min-w-0 flex-1 leading-6 wrap-anywhere">{step.message}</span>
								</p>
							{/if}
							{#if step.checks.length}
								<ul>
									{#each step.checks as check, at (at)}{@render checkRow(check, index, at)}{/each}
								</ul>
							{/if}
						</div>
					{/if}
				</li>
			{/each}
		</ol>
	</div>
</section>
