<script lang="ts">
	import { tick } from 'svelte';
	import { watchScrollEdges } from '#lib/ui/scroll-edges.ts';
	import { questionLabel } from '#lib/question-label.ts';
	import type { Question } from '@geordi/protocol';
	import Badge from '@geordi/ui/Badge.svelte';
	import Button from '@geordi/ui/Button.svelte';

	/**
	 * Something the agent asks the person: each question with the
	 * answers it offers, any of which can be given, or one in the person's own words. Once
	 * it is answered (or the agent has gone on without), it only says what was said.
	 */
	let {
		questions,
		answers,
		open,
		delivery,
		blocking = true,
		onreveal,
		onanswer
	}: {
		questions: Question[];
		/** What was answered, one per question; `null` if nothing was. */
		answers: string[] | null;
		/** Whether the person can still submit an answer. */
		open: boolean;
		blocking?: boolean;
		delivery?: 'pending' | 'unconfirmed';
		onreveal?: () => void;
		onanswer: (answers: string[]) => unknown;
	} = $props();

	/** Which of each question's options are chosen, and what is said instead of them. */
	let chosen = $state<string[][]>([]);
	let own = $state<string[]>([]);
	let sending = $state(false);
	let step = $state(0);
	let body: HTMLDivElement;

	const given = $derived(questions.map((_, i) => own[i]?.trim() || (chosen[i] ?? []).join('\n')));

	const paged = $derived(open && questions.length > 1);
	const last = $derived(step === questions.length - 1);
	const canContinue = $derived(
		last
			? questions.every((q, i) => q.optional || given[i]) && (blocking || given.some(Boolean))
			: questions[step]?.optional || given[step]
	);

	async function goTo(index: number) {
		step = index;
		await tick();
		body.scrollTop = 0;
		const first = body.closest('form')?.querySelector<HTMLElement>('button, input');
		first?.focus({ preventScroll: true });
		first?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
	}

	function choose(i: number, label: string, several: boolean) {
		const now = chosen[i] ?? [];
		own[i] = '';
		chosen[i] = !several
			? [label]
			: now.includes(label)
				? now.filter((other) => other !== label)
				: [...now, label];
	}

	async function answer(event: SubmitEvent) {
		event.preventDefault();
		if (!canContinue || sending) return;
		if (!last) return goTo(step + 1);
		sending = true;
		try {
			await onanswer(given);
		} finally {
			sending = false;
		}
	}
</script>

{#snippet writtenAnswer(i: number)}
	<input
		class="w-full min-w-0 input py-1 text-sm"
		placeholder={questions[i].options.length ? 'Or say it in your own words' : 'Your answer'}
		aria-label="Your own answer to: {questions[i].question}"
		bind:value={own[i]}
		oninput={() => (chosen[i] = [])}
	/>
{/snippet}

{#snippet advance()}
	<Button type="submit" variant="primary" size="sm" disabled={!canContinue} busy={sending}>
		{last ? 'Answer' : 'Next'}
	</Button>
{/snippet}

<form
	class={['card', open ? 'flex flex-col' : 'p-3', open && (paged ? 'min-h-36' : 'min-h-20')]}
	onsubmit={answer}
	{@attach (form) => {
		if (!onreveal) return;
		const done = onreveal;
		let frame = requestAnimationFrame(reveal);
		function reveal() {
			// A question link can also open a conversation tab. Wait until it is visible.
			if (!form.checkVisibility({ visibilityProperty: true })) {
				frame = requestAnimationFrame(reveal);
				return;
			}
			form.querySelector<HTMLElement>('button, input, textarea')?.focus({ preventScroll: true });
			form.scrollIntoView({ block: 'start' });
			done();
		}
		return () => cancelAnimationFrame(frame);
	}}
>
	<div
		bind:this={body}
		class={open ? 'min-h-0 overflow-y-auto scroll-fade px-3 pt-3 pb-1' : 'space-y-3'}
		{@attach open ? watchScrollEdges : undefined}
	>
		{#if open}<div aria-hidden="true"></div>{/if}
		{#each questions as question, i (i)}
			<!-- Once closed, an optional question nobody answered (a note, say) has nothing to show. -->
			{#if open ? i === step : answers?.[i] || !question.optional}
				<fieldset class="min-w-0 space-y-1.5">
					<legend class="space-y-0.5">
						{#if question.header}<span class="block label">{question.header}</span>{/if}
						<span class="block text-sm font-medium text-ink">{question.question}</span>
					</legend>
					{#if open}
						{#if question.options.length}
							<div class="-mx-2">
								{#each question.options as option (option.label)}
									{@const picked = (chosen[i] ?? []).includes(option.label)}
									{@const label = questionLabel(option.label)}
									<button
										type="button"
										class={[
											'item w-full items-start gap-2 px-2 py-1 text-left',
											picked && 'item-picked'
										]}
										aria-pressed={picked}
										onclick={() => choose(i, option.label, question.multiSelect)}
									>
										<span
											class={[
												'mt-1 size-4 shrink-0',
												question.multiSelect
													? picked
														? 'icon-[lucide--square-check] text-accent'
														: 'icon-[lucide--square]'
													: picked
														? 'icon-[lucide--circle-check] text-accent'
														: 'icon-[lucide--circle]'
											]}
										></span>
										<span class="min-w-0 flex-1">
											<span class="flex flex-wrap items-center gap-2 text-ink">
												{label}
												{#if label !== option.label}<Badge>Recommended</Badge>{/if}
											</span>
											{#if option.description && option.description !== option.label}
												<span class="block text-xs text-muted">{option.description}</span>
											{/if}
										</span>
									</button>
								{/each}
							</div>
						{/if}
					{:else}
						<p class="flex items-start gap-2 text-sm text-muted">
							{#if answers?.[i]}
								<span class="mt-1 icon-[lucide--corner-down-right] size-4 shrink-0"></span>
								<span class="whitespace-pre-line text-ink">{answers[i]}</span>
							{:else}
								Not answered
							{/if}
						</p>
					{/if}
				</fieldset>
			{/if}
		{/each}
		{#if open}<div aria-hidden="true"></div>{/if}
	</div>
	{#if paged}
		<div class="shrink-0 space-y-1 px-3 pt-1 pb-2">
			{@render writtenAnswer(step)}
			<div class="flex items-center gap-2">
				<span class="mr-auto label">Question {step + 1} of {questions.length}</span>
				{#if step > 0}
					<Button variant="ghost" size="sm" disabled={sending} onclick={() => goTo(step - 1)}>
						Back
					</Button>
				{/if}
				{@render advance()}
			</div>
		</div>
	{:else if open}
		<div class="flex shrink-0 items-center gap-2 px-3 pt-1 pb-3">
			{@render writtenAnswer(0)}
			{@render advance()}
		</div>
	{/if}
	{#if delivery}
		<p role="status" class="mt-3 text-xs text-muted">
			{delivery === 'pending'
				? 'Waiting for the agent to receive your answer.'
				: 'The question closed before delivery was confirmed.'}
		</p>
	{/if}
</form>
