<script lang="ts">
	import { untrack } from 'svelte';
	import Select from '#lib/ui/Select.svelte';
	import type { DaemonResults } from '@geordi/protocol';

	/**
	 * The one way to choose a branch of a repository: to start a worktree from, or to compare
	 * one with. The branch work starts from comes first (value `''`), then the others, the most
	 * recently committed to first. They are asked for again each time the list is opened:
	 * branches come and go.
	 */
	let {
		listBranches,
		target,
		repoId,
		value = $bindable(''),
		main,
		title,
		label = 'Branch',
		showLabel = false,
		icon = 'icon-[lucide--git-branch]',
		without,
		shortcut
	}: {
		listBranches: (id: string) => Promise<DaemonResults['branches']>;
		/** The effective target, where it is already known. Fetch choices only on opening. */
		target?: string;
		repoId: string;
		/** A branch's name, or `''` for the one work starts from. */
		value: string;
		/** What to call the branch work starts from until the repository says. */
		main?: string;
		title?: string;
		/** What is being chosen. */
		label?: string;
		showLabel?: boolean;
		/** The sign before the name. */
		icon?: string;
		/** A branch not to offer: a worktree's own, which it can't be compared with. */
		without?: string;
		/** A keyboard shortcut that opens and focuses it. */
		shortcut?: (event: KeyboardEvent, button: HTMLElement) => boolean;
	} = $props();

	let found = $state<{ repoId: string; start: string | null; branches: string[] } | null>(null);
	let open = $state(false);

	// (a value of its own: whoever passes it may pass the same one again, and often)
	const repo = $derived(repoId);
	function load() {
		const id = repo;
		// (a command counts what is pending: read here, that would have this run again, and again)
		untrack(() => listBranches(id)).then(
			(branches) => {
				if (id === repoId) found = { repoId: id, ...branches };
			},
			// nobody to ask (no daemon): what is chosen stays, and nothing else is offered
			() => {}
		);
	}
	$effect(() => {
		if (!target) load();
	});

	const known = $derived(found?.repoId === repoId ? found : null);
	const start = $derived(known ? known.start : main);
	const selected = $derived(target ?? (value || start));
	// Include the resolved default branch in the new workspace explanation.
	export function selectedBranch() {
		return selected;
	}
	const options = $derived([
		...(start && start !== without ? [{ value: '', label: start }] : []),
		...(known?.branches ?? [])
			.filter((branch) => branch !== known?.start && branch !== without)
			.map((branch) => ({ value: branch, label: branch })),
		// one chosen before is still what it is, listed or not
		...(value && value !== without && value !== start && !known?.branches.includes(value)
			? [{ value, label: value }]
			: [])
	]);
</script>

{#if options.length > 0 || target}
	<Select
		{label}
		{title}
		{shortcut}
		{options}
		bind:value
		bind:open={
			() => open,
			(next) => {
				open = next;
				if (next) load();
			}
		}
	>
		{#snippet trigger()}
			{#if icon}<span class={[icon, 'size-3.5 shrink-0']}></span>{/if}
			{#if showLabel}<span class="shrink-0">{label}</span>{/if}
			<span class={['truncate text-ink', target && 'code-dense']}>{selected}</span>
		{/snippet}
	</Select>
{/if}
