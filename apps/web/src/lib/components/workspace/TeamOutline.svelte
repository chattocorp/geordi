<script lang="ts">
	import { resolve } from '$app/paths';
	import { SvelteSet } from 'svelte/reactivity';
	import type { Snippet } from 'svelte';
	import StatusIcon from '@geordi/ui/StatusIcon.svelte';
	import RowLabel from '@geordi/ui/RowLabel.svelte';
	import DiffStat from '@geordi/ui/DiffStat.svelte';
	import Spinner from '@geordi/ui/Spinner.svelte';
	import { addedNoteCount } from '#lib/release-notes.ts';
	import { webUrl } from '#lib/url.ts';
	import type { WorkLinks } from '#lib/workspace-links.ts';
	import TeamAvatar from './TeamAvatar.svelte';
	import type TeamRun from './TeamRun.svelte';
	import { jobOf } from './task-runner.svelte.ts';
	import {
		activityQuery,
		isWorking,
		keyOf,
		sessionId,
		sessionsOf,
		type Chat,
		type Member,
		type TeamRoster,
		type Pull,
		type Tree
	} from './team-work.ts';

	let {
		id,
		chat,
		roster,
		owners,
		runs,
		links,
		inspect,
		showTerminal,
		openShell,
		showDiff,
		revealSection,
		checkoutLabel,
		showPull,
		repoId
	}: {
		id: string;
		chat: Chat;
		roster: TeamRoster;
		owners: Member[];
		runs: Record<string, TeamRun | undefined>;
		links: WorkLinks;
		inspect: (event: MouseEvent, key: string) => void;
		showTerminal: (tree: string, name: string) => void;
		openShell: (tree: string) => void;
		showDiff: (tree: Tree) => void;
		revealSection: (tree: string, section: 'tasks' | 'release') => void;
		checkoutLabel: (tree: string) => string;
		showPull: (pull: Pull) => void;
		repoId: string;
	} = $props();

	const folded = new SvelteSet<string>();
	function fold(key: string, count: number) {
		return {
			folded: folded.has(key),
			count,
			toggle() {
				if (!folded.delete(key)) folded.add(key);
			}
		};
	}
	const pulls = $derived(
		chat.pulls.toSorted((a, b) => Number(b.state === 'open') - Number(a.state === 'open'))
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

{#snippet group(title: string, count: number, children: Snippet)}
	<section aria-label={title}>
		<RowLabel {title} fold={fold(title, count)} class="item w-full py-1 font-semibold text-ink" />
		{#if !folded.has(title)}
			<div class="pl-3">
				{@render children()}
				{#if !count}<p class="px-5 py-1 text-xs text-muted">None yet</p>{/if}
			</div>
		{/if}
	</section>
{/snippet}

{#snippet action(label: string, icon: string, run: () => void, detail?: string)}
	<button class="item flex w-full items-center gap-2 px-2 py-1" onclick={run}>
		<span class={[icon, 'size-4 shrink-0 text-muted']}></span>{label}
		{#if detail}<span class="ml-auto text-xs text-muted">{detail}</span>{/if}
	</button>
{/snippet}

<div class="scroller flex min-h-0 flex-1 flex-col gap-3 px-2 pb-2 text-sm">
	{#snippet team()}
		{#each chat.members as member (member.id)}
			{@const sessions = sessionsOf(member)}
			{@const key = 'member:' + member.id}
			<RowLabel
				title={member.name}
				fold={fold(key, sessions.length)}
				class="item w-full py-0.5 text-ink"
			>
				{#snippet icon()}<TeamAvatar
						name={member.name}
						compact
						working={sessions.some(isWorking)}
					/>{/snippet}
				{#if sessions.some((m) => m.asking)}<span class="ml-auto text-xs text-accent-ink">
						Needs input
					</span>
				{:else if sessions.some(isWorking)}<span class="ml-auto"><Spinner /></span>{/if}
			</RowLabel>
			{#if !folded.has(key)}
				{#each sessions as m (sessionId(m))}
					<a
						class="item flex items-center gap-2 py-1 pr-2 pl-8 text-muted"
						href={resolve(`/workspaces/[id]${activityQuery(m)}`, { id })}
						onclick={(event) => inspect(event, sessionId(m))}
					>
						<span class="icon-[lucide--git-branch] size-4 shrink-0"></span>
						<span class="truncate code-dense" title={roster.sessionLabel(m)}>
							{roster.sessionLabel(m)}
						</span>
						{#if sessions.length > 1 && isWorking(m)}<Spinner />{/if}
					</a>
				{/each}
			{/if}
		{/each}
	{/snippet}
	{@render group('Team', chat.members.length, team)}

	{#snippet trees()}
		{#each owners as owner (owner.worktreeId)}
			{@const tree = owner.worktreeId}
			{@const key = 'tree:' + tree}
			{@const branch = checkoutLabel(tree)}
			{@const local = chat.work.find((t) => t.id === tree)}
			{@const run = runs[tree]}
			{@const live = run?.live.current}
			{@const terminals = live?.terminals.filter((name) => !jobOf(name)).sort() ?? []}
			{@const tasks = run?.runner.tasks ?? []}
			{@const running = tasks.filter((t) => run?.runner.jobState(t.name) === 'running').length}
			{@const release = live?.release}
			{@const notes = release && addedNoteCount(release.packages)}
			{@const showTasks = !!(tasks.length || run?.runner.config?.problem)}
			{@const showNotes = !!(notes || release?.problem || release?.ask)}
			<RowLabel
				title={branch}
				hint={branch}
				fold={fold(
					key,
					Number(!!local?.files) +
						(live?.available
							? Math.max(1, terminals.length) + Number(showTasks) + Number(showNotes)
							: 0)
				)}
				class="item w-full py-1 code-dense text-ink"
			>
				{#if local?.files}<span class="ml-auto">
						<DiffStat added={local.added} removed={local.removed} />
					</span>{/if}
			</RowLabel>
			{#if !folded.has(key)}
				<div class="pl-5">
					{#if local?.files}
						{@render action(
							'Changes',
							'icon-[lucide--file-diff]',
							() => showDiff(local),
							String(local.files)
						)}
					{/if}
					{#if live?.available}
						{#each terminals as name, i (name)}
							{@render action(
								terminals.length > 1 ? 'Terminal ' + (i + 1) : 'Terminal',
								'icon-[lucide--square-terminal]',
								() => showTerminal(tree, name)
							)}
						{:else}
							{@render action('Open terminal', 'icon-[lucide--square-terminal]', () =>
								openShell(tree)
							)}
						{/each}
						{#if showTasks}
							{@render action(
								'Tasks',
								'icon-[lucide--play]',
								() => revealSection(tree, 'tasks'),
								running + ' / ' + tasks.length
							)}
						{/if}
						{#if showNotes}
							{@render action(
								'Release notes',
								'icon-[lucide--notebook-text]',
								() => revealSection(tree, 'release'),
								notes ? String(notes) : undefined
							)}
						{/if}
					{:else if !local?.files}
						<p class="px-2 py-1 text-xs text-muted">
							{live ? 'Unavailable' : 'Waiting for checkout'}
						</p>
					{/if}
				</div>
			{/if}
		{/each}
		{#each chat.extraWorktrees ?? [] as extra (extra.path)}
			<p class="truncate px-2 py-1 code-dense text-muted" title={extra.path}>
				{extra.branch ?? extra.path}
			</p>
		{/each}
	{/snippet}
	{@render group('Worktrees', owners.length + (chat.extraWorktrees?.length ?? 0), trees)}

	{#snippet history()}
		{#each pulls as pull (keyOf(pull))}
			<a
				class="item flex items-center gap-2 px-2 py-1"
				href={resolve('/repos/[id]/[kind=thread]/[number]', {
					id: pull.repoId ?? repoId,
					kind: 'pulls',
					number: pull.number
				})}
				title={pull.title}
				onclick={(event) => {
					if (pull.archived || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
						return;
					event.preventDefault();
					showPull(pull);
				}}
			>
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
			</a>
		{/each}
		{#each reports as url (url)}
			<!-- eslint-disable svelte/no-navigation-without-resolve -- external creation report -->
			<a
				class="item flex items-center gap-2 px-2 py-1 text-muted"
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
