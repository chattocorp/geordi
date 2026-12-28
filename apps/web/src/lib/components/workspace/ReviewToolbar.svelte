<script lang="ts">
	import type { Snippet } from 'svelte';
	import Select from '#lib/ui/Select.svelte';
	import Button from '@geordi/ui/Button.svelte';
	import type { RepoSection } from '@geordi/protocol';
	import { reviewProgress, setViewed } from '#lib/viewed.svelte.ts';
	import { reviewOrder, loadingFile, type Comparison } from './comparison.ts';
	let {
		comparison,
		context,
		path,
		sections = [],
		view = 'list',
		onopen
	}: {
		comparison: Comparison;
		context?: Snippet;
		path?: string;
		sections?: RepoSection[];
		view?: 'list' | 'tree';
		onopen: (path?: string) => void;
	} = $props();

	const { reviewId, number: pull, files = [] } = $derived(comparison);
	const ordered = $derived(reviewOrder(files, sections, view));
	const current = $derived(ordered.findIndex((f) => f.path === path));
	const file = $derived(current < 0 ? undefined : ordered[current]);
	const { marks, updated } = $derived(reviewProgress(reviewId, ordered, pull));
	const viewed = $derived(file && marks.has(file.path));
	const options = $derived([
		{ value: '', label: 'All changes' },
		...ordered.map((f) => ({ value: f.path, label: f.path }))
	]);

	function toggleViewed() {
		if (!file) return;
		const mark = !viewed;
		setViewed(reviewId, file, mark, pull);
		if (!mark) return;
		const remaining = [...ordered.slice(current + 1), ...ordered.slice(0, current)];
		const next = remaining.find((candidate) => candidate.version && !marks.has(candidate.path));
		if (next) onopen(next.path);
	}
</script>

{#if context || ordered.length}
	<div
		class="@container/review flex min-h-10 shrink-0 flex-wrap items-center gap-x-1 px-2 py-1 text-sm text-muted"
		role="group"
		aria-label="Review files"
	>
		{@render context?.()}
		{#if path}
			<Button
				size="sm"
				variant="ghost"
				label="All changes"
				aria-label="All changes"
				icon="icon-[lucide--files]"
				onclick={() => onopen()}
			>
				<span class="@max-xl/review:hidden">All changes</span>
			</Button>
		{/if}
		<div class="flex min-w-0 flex-1">
			{#if ordered.length && !comparison.error && (!path || file)}
				<Select
					label="Choose file"
					title={path ?? 'All changes'}
					{options}
					bind:value={() => path ?? '', (value) => onopen(value || undefined)}
				>
					{#snippet trigger()}
						{#if path}
							<span class="truncate code-dense text-ink">
								<span class="@max-2xl/review:hidden">
									{path.slice(0, path.lastIndexOf('/') + 1)}
								</span>{path.split('/').pop()}
							</span>
						{:else}
							<span class="truncate text-ink">All changes</span>
						{/if}
					{/snippet}
					{#snippet aside(option)}
						{#if updated.has(option.value)}<span class="text-xs text-accent-ink">
								Updated
							</span>{:else if marks.has(option.value)}<span class="text-xs text-muted">
								Viewed
							</span>{/if}
					{/snippet}
				</Select>
			{:else if path}
				<span class="truncate code-dense" title={path}>{path}</span>
			{/if}
		</div>
		{#if file}
			<div class="tools">
				<Button
					variant="ghost"
					size="sm"
					label="Previous file"
					icon="icon-[lucide--chevron-left]"
					disabled={current === 0}
					onclick={() => onopen(ordered[current - 1].path)}
				/>
				<span class="px-1 text-xs whitespace-nowrap tabular-nums" aria-live="polite">
					{current + 1} of {ordered.length}
				</span>
				<Button
					variant="ghost"
					size="sm"
					label="Next file"
					icon="icon-[lucide--chevron-right]"
					disabled={current === ordered.length - 1}
					onclick={() => onopen(ordered[current + 1].path)}
				/>
			</div>
			{#if file.version}
				<Button
					variant="ghost"
					size="sm"
					icon={viewed ? 'icon-[lucide--square-check-big]' : 'icon-[lucide--square]'}
					label={viewed ? 'Mark as unviewed' : 'Mark viewed and go to the next unviewed file'}
					aria-pressed={viewed}
					disabled={loadingFile(comparison, file.path)}
					onclick={toggleViewed}
				>
					<span class="@max-sm/review:hidden">Viewed</span>
				</Button>
			{/if}
		{:else if comparison.files && !comparison.error}
			<span class="pr-2 text-xs tabular-nums">
				{ordered.length}
				{ordered.length === 1 ? 'file' : 'files'}
			</span>
		{/if}
	</div>
{/if}
