<script lang="ts">
	import Spinner from '@geordi/ui/Spinner.svelte';
	import { problemOf } from '#lib/problem.ts';
	import type { OutlineNode } from '#lib/server/views.ts';

	/**
	 * What comes next for a workspace in the outline. Where its agent ended by offering
	 * answers, a card like a question's to pick one from, each sent as it is. Then, always,
	 * an empty row in line with the messages above it, as an outliner has: typed into, it
	 * becomes the next message. One to an agent at work waits until its turn is over.
	 */
	let { node, onsay }: { node: OutlineNode; onsay: (text: string) => Promise<unknown> } = $props();

	const last = $derived(node.turns.at(-1));
	/** Offered only while they still answer something: the agent is done, and asks nothing else. */
	const replies = $derived(
		node.status !== 'running' && !node.asking && !last?.running ? (last?.replies ?? []) : []
	);

	let text = $state('');
	let sending = $state<string | null>(null);
	let problem = $state<string | null>(null);

	/** Sends a message; one that could not be sent comes back into the row, if it is empty. */
	async function send(message: string, typed = false) {
		if (!message.trim() || sending) return;
		sending = message;
		problem = null;
		try {
			await onsay(message.trim());
		} catch (error) {
			problem = problemOf(error, 'Could not send that');
			if (typed && !text) text = message;
		} finally {
			sending = null;
		}
	}

	/**
	 * Enter sends, and empties the row at once: it stays where the cursor is, for the next
	 * message (queued, while the agent works). Shift-Enter starts a new line; Escape leaves.
	 */
	function keys(event: KeyboardEvent & { currentTarget: HTMLTextAreaElement }) {
		if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
			event.preventDefault();
			if (!text.trim() || sending) return;
			const message = text;
			text = '';
			void send(message, true);
		} else if (event.key === 'Escape') {
			event.currentTarget.blur();
		}
	}
</script>

{#if replies.length}
	<!-- in line with the agent's messages above it -->
	<li class="mt-1 ml-18 card p-2">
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
	</li>
{/if}
<!-- the next message: a row like the messages above it, empty until typed into -->
<li>
	<label
		class="flex min-h-8 cursor-text items-start gap-1 rounded-control px-1 py-1 text-sm leading-6 focus-within:bg-hover hover:bg-hover"
	>
		<span class="grid size-6 shrink-0 place-items-center text-faint">
			{#if sending && !replies.includes(sending)}
				<Spinner />
			{:else}
				<span class="icon-[lucide--message-square] size-3.5"></span>
			{/if}
		</span>
		<textarea
			bind:value={text}
			rows="1"
			class="field-sizing-content max-h-60 min-w-0 flex-1 resize-none bg-transparent pr-1 text-ink outline-none placeholder:text-faint"
			placeholder={node.status === 'running' ? 'Queue a reply…' : 'Reply…'}
			aria-label={`Reply to ${node.title}`}
			onkeydown={keys}></textarea>
	</label>
	{#if problem}<p class="pl-8 text-sm text-danger">{problem}</p>{/if}
</li>
