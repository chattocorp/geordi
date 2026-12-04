<script lang="ts">
	import type { PullRequest } from '@geordi/protocol';
	import Select from '#lib/ui/Select.svelte';

	let {
		pulls,
		picked,
		onpick
	}: {
		pulls: Pick<PullRequest, 'number' | 'title'>[];
		picked: string | null;
		onpick: (number: string | null) => void;
	} = $props();

	const options = $derived([
		{ value: '', label: 'Workspace changes' },
		...(picked && !pulls.some(({ number }) => number === picked)
			? [{ value: picked, label: `PR #${picked}` }]
			: []),
		...pulls.map(({ number, title }) => ({ value: number, label: `#${number} ${title}` }))
	]);
</script>

<Select
	label="Changes to show"
	{options}
	bind:value={() => picked ?? '', (value) => onpick(value || null)}
>
	{#snippet trigger()}
		<span
			class={[
				'size-3.5 shrink-0',
				picked ? 'icon-[lucide--git-pull-request]' : 'icon-[lucide--file-diff]'
			]}
		></span>
		<span class="truncate text-ink">{picked ? `PR #${picked}` : 'Workspace changes'}</span>
	{/snippet}
</Select>
