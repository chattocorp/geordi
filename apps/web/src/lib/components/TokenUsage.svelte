<script lang="ts">
	import type { TurnUsage } from '@geordi/protocol';
	import { tokenBreakdown, tokens } from '#lib/tokens.ts';

	let { usage, label = 'Tokens' }: { usage: TurnUsage; label?: string } = $props();
	const exact = new Intl.NumberFormat('en');
	const description = $derived(
		`${label} · ${exact.format(usage.totalTokens)} tokens · ${tokenBreakdown(usage)}`
	);
</script>

<span class="shrink-0 text-xs whitespace-nowrap text-muted tabular-nums" title={description}>
	<span class="sr-only">{label} </span>{tokens(usage.inputTokens)} in · {tokens(usage.outputTokens)} out
</span>

<style>
	/* The desktop title bar otherwise consumes the hover for the exact counts. */
	:global(.window-drag) span[title] {
		-webkit-app-region: no-drag;
	}
</style>
