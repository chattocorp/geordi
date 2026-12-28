<script lang="ts" module>
	import type { Reference } from '@geordi/ui/references';
	import type { LinkedIssue } from '#lib/server/linked-issues.ts';

	/** What can be done about the links. Without it they are only shown. */
	export type IssueLinks = {
		find: (text: string) => Promise<Reference[]>;
		link: (url: string) => Promise<unknown>;
		unlink: (url: string) => Promise<unknown>;
	};
</script>

<script lang="ts">
	import { onDestroy } from 'svelte';
	import { resolve } from '$app/paths';
	import Button from '@geordi/ui/Button.svelte';
	import OutlineItem from '@geordi/ui/OutlineItem.svelte';
	import StatusIcon from '@geordi/ui/StatusIcon.svelte';
	import { useOutline } from '@geordi/ui/outline';
	import { searchLater } from '@geordi/ui/references';
	import { problemOf } from '#lib/problem.ts';
	import { isThreadNumber } from '#lib/workspace-links.ts';
	import Notice from '#lib/ui/Notice.svelte';
	import { signOf } from '../RepositoryItemRow.svelte';
	import ReferenceMenu from './ReferenceMenu.svelte';
	import { workRow } from './outline-rows.ts';
	import { pullLabel } from './team-work.ts';

	/** The issues the team works on (FDR-031), and a field to link another. */
	let {
		issues,
		repoId,
		links,
		adding = $bindable(false)
	}: {
		issues: LinkedIssue[];
		/** The team's own repository, whose issues go by their number alone. */
		repoId: string;
		links?: IssueLinks;
		/** Whether the field shows. */
		adding?: boolean;
	} = $props();

	const id = $props.id();
	const outline = useOutline();
	let text = $state('');
	let found = $state.raw<Reference[]>([]);
	/** Which one is picked, by its address: the list may change beneath it. */
	let picked = $state<string>();
	let box = $state.raw<{ left: number; top: number; bottom: number }>();
	let field = $state<HTMLInputElement>();
	let busy = $state(false);
	let problem = $state('');
	/**
	 * What need not be offered, also once an agent links it while the list is open. By number,
	 * as forges write an address in more than one way: the search is in this repository alone.
	 */
	const linked = $derived(
		new Set(issues.filter((issue) => issue.repoId === repoId).map(({ number }) => '#' + number))
	);
	const offered = $derived(found.filter((issue) => !linked.has(issue.text)));
	const active = $derived(offered.findIndex(({ href }) => href === picked));

	let cancel: (() => void) | undefined;
	onDestroy(() => cancel?.());
	function search(field: HTMLInputElement) {
		cancel?.();
		found = [];
		box = field.getBoundingClientRect();
		const query = text.trim().replace(/^#/, '');
		if (!links || isUrl(query) || query.length > 200) return;
		cancel = searchLater({ local: () => [], search: links.find }, query, (items) => {
			found = items;
			picked = offered[0]?.href;
		});
	}
	const isUrl = (text: string) => /^https?:\/\//i.test(text);

	const toHeading = () => document.getElementById(outline.nodeId(workRow.at(-1)!))?.focus();
	function close() {
		cancel?.();
		adding = false;
		text = '';
		found = [];
		problem = '';
	}
	function blur() {
		// The list lies over everything, so it never outlasts the field's focus.
		cancel?.();
		found = [];
		if (!busy && !problem) close();
	}
	async function link(url: string) {
		if (!links || busy) return;
		cancel?.();
		found = [];
		busy = true;
		problem = '';
		try {
			await links.link(url);
			// Whoever went on to something else meanwhile stays there.
			if (document.activeElement === field) toHeading();
			close();
		} catch (error) {
			problem = problemOf(error, 'Could not link this issue.');
		} finally {
			busy = false;
		}
	}
	async function unlink(event: MouseEvent, url: string) {
		problem = '';
		// The row goes, and with it the focus of who works with the keyboard.
		if (!event.detail) toHeading();
		try {
			await links?.unlink(url);
		} catch (error) {
			problem = problemOf(error, 'Could not unlink this issue.');
		}
	}
	function keydown(event: KeyboardEvent) {
		if (event.isComposing) return;
		if (event.key === 'Escape') {
			toHeading();
			close();
		} else if (event.key === 'Enter') {
			const url = isUrl(text.trim()) ? text.trim() : offered[active]?.href;
			if (url) void link(url);
		} else if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && offered.length)
			picked = offered.at(
				event.key === 'ArrowDown' ? (active + 1) % offered.length : Math.max(active, 0) - 1
			)?.href;
		else return;
		event.preventDefault();
		event.stopPropagation();
	}
</script>

{#each issues as { url, number, repoId: other, title, state, unavailable } (url)}
	{@const name = pullLabel(number, other === repoId ? undefined : other)}
	<!-- Geordi has no page for what the forge does not give, nor for a number with letters in it. -->
	{@const external = unavailable || !isThreadNumber(number)}
	<OutlineItem
		label={name}
		title={title ? name + ' · ' + title : url}
		href={external
			? url
			: resolve('/repos/[id]/[kind=thread]/[number]', { id: other, kind: 'issues', number })}
		{external}
		class="shrink-0"
	>
		{#snippet icon()}
			{#if state}
				{@const sign = signOf({ kind: 'issue', number, title: '', url, state, draft: false })}
				<span class="-m-1">
					<StatusIcon tone={sign.tone} label={sign.label}>
						<span class={[sign.icon, 'size-4']}></span>
					</StatusIcon>
				</span>
			{:else}<span class="icon-[lucide--circle-dot] size-4"></span>{/if}
		{/snippet}
		{#snippet summary()}
			{#if title}<span class="truncate text-ink">{title}</span>
			{:else if unavailable}<span class="text-faint">Unavailable</span>{/if}
		{/snippet}
		{#snippet actions()}
			{#if links}<Button
					variant="ghost"
					size="sm"
					label={'Unlink ' + name}
					icon="icon-[lucide--x]"
					class="opacity-0 group-hover/leaf:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100"
					onclick={(event) => unlink(event, url)}
				/>{/if}
		{/snippet}
	</OutlineItem>
{/each}
{#if adding}
	<div class="item h-8 gap-0 px-1 text-base text-muted focus-within:item-active">
		<span class="mx-1 icon-[lucide--circle-dot] size-4 shrink-0"></span>
		<input
			bind:this={field}
			bind:value={text}
			{@attach (node) => {
				node.focus();
				node.scrollIntoView({ block: 'nearest' });
			}}
			role="combobox"
			aria-label="Link issue"
			aria-expanded={offered.length > 0}
			aria-controls="{id}-found"
			aria-activedescendant={active >= 0 ? `${id}-found-${active}` : undefined}
			aria-autocomplete="list"
			autocomplete="off"
			spellcheck="false"
			placeholder="Issue number, title or URL"
			readonly={busy}
			onfocus={(event) => search(event.currentTarget)}
			oninput={(event) => search(event.currentTarget)}
			onkeydown={keydown}
			onblur={blur}
			class="h-8 min-w-0 flex-1 bg-transparent px-1 text-ink outline-none placeholder:text-faint"
		/>
	</div>
	{#if box && offered.length}
		<ReferenceMenu
			id="{id}-found"
			label="Issues"
			items={offered}
			{active}
			{box}
			choose={({ href }) => void link(href)}
		/>
	{/if}
{/if}
{#if problem}<Notice>{problem}</Notice>{/if}
