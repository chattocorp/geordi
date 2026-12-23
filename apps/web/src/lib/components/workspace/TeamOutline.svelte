<script lang="ts">
	import { resolve } from '$app/paths';
	import { SvelteSet } from 'svelte/reactivity';
	import { persisted, rowFolds } from '@geordi/ui/persisted';
	import { tick, untrack, type Snippet } from 'svelte';
	import StatusIcon from '@geordi/ui/StatusIcon.svelte';
	import RunTools from '@geordi/ui/RunTools.svelte';
	import RowLabel from '@geordi/ui/RowLabel.svelte';
	import DiffStat from '@geordi/ui/DiffStat.svelte';
	import Spinner from '@geordi/ui/Spinner.svelte';
	import { addedNoteCount } from '#lib/release-notes.ts';
	import { webUrl } from '#lib/url.ts';
	import type { WorkLinks } from '#lib/workspace-links.ts';
	import TeamReleaseNotes from './TeamReleaseNotes.svelte';
	import TeamChecks from './TeamChecks.svelte';
	import Button from '@geordi/ui/Button.svelte';
	import WorkSection from './WorkSection.svelte';
	import OutlineChanges from './OutlineChanges.svelte';
	import TaskList from './TaskList.svelte';
	import type { TeamComparisons } from './team-comparisons.svelte.ts';
	import TeamAvatar from './TeamAvatar.svelte';
	import type TeamRun from './TeamRun.svelte';

	import {
		activityQuery,
		isWorking,
		keyOf,
		sessionId,
		sessionsOf,
		type Chat,
		type Member,
		type Pull,
		type TeamRoster,
		type TeamItem
	} from './team-work.ts';

	let {
		ribbonFor,
		comparisons,
		activePath,
		id,
		chat,
		roster,
		owners,
		runs,
		links,
		inspect,
		showTerminal,
		closeTerminal,
		terminalTabs,
		newTerminal,
		showDiff,
		checkoutLabel,
		repoId
	}: {
		ribbonFor?: (key: string) => Snippet<[inline?: boolean]> | undefined;
		comparisons: TeamComparisons;
		activePath?: { key: string; path?: string };
		id: string;
		chat: Chat;
		roster: TeamRoster;
		owners: Member[];
		runs: Record<string, TeamRun | undefined>;
		links: WorkLinks;
		inspect: (event: MouseEvent, key: string) => void;
		closeTerminal: (tree: string, name: string) => void;
		showTerminal: (tree: string, name: string) => void;
		terminalTabs: ReadonlyMap<string, { name: string; label: string; active: boolean }[]>;
		newTerminal: (tree: string) => void;
		showDiff: (tree: TeamItem, path?: string) => void;
		checkoutLabel: (tree: string) => string;
		repoId: string;
	} = $props();

	const outlineId = $props.id();
	function nodeId(key: string) {
		return outlineId + '-' + encodeURIComponent(key);
	}

	async function jumpTo(event: MouseEvent, key: string, session?: Member) {
		event.preventDefault();
		if (session) {
			setOpen('Team', true);
			setOpen('member:' + session.id, true);
		} else {
			setOpen(key.startsWith('pull:') ? 'Pull Requests' : 'Worktrees', true);
			if (!key.startsWith('extra:')) setOpen(key, true);
		}
		await tick();
		const target = document.getElementById(nodeId(key));
		target?.focus({ preventScroll: true });
		target?.scrollIntoView({ block: 'center' });
		destination.current = key;
	}

	const storageKey = 'geordi:outline:' + untrack(() => id);
	const { isOpen, setOpen, fold, state } = rowFolds(
		persisted<string[]>(storageKey, []),
		// Root groups and their direct children start open.
		(key) =>
			!key.includes(':') ||
			key.startsWith('member:') ||
			key.startsWith('tree:') ||
			key.startsWith('pull:')
	);
	const destination = persisted(storageKey + ':target', '');
	const offset = persisted(storageKey + ':scroll', 0);
	const pulls = $derived(
		chat.pulls.toSorted((a, b) => Number(b.state === 'open') - Number(a.state === 'open'))
	);
	// The three sections grow as the daemon and forge return their lists.
	// Keep restoring until the saved position fits or the reader takes over.
	function rememberPosition(node: HTMLElement) {
		let restoring = true;
		let top = 0;
		const resize = new ResizeObserver(() => {
			if (!restoring || !node.clientHeight) return;
			top = offset.current;
			node.scrollTop = top;
			if (node.scrollTop >= top) stop();
		});
		function stop() {
			resize.disconnect();
			restoring = false;
			top = node.scrollTop;
		}
		function scroll() {
			if (!restoring) top = node.scrollTop;
		}
		function save() {
			if (!restoring && top !== offset.current) offset.current = top;
		}
		resize.observe(node);
		for (const section of node.children) resize.observe(section);
		const inputs = ['wheel', 'touchstart', 'pointerdown', 'keydown'];
		for (const event of inputs) node.addEventListener(event, stop);
		node.addEventListener('scroll', scroll);
		node.addEventListener('scrollend', save);
		return () => {
			save();
			resize.disconnect();
			for (const event of inputs) node.removeEventListener(event, stop);
			node.removeEventListener('scroll', scroll);
			node.removeEventListener('scrollend', save);
		};
	}

	// Use the same association in both directions, including shared branches.
	const checkouts = $derived(
		owners.map(({ worktreeId: tree }) => {
			const local = chat.work.find((t) => t.id === tree);
			const linked = local?.pull
				? pulls.find((p) => p.number === local.pull && p.repoId === local.repoId)
				: pulls.find((p) => p.worktreeId === tree && p.state === 'open');
			const agents = [...roster.sessions.values()].filter(
				(m) => !m.archived && m.worktreeId === tree
			);
			return { tree, local, linked, agents };
		})
	);
	const extras = $derived(
		(chat.extraWorktrees ?? []).map((extra) => ({
			...extra,
			linked: pulls.find((p) => p.number === extra.pull && p.repoId === extra.repoId)
		}))
	);
	// Keep explicit creation reports visible while upstream is unavailable. A URL in prose may only be a reference.
	const reports = $derived.by(() => {
		const urls = new SvelteSet<string>();
		for (const post of chat.posts) {
			if (!post.author) continue;
			for (const url of post.createdPulls ?? []) {
				if (webUrl(url) && !links.pull(url))
					urls.add(url.replace(/[?#].*$/, '').replace(/\/+$/, ''));
			}
		}
		return [...urls];
	});
</script>

{#snippet shortcut(key: string, label: string, session?: Member)}
	<a
		class="item w-full gap-1 px-1 text-muted hover:text-ink"
		href={'#' + nodeId(key)}
		title={'Jump to ' + label}
		onclick={(event) => jumpTo(event, key, session)}
	>
		<span class="mx-1 icon-[lucide--corner-down-right] size-4 shrink-0"></span>
		{#if session}
			<span class="size-4 shrink-0 *:size-full">
				<TeamAvatar name={label} compact working={isWorking(session)} />
			</span>
		{/if}
		<span class={['truncate', !session && !key.startsWith('pull:') && 'outline-branch font-mono']}>
			{label}
		</span>
	</a>
{/snippet}

{#snippet pullShortcut(linked: Pull)}
	{@render shortcut('pull:' + keyOf(linked), keyOf(linked) + ' ' + linked.title)}
{/snippet}

{#snippet combinedDiff(item: TeamItem)}
	<Button
		variant="ghost"
		size="sm"
		icon="icon-[lucide--git-compare]"
		label="Open combined diff"
		onclick={(event) => {
			event.preventDefault();
			showDiff(item);
		}}
	/>
{/snippet}

{#snippet actions(key: string)}
	{@const ribbon = ribbonFor?.(key)}
	{@render ribbon?.(true)}
{/snippet}

{#snippet activity()}
	<span class="ml-auto flex shrink-0 items-center"><Spinner /></span>
{/snippet}

{#snippet group(title: string, count: number, children: Snippet)}
	<section aria-label={title}>
		<RowLabel {title} fold={fold(title, count)} class="item w-full font-semibold text-ink" />
		{#if isOpen(title)}
			<div class="pl-3">
				{@render children()}
				{#if !count}<p class="px-5 py-1 text-muted">None yet</p>{/if}
			</div>
		{/if}
	</section>
{/snippet}

<div
	{@attach rememberPosition}
	onfocusin={() => {
		if (destination.current) destination.current = '';
	}}
	class="workspace-outline scroller flex min-h-0 flex-1 flex-col gap-3 px-2 pb-2 text-base"
>
	{#snippet team()}
		{#each chat.members as member (member.id)}
			{@const sessions = sessionsOf(member)}
			{@const key = 'member:' + member.id}
			<RowLabel title={member.name} fold={fold(key, sessions.length)} class="item w-full text-ink">
				{#snippet beforeTitle()}<span class="size-4 shrink-0 *:size-full">
						<TeamAvatar name={member.name} compact working={sessions.some(isWorking)} />
					</span>{/snippet}
				{#if sessions.some((m) => m.asking)}<span class="ml-auto text-accent-ink">
						Needs input
					</span>
				{:else if sessions.some(isWorking)}{@render activity()}{/if}
			</RowLabel>
			{#if isOpen(key)}
				{#each sessions as m (sessionId(m))}
					<a
						id={nodeId('session:' + sessionId(m))}
						class={[
							'item flex items-center gap-1 pr-1 pl-12 text-muted focus:item-active',
							destination.current === 'session:' + sessionId(m) && 'item-active'
						]}
						href={resolve(`/workspaces/[id]${activityQuery(m)}`, { id })}
						onclick={(event) => inspect(event, sessionId(m))}
					>
						<span class="icon-[lucide--git-branch] size-4 shrink-0"></span>
						<span class="outline-branch truncate font-mono" title={roster.sessionLabel(m)}>
							{roster.sessionLabel(m)}
						</span>
						{#if sessions.length > 1 && isWorking(m)}{@render activity()}{/if}
					</a>
				{/each}
			{/if}
		{/each}
	{/snippet}
	{@render group('Team', chat.members.length, team)}

	{#snippet trees()}
		{#each checkouts as { tree, local, linked, agents } (tree)}
			{@const key = 'tree:' + tree}
			{@const branch = checkoutLabel(tree)}
			{@const run = runs[tree]}
			{@const live = run?.live.current}
			{@const terminals = terminalTabs.get(tree) ?? []}
			{@const tasks = run?.runner.tasks ?? []}
			{@const release = live?.release}
			{@const notes = release && addedNoteCount(release.packages)}
			{@const showTasks = !!(tasks.length || run?.runner.config?.problem)}
			{@const showNotes = !!(notes || release?.problem || release?.ask)}
			<div class="outline-heading flex flex-wrap items-center gap-x-1">
				<RowLabel
					id={nodeId(key)}
					title={branch}
					hint={branch}
					fold={fold(
						key,
						agents.length +
							Number(!!linked) +
							Number(!!local?.files) +
							(live?.available ? 1 + Number(showTasks) + Number(showNotes) : 0)
					)}
					class={'outline-branch item font-mono text-ink focus:item-active' +
						(destination.current === key ? ' item-active' : '')}
				/>
				{@render actions(tree)}
			</div>
			{#if isOpen(key)}
				<div class="pl-5">
					{#each agents as session (sessionId(session))}
						{@render shortcut('session:' + sessionId(session), session.name, session)}
					{/each}
					{#if linked}{@render pullShortcut(linked)}{/if}
					{#if local?.files}
						{@const changesKey = 'changes:' + tree}
						<div class="flex items-center">
							<RowLabel title="Changes" class="item" fold={fold(changesKey, local.files)}>
								<span aria-hidden="true" class="ml-auto">
									<DiffStat class="font-mono" added={local.added} removed={local.removed} />
								</span>
							</RowLabel>
							{@render combinedDiff(local)}
						</div>
						{#if isOpen(changesKey)}
							<div class="pl-4">
								<OutlineChanges
									{comparisons}
									item={local}
									open={(path) => showDiff(local, path)}
									activePath={activePath?.key === tree ? activePath.path : undefined}
								/>
							</div>
						{/if}
					{/if}
					{#if live?.available}
						{@const terminalKey = 'terminals:' + tree}
						<div class="flex items-center">
							<RowLabel title="Terminals" class="item" fold={fold(terminalKey, terminals.length)} />
							<Button
								variant="ghost"
								size="sm"
								label="New terminal"
								icon="icon-[lucide--plus]"
								disabled={!live.terminalsReady || !!run?.live.error}
								onclick={() => {
									setOpen(terminalKey, true);
									newTerminal(tree);
								}}
							/>
						</div>
						{#if isOpen(terminalKey)}
							<div class="pl-5">
								{#each terminals as terminal (terminal.name)}
									<div class={['group/terminal item gap-0', terminal.active && 'item-active']}>
										<button
											class="flex min-w-0 flex-1 items-center gap-2 px-2 py-1"
											aria-current={terminal.active || undefined}
											onclick={() => showTerminal(tree, terminal.name)}
										>
											<span class="icon-[lucide--square-terminal] size-4 shrink-0"></span>
											<span class="truncate">{terminal.label}</span>
										</button>
										<Button
											variant="ghost"
											size="sm"
											label={'Close ' + terminal.label}
											icon="icon-[lucide--x]"
											class="opacity-0 group-hover/terminal:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100"
											onclick={() => closeTerminal(tree, terminal.name)}
										/>
									</div>
								{:else}
									<p class="px-2 py-1 text-muted">
										{live.terminalsReady ? 'No open terminals' : 'Waiting for terminals'}
									</p>
								{/each}
							</div>
						{/if}
						{#if showTasks && run}
							{@const tasksKey = 'tasks:' + tree}
							<div class="flex items-center">
								<RowLabel title="Tasks" class="item" fold={fold(tasksKey, tasks.length)} />
								{#if run.runner.config?.problem}
									<span class="truncate text-danger">Invalid configuration</span>
								{:else}
									<div class="tools">
										<RunTools
											{tasks}
											stateOf={run.runner.jobState}
											runDefault={run.runner.runDefault}
											stop={run.runner.stop}
										/>
									</div>
								{/if}
							</div>
							{#if isOpen(tasksKey)}
								<div class="pl-3">
									<TaskList foldKey={storageKey + ':tasks:' + tree} runner={run.runner} />
								</div>
							{/if}
						{/if}
						{#if showNotes && release && run}
							{@const target = local ?? chat.pulls.find((p) => p.worktreeId === tree)}
							{@const notesOpen = state('release:' + tree)}
							<TeamReleaseNotes
								outline
								bind:open={notesOpen.current}
								plan={release}
								editor={run.releaseEditor}
								onsave={run.saveNote}
								onallow={run.allowRelease}
								onopen={target ? (path) => showDiff(target, path) : undefined}
							/>
						{/if}
					{:else if !local?.files}
						<p class="px-2 py-1 text-muted">
							{live ? 'Unavailable' : 'Waiting for checkout'}
						</p>
					{/if}
				</div>
			{/if}
		{/each}
		{#each extras as extra (extra.path)}
			{@const linked = extra.linked}
			<p
				id={nodeId('extra:' + extra.path)}
				tabindex="-1"
				class:item-active={destination.current === 'extra:' + extra.path}
				class="outline-branch h-8 content-center truncate px-2 font-mono text-muted focus:item-active"
				title={extra.path}
			>
				{extra.branch ?? extra.path}
			</p>
			{#if linked}<div class="pl-5">{@render pullShortcut(linked)}</div>{/if}
		{/each}
	{/snippet}
	{@render group('Worktrees', owners.length + (chat.extraWorktrees?.length ?? 0), trees)}

	{#snippet history()}
		{#each pulls as pull (keyOf(pull))}
			{@const key = 'pull:' + keyOf(pull)}
			{@const open = isOpen(key)}
			{@const checks = state('checks:' + key)}
			{@const otherChecks = state('other:' + key)}
			{@const changes = state('changes:' + key)}
			<div class="outline-heading flex flex-wrap items-center gap-x-1">
				<button
					id={nodeId(key)}
					class={[
						'item min-w-0 flex-1 gap-1 pl-1 focus:item-active',
						destination.current === key && 'item-active'
					]}
					title={pull.title}
					aria-expanded={open}
					onclick={() => {
						setOpen(key, !open);
						if (open) {
							checks.current = false;
							otherChecks.current = false;
							changes.current = false;
						}
					}}
				>
					<span class={['mx-1 icon-[lucide--chevron-right] size-4 shrink-0', open && 'rotate-90']}
					></span>
					<StatusIcon
						label={pull.draft ? 'Draft' : pull.state}
						tone={pull.state === 'merged'
							? 'merged'
							: pull.state === 'closed'
								? 'danger'
								: pull.draft
									? 'neutral'
									: 'ok'}
					>
						<span
							class={[
								'size-4',
								pull.state === 'merged'
									? 'icon-[lucide--git-merge]'
									: pull.state === 'closed'
										? 'icon-[lucide--git-pull-request-closed]'
										: pull.draft
											? 'icon-[lucide--git-pull-request-draft]'
											: 'icon-[lucide--git-pull-request]'
							]}
						></span>
					</StatusIcon>
					<span class="truncate"><span class="text-muted">{keyOf(pull)}</span> {pull.title}</span>
				</button>
				{@render actions(keyOf(pull))}
				<Button
					variant="ghost"
					size="sm"
					label={'Open ' + keyOf(pull) + ' in repository'}
					icon="icon-[lucide--external-link]"
					href={resolve('/repos/[id]/[kind=thread]/[number]', {
						id: pull.repoId ?? repoId,
						kind: 'pulls',
						number: pull.number
					})}
				/>
			</div>
			{#if open}
				<div class="pl-4">
					{#each checkouts as { tree, linked } (tree)}
						{#if linked === pull}{@render shortcut('tree:' + tree, checkoutLabel(tree))}{/if}
					{/each}
					{#each extras as extra (extra.path)}
						{#if extra.linked === pull}{@render shortcut(
								'extra:' + extra.path,
								extra.branch ?? extra.path
							)}{/if}
					{/each}
					<TeamChecks
						item={pull}
						details={comparisons.details(pull, true, checks.current || otherChecks.current)}
						outline
						bind:open={checks.current}
						bind:otherOpen={otherChecks.current}
					/>
					<WorkSection outline title="Changes" bind:open={changes.current}>
						{#snippet icon()}<span class="icon-[lucide--files] size-4"></span>{/snippet}
						{#snippet summary()}
							<span class="ml-auto flex items-center gap-2">
								{#if pull.stats}
									{pull.stats.files}
									<DiffStat
										class="font-mono"
										added={pull.stats.additions ?? 0}
										removed={pull.stats.deletions ?? 0}
									/>
								{/if}
								{@render combinedDiff(pull)}
							</span>
						{/snippet}
						<OutlineChanges
							{comparisons}
							item={pull}
							open={(path) => showDiff(pull, path)}
							activePath={activePath?.key === keyOf(pull) ? activePath.path : undefined}
						/>
					</WorkSection>
				</div>
			{/if}
		{/each}
		{#each reports as url (url)}
			<!-- eslint-disable svelte/no-navigation-without-resolve -- external creation report -->
			<a
				class="item flex items-center gap-2 px-2 text-muted"
				href={url}
				title={url}
				target="_blank"
				rel="noreferrer"
			>
				<span class="icon-[lucide--external-link] size-4 shrink-0"></span><span class="truncate">
					{new URL(url).pathname.slice(1)}
				</span>
			</a>
		{/each}
	{/snippet}
	{@render group('Pull Requests', pulls.length + reports.length, history)}
</div>

<style>
	/* An action error needs the whole row, below the title and controls. */
	.outline-heading :global([role='alert']) {
		flex-basis: 100%;
	}

	/* Keep the leading chevron for sections shared with Work. */
	.workspace-outline :global(.work-section > summary) {
		gap: var(--spacing);
	}
	.workspace-outline :global(.work-section > summary > [aria-hidden='true']) {
		order: -1;
		margin-inline: var(--spacing);
	}

	/* Branch labels use a smaller font, but every node has the same hit area. */
	.workspace-outline :global(.item) {
		height: calc(var(--spacing) * 8);
		padding-block: 0;
	}

	/* Keep shared task and file rows at the same size as the rest of Outline. */
	.workspace-outline :global(:is(.item, .text-sm, .text-xs, .code-dense, .code)) {
		font-size: inherit;
	}
	.workspace-outline :global(.outline-branch) {
		font-size: var(--text-xs);
	}
</style>
