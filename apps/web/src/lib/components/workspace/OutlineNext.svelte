<script lang="ts">
	import Spinner from '@geordi/ui/Spinner.svelte';
	import { problemOf } from '#lib/problem.ts';
	import WithMessageImages from '#lib/components/WithMessageImages.svelte';
	import SuggestedReply from '@geordi/ui/SuggestedReply.svelte';
	import type { OutlineNode } from '#lib/server/views.ts';

	/**
	 * What comes next for a workspace in the outline. Where its agent ended by offering
	 * answers, a card like a question's to pick one from, each sent as it is. Then, always,
	 * an empty row in line with the messages above it, as an outliner has: typed into, it
	 * becomes the next message, with any images pasted or dropped onto it. One to an agent
	 * at work waits until its turn is over.
	 */
	let {
		node,
		onsay
	}: { node: OutlineNode; onsay: (text: string, images: string[]) => Promise<unknown> } = $props();

	const last = $derived(node.turns.at(-1));
	/**
	 * Offered only while they still answer something: the agent is done, asks nothing else,
	 * and the person has not put its turn away.
	 */
	const replies = $derived(
		node.status !== 'running' && !node.asking && !last?.running && !last?.acknowledged
			? (last?.replies ?? [])
			: []
	);

	let text = $state('');
	/** Images pasted or dropped onto the row, uploaded already: their IDs. */
	let images = $state<string[]>([]);
	/** What is being sent: one of the answers offered, or what was typed (`true`). */
	let sending = $state<string | true | null>(null);
	let problem = $state<string | null>(null);

	/** Sends a message; one typed that could not be sent comes back into the row, if it is empty. */
	async function send(message: string, attached: string[] = [], typed = false) {
		if ((!message.trim() && !attached.length) || sending) return;
		sending = typed || message;
		problem = null;
		try {
			await onsay(message.trim(), attached);
		} catch (error) {
			problem = problemOf(error, 'Could not send that');
			if (typed && !text && !images.length) [text, images] = [message, attached];
		} finally {
			sending = null;
		}
	}

	/**
	 * Sends what is in the row, and empties it at once: it stays where the cursor is, for
	 * the next message (queued, while the agent works). Not while images still upload: the
	 * form waits for them (`WithMessageImages`).
	 */
	function submit(event: SubmitEvent) {
		event.preventDefault();
		const [message, attached] = [text, images];
		[text, images] = ['', []];
		void send(message, attached, true);
	}

	let box = $state<HTMLTextAreaElement>();
	/** The suggestion taken (sent, or put in the row): not offered again. */
	let taken = $state<string | null>(null);
	/**
	 * What the agent suggests saying next, while there is nothing in the row and the agent is
	 * done, as the conversation's reply box offers it.
	 */
	const offered = $derived(
		node.suggestion &&
			node.suggestion !== taken &&
			node.status === 'idle' &&
			!node.asking &&
			!text &&
			!images.length &&
			!sending
			? node.suggestion
			: null
	);
	/** Takes the suggestion: sends it as it is, or puts it in the row to be edited. */
	function take(words: string, send: boolean) {
		taken = words;
		text = words;
		if (send) box?.form?.requestSubmit();
		else box?.focus();
	}

	/** Enter sends; Tab takes the suggestion; Shift-Enter starts a new line; Escape leaves the row. */
	function keys(event: KeyboardEvent & { currentTarget: HTMLTextAreaElement }) {
		if (offered && event.key === 'Tab' && !event.shiftKey && !event.isComposing) {
			event.preventDefault();
			take(offered, false);
		} else if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
			event.preventDefault();
			if (!sending) event.currentTarget.form?.requestSubmit();
		} else if (event.key === 'Escape') {
			event.currentTarget.blur();
		}
	}
</script>

{#if replies.length}
	<!-- in line with the summary it answers -->
	<div class="mt-1 ml-8 card p-2">
		<div class="space-y-0.5">
			{#each replies as reply (reply)}
				<button
					type="button"
					class="item w-full items-start gap-3 px-2 py-1.5 text-left leading-6 text-ink"
					disabled={!!sending}
					onclick={() => send(reply)}
				>
					<span class="grid size-6 shrink-0 place-items-center text-muted">
						{#if sending === reply}
							<Spinner />
						{:else}
							<span class="icon-[lucide--corner-down-right] size-4"></span>
						{/if}
					</span>
					<span class="min-w-0 flex-1 break-words">{reply}</span>
				</button>
			{/each}
		</div>
	</div>
{/if}
<!-- the next message: a row like the messages above it, empty until typed into; images
     pasted or dropped onto it go with it, shown under it until it is sent -->
<div>
	<WithMessageImages form={{ onsubmit: submit }} imageField={{ name: 'images' }} bind:images>
		{#snippet children({ form, attachments, onpaste })}
			<form {...form} class="rounded-control focus-within:bg-hover hover:bg-hover">
				<label class="flex min-h-8 cursor-text items-start gap-1 px-1 py-1 text-sm leading-6">
					<span class="grid size-6 shrink-0 place-items-center text-faint">
						{#if sending === true}
							<Spinner />
						{:else}
							<span class="icon-[lucide--message-square] size-3.5"></span>
						{/if}
					</span>
					<!-- what the agent suggests saying next sits where the placeholder would, as in
					     the reply box of the conversation -->
					<span class="grid min-w-0 flex-1">
						{#if offered}
							<SuggestedReply
								text={offered}
								onsend={() => take(offered, true)}
								onedit={() => take(offered, false)}
							/>
						{/if}
						<textarea
							bind:this={box}
							bind:value={text}
							rows="1"
							class="col-start-1 row-start-1 field-sizing-content max-h-60 min-w-0 resize-none bg-transparent pr-1 text-ink outline-none placeholder:text-faint"
							placeholder={offered ? '' : node.status === 'running' ? 'Queue a reply…' : 'Reply…'}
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
