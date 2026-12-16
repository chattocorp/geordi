<script module lang="ts">
	import MarkdownIt from 'markdown-it';
	import { agentName } from './agents.ts';
	import type { Agent } from '@geordi/protocol';
	import AgentAvatar from './AgentAvatar.svelte';

	// Pasted Markdown is untrusted. Keep links as text and never fetch images.
	const md = new MarkdownIt({ html: false }).disable(['link', 'autolink', 'reference']);
	md.renderer.rules.image = (tokens, index) =>
		md.utils.escapeHtml(tokens[index].content || '[Image]');

	const agents = new Map((Object.keys(agentName) as Agent[]).map((id) => [agentName[id], id]));

	function messages(text: string, count: string) {
		const body = text.slice(text.indexOf('\n\n## ') + 2);
		let headings = [...body.matchAll(/(?:^|\n\n)## ([^\n]+)\n\n/g)];
		const expected = parseInt(count, 10);
		// Replies can have their own level-two headings. If the boundaries
		// are ambiguous, render the whole document without guessing speakers.
		if (headings.length !== expected) {
			headings = headings.filter(([, name]) => name === 'You' || agents.has(name));
			if (headings.length !== expected || headings[0]?.index !== 0) return [{ speaker: '', body }];
		}
		return headings.map((match, i) => ({
			speaker: match[1],
			body: body.slice(match.index + match[0].length, headings[i + 1]?.index)
		}));
	}
</script>

<script lang="ts">
	let { text, count }: { text: string; count: string } = $props();
</script>

{#each messages(text, count) as message, index (index)}
	{#if message.speaker === 'You'}
		<div aria-label="You" role="group" class="ml-auto message bg-bubble whitespace-pre-wrap">
			{message.body}
		</div>
	{:else}
		<section class="min-w-0">
			{#if message.speaker}
				{@const agent = agents.get(message.speaker)}
				<h4 class="mb-2 flex items-center gap-2 text-sm font-semibold">
					{#if agent}
						<span aria-hidden="true"><AgentAvatar {agent} size="sm" /></span>
					{:else}
						<span class="icon-[lucide--bot] size-4 shrink-0 text-muted"></span>
					{/if}
					{message.speaker}
				</h4>
			{/if}
			<!-- eslint-disable-next-line svelte/no-at-html-tags -- markdown-it escapes raw HTML and image descriptions above. -->
			<div class="prose max-w-none overflow-x-auto">{@html md.render(message.body)}</div>
		</section>
	{/if}
{/each}
