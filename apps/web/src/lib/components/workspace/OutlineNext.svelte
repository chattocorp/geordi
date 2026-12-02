<script lang="ts">
	import { tick } from 'svelte';
	import Spinner from '@geordi/ui/Spinner.svelte';
	import { problemOf } from '#lib/problem.ts';
	import WithMessageImages from '#lib/components/WithMessageImages.svelte';
	import { draft } from '#lib/drafts.svelte.ts';
	import SuggestedReply from '@geordi/ui/SuggestedReply.svelte';
	import type { OutlineNode } from '#lib/server/views.ts';

	/**
	 * What comes next for a workspace in the outline: an empty row in line with the messages
	 * above it, as an outliner has. Typed into, it becomes the next message, with any images
	 * pasted or dropped onto it; one to an agent at work waits until its turn is over. Empty,
	 * it offers what the person may well say next, as the conversation's reply box does: the
	 * answers the agent offered with its last turn, else what its CLI suggests.
	 */
	let {
		node,
		onsay
	}: { node: OutlineNode; onsay: (text: string, images: string[]) => Promise<unknown> } = $props();

	const last = $derived(node.turns.at(-1));

	let text = $state('');
	/**
	 * What is written and attached (images pasted or dropped onto the row, uploaded already:
	 * their IDs), and not sent yet: kept for this window, so that folding the agent away, or
	 * going elsewhere, loses none of it.
	 */
	const written = draft(
		() => `outline:${node.id}`,
		() => ({ value: () => text, set: (value: string) => (text = value) })
	);
	/** Whether what was in the row is on its way. */
	let sending = $state(false);
	let problem = $state<string | null>(null);

	/** Sends a message; one that could not be sent comes back into the row, if it is empty. */
	async function send(message: string, attached: string[]) {
		if ((!message.trim() && !attached.length) || sending) return;
		sending = true;
		problem = null;
		try {
			await onsay(message.trim(), attached);
		} catch (error) {
			problem = problemOf(error, 'Could not send that');
			if (!text && !written.images.length) [text, written.images] = [message, attached];
		} finally {
			sending = false;
		}
	}

	/**
	 * Sends what is in the row, and empties it at once: it stays where the cursor is, for
	 * the next message (queued, while the agent works). Not while images still upload: the
	 * form waits for them (`WithMessageImages`).
	 */
	function submit(event: SubmitEvent) {
		event.preventDefault();
		const [message, attached] = [text, written.images];
		[text, written.images] = ['', []];
		void send(message, attached);
	}

	let box = $state<HTMLTextAreaElement>();
	const boxId = $props.id();
	/** The suggestion taken (sent, or put in the row), and for which turn: not offered again for it. */
	let taken = $state<{ turn: string; text: string } | null>(null);
	/**
	 * What the person may well say next, offered while there is nothing in the row and the
	 * agent is done, asks nothing, and its last turn is not put away: the answers it offered
	 * with that turn, on purpose; else its CLI's guess. Never both: the agent's own choices
	 * say it better.
	 */
	const offered = $derived.by(() => {
		if (node.status !== 'idle' || node.asking || last?.acknowledged) return [];
		if (text || written.images.length || sending) return [];
		const options = last?.replies?.length ? last.replies : node.suggestion ? [node.suggestion] : [];
		const gone = taken && taken.turn === last?.at ? taken.text : null;
		return options.filter((option) => option !== gone);
	});
	/** Takes the suggestion: sends it as it is, or puts it in the row to be edited. */
	async function take(words: string, send: boolean) {
		taken = { turn: last?.at ?? '', text: words };
		text = words;
		// in the box before it is sent: the form checks what the box holds, and lets an empty one be
		await tick();
		if (send) box?.form?.requestSubmit();
		else box?.focus();
	}

	/** Enter sends; Tab takes the first suggestion; Shift-Enter a new line; Escape leaves the row. */
	function keys(event: KeyboardEvent & { currentTarget: HTMLTextAreaElement }) {
		if (offered.length && event.key === 'Tab' && !event.shiftKey && !event.isComposing) {
			event.preventDefault();
			take(offered[0], false);
		} else if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
			event.preventDefault();
			if (!sending) event.currentTarget.form?.requestSubmit();
		} else if (event.key === 'Escape') {
			event.currentTarget.blur();
		}
	}
</script>

<!-- the next message: a row like the messages above it, empty until typed into; images
     pasted or dropped onto it go with it, shown under it until it is sent -->
<div>
	<WithMessageImages
		form={{ onsubmit: submit }}
		imageField={{ name: 'images' }}
		bind:images={written.images}
	>
		{#snippet children({ form, attachments, onpaste })}
			<form {...form} class="rounded-control focus-within:bg-hover hover:bg-hover">
				<label
					for={boxId}
					class="flex min-h-8 cursor-text items-start gap-1 px-1 py-1 text-sm leading-6"
				>
					<span class="grid size-6 shrink-0 place-items-center text-faint">
						{#if sending}
							<Spinner />
						{:else}
							<span class="icon-[lucide--message-square] size-3.5"></span>
						{/if}
					</span>
					<!-- what the person may well say next sits where the placeholder would, as in
					     the reply box of the conversation: each on a line of its own -->
					<span class="grid min-w-0 flex-1">
						{#if offered.length}
							<span class="pointer-events-none col-start-1 row-start-1 flex flex-col">
								{#each offered as option (option)}
									<SuggestedReply
										text={option}
										onsend={() => take(option, true)}
										onedit={() => take(option, false)}
									/>
								{/each}
							</span>
						{/if}
						<textarea
							bind:this={box}
							id={boxId}
							bind:value={text}
							rows="1"
							class="col-start-1 row-start-1 field-sizing-content max-h-60 min-w-0 resize-none bg-transparent pr-1 text-ink outline-none placeholder:text-faint"
							placeholder={offered.length
								? ''
								: node.status === 'running'
									? 'Queue a reply…'
									: 'Reply…'}
							aria-label={`Reply to ${node.title}`}
							{onpaste}
							onkeydown={keys}></textarea>
					</span>
				</label>
				<div class="pl-4">{@render attachments()}</div>
			</form>
		{/snippet}
	</WithMessageImages>
	{#if problem}<p class="pl-8 text-sm text-danger">{problem}</p>{/if}
</div>
