<script module lang="ts">
	import type { PullRequest } from '@geordi/protocol';

	/**
	 * A pull request of a workspace's, with the branch it is from (FDR-022), and the workspace
	 * below it that has it, where it is not its own.
	 */
	export type BranchPull = PullRequest & {
		branch: string;
		workspace?: { id: string; title: string };
	};

	/** How one pull request stands, as one sign: what the sidebar would say of it alone. */
	function signOf({ state, draft, checks }: PullRequest) {
		if (state === 'merged')
			return { tone: 'merged', icon: 'icon-[lucide--git-merge]', label: 'Merged' } as const;
		if (state === 'closed')
			return { tone: 'neutral', icon: 'icon-[lucide--circle-slash]', label: 'Closed' } as const;
		if (checks?.state === 'failure')
			return { tone: 'danger', icon: 'icon-[lucide--circle-x]', label: 'Checks failing' } as const;
		if (checks?.state === 'pending')
			return {
				tone: 'neutral',
				icon: 'icon-[lucide--circle-dashed]',
				label: 'Checks running'
			} as const;
		if (draft)
			return { tone: 'neutral', icon: 'icon-[lucide--circle-dot]', label: 'Draft' } as const;
		return { tone: 'ok', icon: 'icon-[lucide--git-pull-request]', label: 'Open' } as const;
	}
</script>

<script lang="ts">
	import StatusIcon from './StatusIcon.svelte';

	/**
	 * A workspace's pull requests (FDR-022), the newest first, on a rail: a dot for each,
	 * filled once merged, and a line down to the one it builds on (whose branch it merges
	 * into), where that is the next one down. Picking one shows it below.
	 */
	let {
		pulls,
		picked,
		onpick
	}: { pulls: BranchPull[]; picked: string; onpick: (number: string) => void } = $props();

	/** Whether a pull request builds on the next one down. */
	const buildsOnNext = (index: number) =>
		!!pulls[index + 1] && pulls[index].base === pulls[index + 1].branch;
</script>

<ul aria-label="Pull requests" class="shrink-0 space-y-px px-2 pt-2">
	{#each pulls as pull, index (pull.number)}
		{@const sign = signOf(pull)}
		<li class="relative">
			<span aria-hidden="true" class="pointer-events-none absolute top-0 -bottom-px left-2 w-4">
				<svg class="size-full overflow-visible text-muted">
					{#if index > 0 && buildsOnNext(index - 1)}
						<line x1="8" x2="8" y1="0" y2="50%" stroke="currentColor" />
					{/if}
					{#if buildsOnNext(index)}
						<line x1="8" x2="8" y1="50%" y2="100%" stroke="currentColor" />
					{/if}
					<circle
						cx="8"
						cy="50%"
						r="3.5"
						stroke-width="1.5"
						class={pull.state === 'merged'
							? 'fill-current text-merged'
							: 'fill-surface stroke-current text-muted'}
					/>
				</svg>
			</span>
			<button
				type="button"
				title={pull.branch}
				aria-current={pull.number === picked}
				class={['item w-full py-0.5 pr-1 pl-8 text-left', pull.number === picked && 'item-active']}
				onclick={() => onpick(pull.number)}
			>
				<span class="shrink-0 text-muted tabular-nums">#{pull.number}</span>
				<span class="min-w-0 flex-1 truncate">{pull.title}</span>
				<StatusIcon tone={sign.tone} label={sign.label}>
					<span class={['size-4', sign.icon]}></span>
				</StatusIcon>
			</button>
		</li>
	{/each}
</ul>
